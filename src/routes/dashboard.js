const { Router } = require('express');
const stripe = require('../config/stripe');
const db = require('../db');
const { authMiddleware } = require('../middleware/auth');

const router = Router();

router.get('/dashboard', authMiddleware, async (req, res) => {
  try {
    const user = db.prepare('SELECT id, email, name, stripe_customer_id, created_at FROM users WHERE id = ?').get(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const subscriptions = db.prepare('SELECT * FROM subscriptions WHERE user_id = ? ORDER BY created_at DESC').all(user.id);
    const invoices = await stripe.invoices.list({ customer: user.stripe_customer_id, limit: 10 }).catch(() => ({ data: [] }));

    res.json({
      user,
      subscriptions,
      invoices: invoices.data.map(inv => ({
        id: inv.id,
        amount: inv.amount_paid / 100,
        currency: inv.currency,
        status: inv.status,
        date: new Date(inv.created * 1000).toISOString(),
        url: inv.hosted_invoice_url,
      })),
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/stripe-key', (req, res) => {
  res.json({ publishableKey: process.env.STRIPE_PUBLISHABLE_KEY });
});

router.get('/plans', async (req, res) => {
  try {
    const prices = await stripe.prices.list({
      active: true,
      type: 'recurring',
      limit: 10,
      expand: ['data.product'],
    });

    const plans = prices.data.map(price => ({
      id: price.id,
      product: price.product.name,
      amount: price.unit_amount / 100,
      currency: price.currency,
      interval: price.recurring.interval,
      interval_count: price.recurring.interval_count,
      description: price.product.description,
    }));

    res.json(plans);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;

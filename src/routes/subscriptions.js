const { Router } = require('express');
const stripe = require('../config/stripe');
const db = require('../db');
const { authMiddleware } = require('../middleware/auth');

const router = Router();

router.get('/subscriptions', authMiddleware, async (req, res) => {
  try {
    const subs = db.prepare(`
      SELECT * FROM subscriptions WHERE user_id = ? ORDER BY created_at DESC
    `).all(req.user.id);

    const synced = await Promise.all(subs.map(async (sub) => {
      try {
        const stripeSub = await stripe.subscriptions.retrieve(sub.stripe_subscription_id);
        if (stripeSub.status !== sub.status) {
          db.prepare('UPDATE subscriptions SET status = ? WHERE id = ?').run(stripeSub.status, sub.id);
          sub.status = stripeSub.status;
        }
        sub.current_period_start = new Date(stripeSub.current_period_start * 1000).toISOString();
        sub.current_period_end = new Date(stripeSub.current_period_end * 1000).toISOString();
      } catch {}
      return sub;
    }));

    res.json(synced);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/subscriptions/:id/cancel', authMiddleware, async (req, res) => {
  try {
    const sub = db.prepare('SELECT * FROM subscriptions WHERE stripe_subscription_id = ? AND user_id = ?')
      .get(req.params.id, req.user.id);
    if (!sub) return res.status(404).json({ error: 'Subscription not found' });

    const cancelled = await stripe.subscriptions.cancel(req.params.id);
    db.prepare('UPDATE subscriptions SET status = ? WHERE stripe_subscription_id = ?')
      .run('canceled', req.params.id);

    res.json({ status: cancelled.status });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/subscriptions/:id/resume', authMiddleware, async (req, res) => {
  try {
    const sub = db.prepare('SELECT * FROM subscriptions WHERE stripe_subscription_id = ? AND user_id = ?')
      .get(req.params.id, req.user.id);
    if (!sub) return res.status(404).json({ error: 'Subscription not found' });

    const resumed = await stripe.subscriptions.update(req.params.id, {
      cancel_at_period_end: false,
    });
    db.prepare('UPDATE subscriptions SET status = ? WHERE stripe_subscription_id = ?')
      .run('active', req.params.id);

    res.json({ status: resumed.status });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/invoices', authMiddleware, async (req, res) => {
  try {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!user || !user.stripe_customer_id) return res.json([]);

    const invoices = await stripe.invoices.list({ customer: user.stripe_customer_id, limit: 20 });

    const formatted = invoices.data.map(inv => ({
      id: inv.id,
      amount_paid: inv.amount_paid,
      currency: inv.currency,
      status: inv.status,
      hosted_url: inv.hosted_invoice_url,
      pdf_url: inv.invoice_pdf,
      created: new Date(inv.created * 1000).toISOString(),
    }));

    res.json(formatted);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;

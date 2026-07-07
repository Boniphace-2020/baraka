const { Router } = require('express');
const stripe = require('../config/stripe');
const db = require('../db');
const { authMiddleware } = require('../middleware/auth');

const router = Router();

router.post('/customers', authMiddleware, async (req, res) => {
  try {
    const { paymentMethodId, priceId } = req.body;
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    let customerId = user.stripe_customer_id;

    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email,
        name: user.name,
        payment_method: paymentMethodId,
        invoice_settings: { default_payment_method: paymentMethodId },
      });
      customerId = customer.id;
      db.prepare('UPDATE users SET stripe_customer_id = ? WHERE id = ?').run(customerId, user.id);
    }

    const subscription = await stripe.subscriptions.create({
      customer: customerId,
      items: [{ price: priceId }],
      payment_behavior: 'default_incomplete',
      expand: ['latest_invoice.payment_intent'],
    });

    const price = await stripe.prices.retrieve(priceId);
    const product = await stripe.products.retrieve(price.product);

    db.prepare(`
      INSERT INTO subscriptions (user_id, stripe_subscription_id, stripe_price_id, status, plan_name, current_period_start, current_period_end)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      user.id,
      subscription.id,
      priceId,
      'incomplete',
      product.name,
      new Date(subscription.current_period_start * 1000).toISOString(),
      new Date(subscription.current_period_end * 1000).toISOString()
    );

    res.json({
      subscriptionId: subscription.id,
      clientSecret: subscription.latest_invoice.payment_intent.client_secret,
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;

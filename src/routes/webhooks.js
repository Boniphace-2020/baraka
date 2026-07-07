const { Router, raw } = require('express');
const stripe = require('../config/stripe');

const router = Router();

router.post('/webhooks', raw({ type: 'application/json' }), async (req, res) => {
  const sig = req.headers['stripe-signature'];
  let event;

  try {
    event = stripe.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  switch (event.type) {
    case 'invoice.payment_succeeded':
      console.log('Payment succeeded for invoice:', event.data.object.id);
      break;
    case 'invoice.payment_failed':
      console.log('Payment failed for invoice:', event.data.object.id);
      break;
    case 'customer.subscription.deleted':
      console.log('Subscription cancelled:', event.data.object.id);
      break;
    default:
      console.log('Unhandled event type:', event.type);
  }

  res.json({ received: true });
});

module.exports = router;

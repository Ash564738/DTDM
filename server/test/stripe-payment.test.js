import test from 'node:test';
import assert from 'node:assert/strict';
import { isStripeSessionPaid } from '../src/stripe-payment.js';

test('a paid Checkout session can be finalized', () => {
  assert.equal(isStripeSessionPaid({ payment_status: 'paid' }), true);
});

test('an unpaid Checkout session is not finalized', () => {
  assert.equal(isStripeSessionPaid({ payment_status: 'unpaid' }), false);
});

test('a session without paid status is not finalized', () => {
  assert.equal(isStripeSessionPaid({ payment_status: 'no_payment_required' }), false);
  assert.equal(isStripeSessionPaid(undefined), false);
});

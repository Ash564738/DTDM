export function isStripeSessionPaid(session) {
  return session?.payment_status === 'paid';
}

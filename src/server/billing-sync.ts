export function subscriptionEnded(
  subscription: { status: string; endsAt: Date | null },
  now = new Date(),
): boolean {
  return (
    subscription.status === 'expired' ||
    (subscription.status === 'cancelled' &&
      subscription.endsAt !== null &&
      subscription.endsAt <= now)
  );
}
export function retirementStatement(
  binding: D1Database,
  id: string,
  now: Date,
): D1PreparedStatement {
  return binding
    .prepare(
      `INSERT OR IGNORE INTO billing_webhook_receipts
    (fingerprint,provider,event_name,resource_type,resource_id,received_at,processed_at)
    VALUES (?,'dodo','subscription_retired','subscriptions',?,?,?)`,
    )
    .bind(retiredFingerprint(id), id, now.getTime(), now.getTime());
}
export function retiredFingerprint(id: string) {
  return `retired:dodo:${id}`;
}

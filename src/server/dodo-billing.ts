import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { billingWebhookReceipts, subscriptions, users } from '../db/schema';
import { DodoPaymentsClient, type DodoSubscription } from '../integrations/dodo/client';
import { verifyCheckoutIntent } from '../integrations/dodo/signature';
import { LemonSqueezyClient } from '../integrations/lemonsqueezy/client';
import { planPrice, type BillingInterval } from '../shared/plans';
import { dodoPlanProducts, dodoProductPlan, subscriptionPlan } from './billing-plans';
import {
  retiredFingerprint,
  retirementStatement,
  subscriptionEnded,
  validateSubscription,
} from './billing-sync';
import { getConfig } from './config';

export function dodoConfigured(env: CloudflareBindings) {
  const config = getConfig(env);
  const key = config.DODO_PAYMENTS_API_KEY;
  const testMode = config.DODO_PAYMENTS_TEST_MODE === 'true';
  return (
    config.EXTERNAL_INTEGRATIONS_ENABLED === 'true' &&
    Boolean(
      key &&
      !(testMode ? key.startsWith('dodo_live_') : key.startsWith('dodo_test_')) &&
      config.DODO_PAYMENTS_WEBHOOK_KEY &&
      config.DODO_PAYMENTS_BRAND_ID &&
      config.DODO_PAYMENTS_BUSINESS_ID &&
      Object.values(dodoPlanProducts(config)).some((cadence) => cadence.month ?? cadence.year),
    )
  );
}

export function dodoClient(env: CloudflareBindings) {
  const { DODO_PAYMENTS_API_KEY } = getConfig(env);
  if (!DODO_PAYMENTS_API_KEY || !dodoConfigured(env)) throw new Error('DODO_BILLING_UNAVAILABLE');
  return new DodoPaymentsClient(
    DODO_PAYMENTS_API_KEY,
    getConfig(env).DODO_PAYMENTS_TEST_MODE === 'true',
  );
}

function matchesInterval(unit: string, count: number, interval: BillingInterval) {
  const months = unit === 'Year' ? count * 12 : unit === 'Month' ? count : 0;
  return months === (interval === 'year' ? 12 : 1);
}

export async function verifyDodoCheckoutProduct(
  env: CloudflareBindings,
  client: DodoPaymentsClient,
  productId: string,
) {
  const config = getConfig(env);
  const plan = dodoProductPlan(config, productId);
  const product = await client.getProduct(productId);
  const price = product.price;
  if (
    !plan ||
    product.product_id !== productId ||
    product.brand_id !== config.DODO_PAYMENTS_BRAND_ID ||
    price.price !== planPrice(plan, plan.interval) * 100 ||
    !matchesInterval(price.payment_frequency_interval, price.payment_frequency_count, plan.interval)
  )
    throw new Error('BILLING_CONFIGURATION_MISMATCH');
}

export async function verifiedDodoSubscription(env: CloudflareBindings, id: string) {
  const remote = await dodoClient(env).getSubscription(id);
  if (remote.subscription_id !== id) throw new Error('BILLING_ID_MISMATCH');
  const config = getConfig(env);
  const plan = dodoProductPlan(config, remote.product_id);
  if (
    !plan ||
    remote.brand_id !== config.DODO_PAYMENTS_BRAND_ID ||
    remote.quantity !== 1 ||
    remote.trial_period_days !== 0 ||
    !matchesInterval(
      remote.payment_frequency_interval,
      remote.payment_frequency_count,
      plan.interval,
    )
  )
    throw new Error('BILLING_CONFIGURATION_MISMATCH');
  return remote;
}

type Status = typeof subscriptions.$inferSelect.status;

export function dodoSubscriptionState(remote: DodoSubscription, now = new Date()) {
  const renewsAt = new Date(remote.next_billing_date);
  const terminal = remote.status === 'expired' || remote.status === 'failed';
  const status: Status = terminal
    ? 'expired'
    : remote.status === 'cancelled' ||
        (remote.status === 'active' && remote.cancel_at_next_billing_date)
      ? 'cancelled'
      : remote.status === 'on_hold'
        ? 'past_due'
        : remote.status === 'pending'
          ? 'unpaid'
          : remote.status === 'active' || remote.status === 'past_due'
            ? remote.status
            : 'paused';
  const endsAt =
    remote.status === 'cancelled'
      ? new Date(
          Math.min(
            now.getTime(),
            remote.cancelled_at ? Date.parse(remote.cancelled_at) : now.getTime(),
          ),
        )
      : status === 'cancelled'
        ? renewsAt
        : terminal && remote.expires_at
          ? new Date(remote.expires_at)
          : null;
  return { status, renewsAt, endsAt, cancelled: status === 'cancelled' };
}

interface DodoReceipt {
  fingerprint: string;
  eventName: string;
  occurredAt: Date;
}

async function previousCanBeReplaced(
  env: CloudflareBindings,
  previous: typeof subscriptions.$inferSelect,
  createdAt: Date,
  now: Date,
) {
  if (!subscriptionEnded(previous, now)) return false;
  const remote = await previousSubscriptionState(env, previous, now);
  return subscriptionEnded(remote, now) && createdAt > remote.createdAt;
}

export async function previousSubscriptionState(
  env: CloudflareBindings,
  previous: typeof subscriptions.$inferSelect,
  now = new Date(),
) {
  const previousId = previous.lemonSqueezySubscriptionId;
  if (previous.billingProvider === 'dodo') {
    const remote = await verifiedDodoSubscription(env, previousId);
    if (remote.customer.customer_id !== previous.lemonSqueezyCustomerId)
      throw new Error('BILLING_OWNER_MISMATCH');
    return { ...dodoSubscriptionState(remote, now), createdAt: new Date(remote.created_at) };
  }
  const remote = await new LemonSqueezyClient(env.LEMON_SQUEEZY_API_KEY).getSubscription(
    previousId,
  );
  if (remote.id !== previousId) throw new Error('BILLING_ID_MISMATCH');
  validateSubscription(env, remote);
  return {
    status: remote.attributes.status,
    endsAt: remote.attributes.ends_at ? new Date(remote.attributes.ends_at) : null,
    createdAt: new Date(remote.attributes.created_at),
  };
}

export async function syncDodoSubscription(
  env: CloudflareBindings,
  id: string,
  receipt?: DodoReceipt,
) {
  const db = drizzle(env.DB);
  const now = new Date();
  const retired = retiredFingerprint('dodo', id);
  if (
    await db
      .select()
      .from(billingWebhookReceipts)
      .where(eq(billingWebhookReceipts.fingerprint, retired))
      .get()
  )
    return { retired: true };
  const remote = await verifiedDodoSubscription(env, id);
  const existing = await db
    .select()
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.billingProvider, 'dodo'),
        eq(subscriptions.lemonSqueezySubscriptionId, id),
      ),
    )
    .get();
  const config = getConfig(env);
  const testMode = config.DODO_PAYMENTS_TEST_MODE === 'true';
  const userId = existing?.userId ?? remote.metadata.citescout_user_id;
  if (!userId) throw new Error('MISSING_OWNER');
  if (existing && existing.lemonSqueezyCustomerId !== remote.customer.customer_id)
    throw new Error('BILLING_OWNER_MISMATCH');
  if (
    !existing &&
    !(await verifyCheckoutIntent(
      env.BETTER_AUTH_SECRET,
      [userId, remote.product_id, remote.brand_id, testMode],
      remote.metadata.citescout_checkout_proof ?? '',
    ))
  )
    throw new Error('BILLING_OWNER_MISMATCH');
  if (!(await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).get())) {
    await retirementStatement(env.DB, id, now, 'dodo').run();
    return { retired: true };
  }
  const current =
    existing ??
    (await db.select().from(subscriptions).where(eq(subscriptions.userId, userId)).get());
  if (
    current &&
    !existing &&
    !(await previousCanBeReplaced(env, current, new Date(remote.created_at), now))
  )
    throw new Error('SUBSCRIPTION_REPLACEMENT_REFUSED');
  const stamp = receipt?.occurredAt ?? now;
  const values = {
    // Keep the historical D1 column names so the provider migration is additive.
    billingProvider: 'dodo' as const,
    lemonSqueezySubscriptionId: id,
    lemonSqueezyCustomerId: remote.customer.customer_id,
    lemonSqueezyStoreId: remote.brand_id,
    lemonSqueezyProductId: remote.product_id,
    lemonSqueezyVariantId: remote.product_id,
    lemonSqueezyOrderId: null,
    cardBrand: null,
    cardLastFour: null,
    paymentProcessor: null,
    trialEndsAt: null,
    ...dodoSubscriptionState(remote, now),
    testMode,
    providerUpdatedAt: stamp,
    updatedAt: now,
  };
  const write = current
    ? db
        .update(subscriptions)
        .set(values)
        .where(
          and(
            eq(subscriptions.id, current.id),
            eq(subscriptions.billingProvider, current.billingProvider),
            eq(subscriptions.lemonSqueezySubscriptionId, current.lemonSqueezySubscriptionId),
            existing
              ? sql`(${subscriptions.providerUpdatedAt} IS NULL OR ${subscriptions.providerUpdatedAt} < ${stamp.getTime()})`
              : eq(subscriptions.updatedAt, current.updatedAt),
            sql`NOT EXISTS (SELECT 1 FROM billing_webhook_receipts WHERE fingerprint = ${retired})`,
          ),
        )
        .toSQL()
    : db
        .insert(subscriptions)
        .values({ id: crypto.randomUUID(), userId, ...values, createdAt: now })
        .onConflictDoNothing()
        .toSQL();
  const statements = [env.DB.prepare(write.sql).bind(...write.params)];
  if (current && !existing) {
    const oldId = current.lemonSqueezySubscriptionId;
    statements.push(
      env.DB.prepare(
        `INSERT OR IGNORE INTO billing_webhook_receipts
       (fingerprint,provider,event_name,resource_type,resource_id,received_at,processed_at)
       SELECT ?,?,'subscription_retired','subscriptions',?,?,?
       WHERE EXISTS (SELECT 1 FROM subscriptions WHERE user_id=? AND billing_provider='dodo' AND lemon_squeezy_subscription_id=?)`,
      ).bind(
        retiredFingerprint(current.billingProvider, oldId),
        current.billingProvider,
        oldId,
        now.getTime(),
        now.getTime(),
        userId,
        id,
      ),
    );
  }
  if (receipt)
    statements.push(
      env.DB.prepare(
        `INSERT OR IGNORE INTO billing_webhook_receipts
     (fingerprint,provider,event_name,resource_type,resource_id,received_at,processed_at)
     SELECT ?,'dodo',?,'subscriptions',?,?,?
     WHERE EXISTS (SELECT 1 FROM subscriptions WHERE user_id=? AND billing_provider='dodo' AND lemon_squeezy_subscription_id=? AND provider_updated_at>=?)`,
      ).bind(
        receipt.fingerprint,
        receipt.eventName,
        id,
        now.getTime(),
        now.getTime(),
        userId,
        id,
        stamp.getTime(),
      ),
    );
  statements.push(
    env.DB.prepare(
      `SELECT id FROM subscriptions WHERE user_id=? AND billing_provider='dodo' AND lemon_squeezy_subscription_id=? AND provider_updated_at>=?`,
    ).bind(userId, id, stamp.getTime()),
  );
  const results = await env.DB.batch(statements);
  if (!results.at(-1)?.results.length) throw new Error('BILLING_SYNC_CONFLICT');
  return { retired: false };
}

export async function dodoPortalCustomer(
  env: CloudflareBindings,
  owned: typeof subscriptions.$inferSelect,
) {
  const remote = await verifiedDodoSubscription(env, owned.lemonSqueezySubscriptionId);
  if (owned.lemonSqueezyCustomerId !== remote.customer.customer_id || !subscriptionPlan(env, owned))
    throw new Error('BILLING_OWNER_MISMATCH');
  return remote.customer.customer_id;
}

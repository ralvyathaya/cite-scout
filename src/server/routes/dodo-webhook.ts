import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { z } from 'zod';
import { subscriptions } from '../../db/schema';
import { verifyDodoWebhook } from '../../integrations/dodo/signature';
import { getConfig } from '../config';
import { dodoClient, dodoConfigured, syncDodoSubscription } from '../dodo-billing';
import { recordPayment } from '../v2/payments';

const eventSchema = z.object({
  business_id: z.string(),
  type: z.string(),
  timestamp: z.iso.datetime({ offset: true }),
  data: z.object({
    payload_type: z.string(),
    subscription_id: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,150}$/u)
      .nullish(),
    payment_id: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,150}$/u)
      .nullish(),
  }),
});

const subscriptionEvents = new Set([
  'subscription.active',
  'subscription.updated',
  'subscription.past_due',
  'subscription.on_hold',
  'subscription.paused',
  'subscription.unpaused',
  'subscription.renewed',
  'subscription.plan_changed',
  'subscription.cancelled',
  'subscription.failed',
  'subscription.expired',
]);
const paymentEvents = new Set(['payment.succeeded', 'refund.succeeded']);

const errorResponse = (code: string, message: string, status: number) =>
  Response.json({ error: { code, message } }, { status });

export async function handleDodoWebhook(
  request: Request,
  env: CloudflareBindings,
): Promise<Response> {
  const raw = await request.arrayBuffer();
  if (raw.byteLength > 1_000_000)
    return errorResponse('BODY_TOO_LARGE', 'Webhook body is too large.', 413);
  const config = getConfig(env);
  const id = await verifyDodoWebhook(raw, request.headers, config.DODO_PAYMENTS_WEBHOOK_KEY);
  if (!id) return errorResponse('INVALID_SIGNATURE', 'Invalid webhook signature.', 401);
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(raw)) as unknown;
  } catch {
    return errorResponse('INVALID_PAYLOAD', 'Invalid webhook payload.', 422);
  }
  const parsed = eventSchema.safeParse(body);
  if (!parsed.success) return errorResponse('INVALID_PAYLOAD', 'Invalid webhook payload.', 422);
  const event = parsed.data;
  if (event.business_id !== config.DODO_PAYMENTS_BUSINESS_ID)
    return errorResponse(
      'BILLING_CONFIGURATION_MISMATCH',
      'Webhook does not match this environment.',
      422,
    );
  if (!subscriptionEvents.has(event.type) && !paymentEvents.has(event.type))
    return Response.json({ data: { ignored: true } });
  if (!dodoConfigured(env))
    return errorResponse('BILLING_UNAVAILABLE', 'Billing is temporarily unavailable.', 503);
  const receipt = {
    fingerprint: `dodo:${id}`,
    eventName: event.type,
    occurredAt: new Date(event.timestamp),
  };
  try {
    if (paymentEvents.has(event.type)) {
      if (
        !event.data.payment_id ||
        event.data.payload_type !== (event.type === 'payment.succeeded' ? 'Payment' : 'Refund')
      )
        return errorResponse('INVALID_PAYLOAD', 'Webhook resource does not match event type.', 422);
      const payment = await dodoClient(env).getPayment(event.data.payment_id);
      if (payment.payment_id !== event.data.payment_id) throw new Error('BILLING_ID_MISMATCH');
      if (
        payment.brand_id !== config.DODO_PAYMENTS_BRAND_ID ||
        payment.business_id !== config.DODO_PAYMENTS_BUSINESS_ID
      )
        throw new Error('BILLING_CONFIGURATION_MISMATCH');
      const subscriptionId =
        payment.subscription_id ??
        (payment.subscription_ids?.length === 1 ? payment.subscription_ids[0] : undefined);
      if (!subscriptionId) return Response.json({ data: { ignored: true } });
      const result = await syncDodoSubscription(env, subscriptionId, receipt);
      if (
        !result.retired &&
        payment.status === 'succeeded' &&
        (payment.charge_type === 'new' || payment.charge_type === 'renewal')
      ) {
        const owned = await drizzle(env.DB)
          .select()
          .from(subscriptions)
          .where(eq(subscriptions.lemonSqueezySubscriptionId, subscriptionId))
          .get();
        if (
          owned?.billingProvider !== 'dodo' ||
          owned.lemonSqueezyCustomerId !== payment.customer.customer_id
        )
          throw new Error('BILLING_OWNER_MISMATCH');
        await recordPayment(
          env,
          subscriptionId,
          payment.payment_id,
          {
            billing_reason: payment.charge_type === 'renewal' ? 'renewal' : 'initial',
            status: 'paid',
            refunded:
              event.type === 'refund.succeeded' ||
              Boolean(payment.refund_status && payment.refund_status !== 'none'),
            total: payment.total_amount,
            subtotal: Math.max(0, payment.total_amount - (payment.tax ?? 0)),
            currency: payment.currency,
            test_mode: owned.testMode,
            created_at: payment.created_at,
          },
          receipt.fingerprint,
          'dodo',
        );
      }
      return Response.json({ data: { processed: true, ...result } });
    }
    if (!event.data.subscription_id || event.data.payload_type !== 'Subscription')
      return errorResponse('INVALID_PAYLOAD', 'Webhook resource does not match event type.', 422);
    const result = await syncDodoSubscription(env, event.data.subscription_id, receipt);
    return Response.json({ data: { processed: true, ...result } });
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    const rejected = [
      'BILLING_CONFIGURATION_MISMATCH',
      'BILLING_ID_MISMATCH',
      'BILLING_OWNER_MISMATCH',
      'MISSING_OWNER',
      'SUBSCRIPTION_REPLACEMENT_REFUSED',
    ].includes(code);
    return errorResponse(
      rejected ? code : 'BILLING_SYNC_FAILED',
      rejected
        ? 'Subscription verification was rejected.'
        : 'Subscription verification is temporarily unavailable.',
      rejected ? 422 : 503,
    );
  }
}

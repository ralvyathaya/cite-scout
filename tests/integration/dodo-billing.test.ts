import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { billingWebhookReceipts, productEvents, subscriptions } from '../../src/db/schema';
import { signCheckoutIntent } from '../../src/integrations/dodo/signature';
import { deleteAccountData } from '../../src/server/account-deletion';
import { mcpEntitlement } from '../../src/server/mcp/entitlement';
import { billingRoutes } from '../../src/server/routes/billing';
import { handleDodoWebhook } from '../../src/server/routes/dodo-webhook';
import { paidProjectSql, planLimitSql } from '../../src/server/scan-policy';
import { billingEnv, cookie, db, seed, subscription } from './fixtures';

const api = 'https://test.dodopayments.com';
const brand = 'brand_citescout_test';
const business = 'bus_citescout_test';
const productId = 'pdt_starter_month';
const webhookKey = 'dodo-webhook-test-key';
const dodoEnv = {
  ...billingEnv,
  BILLING_PROVIDER: 'dodo',
  BILLING_PLANS_ENABLED: 'true',
  DODO_PAYMENTS_TEST_MODE: 'true',
  DODO_PAYMENTS_API_KEY: 'dodo_test_example',
  DODO_PAYMENTS_WEBHOOK_KEY: `whsec_${btoa(webhookKey)}`,
  DODO_PAYMENTS_BRAND_ID: brand,
  DODO_PAYMENTS_BUSINESS_ID: business,
  DODO_PAYMENTS_PRODUCTS: JSON.stringify({
    test: { starter: { month: productId } },
    live: { starter: { month: 'pdt_live_starter_month' } },
  }),
};

function billing(path: string, sessionCookie: string, body?: object, env = dodoEnv) {
  return billingRoutes.fetch(
    new Request(`https://citescout.test${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Cookie: sessionCookie, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
    env,
  );
}

async function webhook(
  data: object,
  {
    type = 'subscription.active',
    occurredAt = new Date(),
    businessId = business,
    messageId = crypto.randomUUID(),
    tamper = false,
  } = {},
) {
  const body = JSON.stringify({
    business_id: businessId,
    type,
    timestamp: occurredAt.toISOString(),
    data,
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(webhookKey),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, encoder.encode(`${messageId}.${timestamp}.${body}`)),
  );
  return handleDodoWebhook(
    new Request('https://citescout.test/api/webhooks/dodo', {
      method: 'POST',
      headers: {
        'webhook-id': messageId,
        'webhook-timestamp': timestamp,
        'webhook-signature': `v1,${btoa(String.fromCharCode(...signature))}`,
      },
      body: tamper ? `${body} ` : body,
    }),
    dodoEnv,
  );
}

const product = {
  product_id: productId,
  brand_id: brand,
  is_recurring: true,
  price: {
    type: 'recurring_price',
    currency: 'USD',
    price: 2900,
    payment_frequency_interval: 'Month',
    payment_frequency_count: 1,
  },
};

async function canonical(userId: string) {
  return {
    subscription_id: `sub_${crypto.randomUUID()}`,
    brand_id: brand,
    product_id: productId,
    customer: { customer_id: `cus_${crypto.randomUUID()}` },
    metadata: {
      citescout_user_id: userId,
      citescout_checkout_proof: await signCheckoutIntent(dodoEnv.BETTER_AUTH_SECRET, [
        userId,
        productId,
        brand,
        true,
      ]),
    },
    status: 'active',
    cancel_at_next_billing_date: false,
    created_at: new Date(Date.now() - 86_400_000).toISOString(),
    next_billing_date: new Date(Date.now() + 86_400_000).toISOString(),
    payment_frequency_interval: 'Month',
    payment_frequency_count: 1,
    trial_period_days: 0,
    quantity: 1,
  };
}

const subscriptionEvent = (remote: { subscription_id: string }) => ({
  payload_type: 'Subscription',
  subscription_id: remote.subscription_id,
});

describe('Dodo billing', () => {
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('UNEXPECTED_NETWORK'));
  });
  afterEach(() => vi.restoreAllMocks());

  it('rejects a Dodo redirect without using an unsupported Worker fetch mode', async () => {
    const { userId } = await seed(0);
    const fetcher = vi.mocked(globalThis.fetch);
    fetcher.mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { Location: 'https://example.test/redirect' },
      }),
    );

    const response = await billing('/checkout', await cookie(userId), {
      planId: 'starter',
      interval: 'month',
    });

    expect(response.status).toBe(502);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[1]?.redirect).toBe('manual');
  });

  it('recognizes Dodo subscriptions without any Lemon Squeezy bindings', async () => {
    const stage = { ...dodoEnv };
    for (const key of Object.keys(stage)) {
      if (key.startsWith('LEMON_SQUEEZY_')) Reflect.deleteProperty(stage, key);
    }
    const { userId, projectId } = await seed(0);
    const remote = await canonical(userId);
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(Response.json(remote));
    expect((await webhook(subscriptionEvent(remote))).status).toBe(200);

    const response = await billing('/status', await cookie(userId), undefined, stage);
    expect(await response.json()).toMatchObject({
      data: { plan: { id: 'starter' }, entitlement: { canScan: true } },
    });
    const eligibility = await stage.DB.prepare(
      `SELECT ${paidProjectSql(stage, 'geo')} AS allowed FROM projects p WHERE p.id = ?`,
    )
      .bind(Date.now(), projectId)
      .first();
    expect(eligibility).toEqual({ allowed: 1 });
    await expect(mcpEntitlement(stage, userId)).resolves.toEqual({
      plan: { id: 'starter', name: 'Starter' },
      paid: true,
      allowed: true,
      reasons: [],
    });
  });

  it('creates a hosted checkout only for a verified selected product and signs account metadata', async () => {
    const { userId } = await seed(0);
    const session = await cookie(userId);
    const status = await billing('/status', session);
    expect(await status.json()).toMatchObject({
      data: { checkoutAvailable: true, entitlement: { canScan: false } },
    });
    const fetcher = vi.mocked(globalThis.fetch);
    const selection = { planId: 'starter', interval: 'month' };
    expect((await billing('/checkout', session, { ...selection, interval: 'year' })).status).toBe(
      503,
    );
    expect(
      (
        await billing('/checkout', session, selection, {
          ...dodoEnv,
          DODO_PAYMENTS_TEST_MODE: 'false',
        })
      ).status,
    ).toBe(503);
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockResolvedValueOnce(
      Response.json({ ...product, price: { ...product.price, price: 3000 } }),
    );
    expect((await billing('/checkout', session, selection)).status).toBe(502);
    expect(fetcher).toHaveBeenCalledTimes(1);
    fetcher.mockResolvedValueOnce(Response.json(product)).mockResolvedValueOnce(
      Response.json({
        session_id: 'cks_test',
        checkout_url: 'https://checkout.dodopayments.com/session',
      }),
    );
    const response = await billing('/checkout', session, selection);
    expect(await response.json()).toEqual({
      data: { url: 'https://checkout.dodopayments.com/session' },
    });
    const [url, init] = fetcher.mock.calls[2] ?? [];
    expect(url).toBe(`${api}/checkouts`);
    expect(init?.method).toBe('POST');
    if (typeof init?.body !== 'string') throw new Error('Missing checkout payload');
    const remote = await canonical(userId);
    expect(JSON.parse(init.body)).toMatchObject({
      product_cart: [{ product_id: productId, quantity: 1 }],
      customer: { email: `${userId}@example.test` },
      metadata: remote.metadata,
    });
  });

  it('rejects tampered events, foreign merchants and unproven owners', async () => {
    const { userId } = await seed(0);
    const remote = await canonical(userId);
    const data = subscriptionEvent(remote);
    expect((await webhook(data, { tamper: true })).status).toBe(401);
    expect((await webhook(data, { businessId: 'bus_other' })).status).toBe(422);
    const fetcher = vi.mocked(globalThis.fetch);
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockResolvedValueOnce(
      Response.json({
        ...remote,
        metadata: { ...remote.metadata, citescout_checkout_proof: 'untrusted' },
      }),
    );
    expect((await webhook(data)).status).toBe(422);
    expect(
      await db.select().from(subscriptions).where(eq(subscriptions.userId, userId)).get(),
    ).toBeUndefined();
  });

  it('reconciles access, ignores older state, and opens the verified customer portal', async () => {
    const { userId, projectId } = await seed(0);
    const session = await cookie(userId);
    const remote = await canonical(userId);
    const data = subscriptionEvent(remote);
    const fetcher = vi.mocked(globalThis.fetch);
    const messageId = crypto.randomUUID();
    const occurredAt = new Date();
    fetcher
      .mockResolvedValueOnce(Response.json(remote))
      .mockResolvedValueOnce(Response.json(remote));
    expect((await webhook(data, { messageId, occurredAt })).status).toBe(200);
    expect((await webhook(data, { messageId, occurredAt })).status).toBe(200);
    const receipts = await db
      .select()
      .from(billingWebhookReceipts)
      .where(eq(billingWebhookReceipts.fingerprint, `dodo:${messageId}`));
    expect(receipts).toHaveLength(1);
    expect(await (await billing('/status', session)).json()).toMatchObject({
      data: {
        plan: { id: 'starter', interval: 'month' },
        entitlement: { canScan: true },
        portalAvailable: true,
      },
    });
    const project = await dodoEnv.DB.prepare(
      `SELECT ${paidProjectSql(dodoEnv, 'geo')} AS entitled, ${planLimitSql(dodoEnv, 'promptLimit')} AS prompt_limit FROM projects p WHERE p.id=?`,
    )
      .bind(Date.now(), projectId)
      .first();
    expect(project).toMatchObject({ entitled: 1, prompt_limit: 5 });

    fetcher
      .mockResolvedValueOnce(Response.json(remote))
      .mockResolvedValueOnce(Response.json({ link: 'https://customer.dodopayments.com/portal' }));
    expect(await (await billing('/portal', session, {})).json()).toEqual({
      data: { url: 'https://customer.dodopayments.com/portal' },
    });
    expect(fetcher.mock.calls.at(-1)?.[0]).toContain(
      `/customers/${remote.customer.customer_id}/customer-portal/session?return_url=`,
    );

    const cancelled = { ...remote, status: 'cancelled', cancelled_at: new Date().toISOString() };
    fetcher
      .mockResolvedValueOnce(Response.json(cancelled))
      .mockResolvedValueOnce(Response.json(remote));
    expect(
      (
        await webhook(data, {
          type: 'subscription.cancelled',
          occurredAt: new Date(occurredAt.getTime() + 1000),
        })
      ).status,
    ).toBe(200);
    expect(
      (await webhook(data, { occurredAt: new Date(occurredAt.getTime() - 1000) })).status,
    ).toBe(200);
    expect(await (await billing('/status', session)).json()).toMatchObject({
      data: { entitlement: { canScan: false } },
    });
  });

  it('keeps Lemon Squeezy subscribers on their own portal when Dodo is selected', async () => {
    const { userId } = await seed(0, true);
    const session = await cookie(userId);
    const saved = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.userId, userId))
      .get();
    if (!saved) throw new Error('Missing legacy subscription');
    const fetcher = vi.mocked(globalThis.fetch);
    expect(
      (await billing('/checkout', session, { planId: 'starter', interval: 'month' })).status,
    ).toBe(409);
    expect(fetcher).not.toHaveBeenCalled();
    const remote = subscription(saved.lemonSqueezySubscriptionId);
    fetcher.mockResolvedValueOnce(Response.json({ data: remote }));
    expect(await (await billing('/portal', session, {})).json()).toEqual({
      data: { url: remote.attributes.urls.customer_portal },
    });
    expect(fetcher.mock.calls[0]?.[0]).toContain('api.lemonsqueezy.com');
  });

  it('records a canonical payment once and marks a later refund', async () => {
    const { userId } = await seed(0);
    const remote = await canonical(userId);
    const payment = {
      payment_id: `pay_${crypto.randomUUID()}`,
      subscription_id: remote.subscription_id,
      customer: remote.customer,
      brand_id: brand,
      business_id: business,
      status: 'succeeded',
      charge_type: 'new',
      total_amount: 3190,
      tax: 290,
      currency: 'USD',
      created_at: new Date().toISOString(),
    };
    const fetcher = vi.mocked(globalThis.fetch);
    fetcher
      .mockResolvedValueOnce(Response.json(payment))
      .mockResolvedValueOnce(Response.json(remote));
    expect(
      (
        await webhook(
          { payload_type: 'Payment', payment_id: payment.payment_id },
          { type: 'payment.succeeded' },
        )
      ).status,
    ).toBe(200);
    fetcher
      .mockResolvedValueOnce(Response.json({ ...payment, refund_status: 'full' }))
      .mockResolvedValueOnce(Response.json(remote));
    expect(
      (
        await webhook(
          { payload_type: 'Refund', payment_id: payment.payment_id },
          { type: 'refund.succeeded' },
        )
      ).status,
    ).toBe(200);
    const events = await db
      .select()
      .from(productEvents)
      .where(eq(productEvents.dedupeKey, `invoice:dodo:${payment.payment_id}`));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      name: 'payment_verified',
      userId,
    });
    expect(events[0]?.propertiesJson).toContain('"refunded":true');
  });

  it('blocks deletion of a paying Dodo account and retires an ended subscription', async () => {
    const { userId } = await seed(0);
    const remote = await canonical(userId);
    const fetcher = vi.mocked(globalThis.fetch);
    fetcher
      .mockResolvedValueOnce(Response.json(remote))
      .mockResolvedValueOnce(Response.json(remote));
    expect((await webhook(subscriptionEvent(remote))).status).toBe(200);
    await expect(deleteAccountData(dodoEnv, userId)).rejects.toThrow('ACTIVE_SUBSCRIPTION');
    fetcher.mockResolvedValueOnce(Response.json({ ...remote, status: 'expired' }));
    await expect(deleteAccountData(dodoEnv, userId)).resolves.toBe(true);
    const receipt = await db
      .select()
      .from(billingWebhookReceipts)
      .where(eq(billingWebhookReceipts.fingerprint, `retired:dodo:${remote.subscription_id}`))
      .get();
    expect(receipt).toMatchObject({ provider: 'dodo', eventName: 'subscription_retired' });
  });
});

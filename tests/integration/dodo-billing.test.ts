import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { billingWebhookReceipts, productEvents, subscriptions } from '../../src/db/schema';
import { signCheckoutIntent } from '../../src/integrations/dodo/signature';
import { deleteAccountData } from '../../src/server/account-deletion';
import { mcpEntitlement } from '../../src/server/mcp/entitlement';
import { billingRoutes } from '../../src/server/routes/billing';
import { handleDodoWebhook } from '../../src/server/routes/dodo-webhook';
import { paidProjectSql, planLimitSql } from '../../src/server/scan-policy';
import { publicPlans } from '../../src/shared/plans';
import { cookie, db, seed, withBindings } from './fixtures';

const api = 'https://test.dodopayments.com';
const brand = 'brand_citescout_test';
const business = 'bus_citescout_test';
const productId = 'pdt_starter_month';
const webhookKey = 'dodo-webhook-test-key';
const dodoEnv = withBindings({
  EXTERNAL_INTEGRATIONS_ENABLED: 'true',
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
});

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
    env = dodoEnv,
    signingKey = webhookKey,
    signedAt = Date.now(),
    scheme = 'v1',
    signedId = '',
  } = {},
) {
  const body = JSON.stringify({
    business_id: businessId,
    type,
    timestamp: occurredAt.toISOString(),
    data,
  });
  const timestamp = String(Math.floor(signedAt / 1000));
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(signingKey),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      'HMAC',
      key,
      encoder.encode(`${signedId || messageId}.${timestamp}.${body}`),
    ),
  );
  return handleDodoWebhook(
    new Request('https://citescout.test/api/webhooks/dodo', {
      method: 'POST',
      headers: {
        'webhook-id': messageId,
        'webhook-timestamp': timestamp,
        'webhook-signature': `${scheme},${btoa(String.fromCharCode(...signature))}`,
      },
      body: tamper ? `${body} ` : body,
    }),
    env,
  );
}

async function storedSubscription(userId: string) {
  return db.select().from(subscriptions).where(eq(subscriptions.userId, userId)).get();
}

async function paidAt(env: CloudflareBindings, projectId: string, at: number) {
  return env.DB.prepare(
    `SELECT ${paidProjectSql(env, 'geo')} AS allowed FROM projects p WHERE p.id = ?`,
  )
    .bind(at, projectId)
    .first<{ allowed: number }>();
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

  it('recognizes Dodo subscriptions for status, scan eligibility and MCP', async () => {
    const stage = dodoEnv;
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
        } as CloudflareBindings)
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

  it('rejects every invalid signature before any Dodo call or write', async () => {
    const { userId } = await seed(0);
    const data = subscriptionEvent(await canonical(userId));
    const invalid = [
      { signingKey: 'another-webhook-key' },
      { signedAt: Date.now() - 301_000 },
      { signedAt: Date.now() + 301_000 },
      { scheme: 'v2' },
      { signedId: crypto.randomUUID() },
    ];
    for (const options of invalid) {
      const response = await webhook(data, options);
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ error: { code: 'INVALID_SIGNATURE' } });
    }
    const unsigned = await handleDodoWebhook(
      new Request('https://citescout.test/api/webhooks/dodo', {
        method: 'POST',
        body: JSON.stringify({ business_id: business, type: 'subscription.active', data }),
      }),
      dodoEnv,
    );
    expect(unsigned.status).toBe(401);
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(await storedSubscription(userId)).toBeUndefined();
    expect(await db.select().from(billingWebhookReceipts)).not.toContainEqual(
      expect.objectContaining({ resourceId: data.subscription_id }),
    );
  });

  it('renews with the plan allowance and records each paid period once', async () => {
    const { userId, projectId } = await seed(0);
    const session = await cookie(userId);
    const remote = await canonical(userId);
    const fetcher = vi.mocked(globalThis.fetch);
    const activatedAt = new Date(Date.now() - 60_000);
    fetcher.mockResolvedValueOnce(Response.json(remote));
    expect((await webhook(subscriptionEvent(remote), { occurredAt: activatedAt })).status).toBe(
      200,
    );

    const nextPeriod = new Date(Date.parse(remote.next_billing_date) + 30 * 86_400_000);
    const renewed = { ...remote, next_billing_date: nextPeriod.toISOString() };
    const payment = {
      payment_id: `pay_${crypto.randomUUID()}`,
      subscription_id: remote.subscription_id,
      customer: remote.customer,
      brand_id: brand,
      business_id: business,
      status: 'succeeded',
      charge_type: 'renewal',
      total_amount: 2900,
      tax: 0,
      currency: 'USD',
      created_at: new Date().toISOString(),
    };
    fetcher.mockResolvedValueOnce(Response.json(renewed));
    expect(
      (
        await webhook(subscriptionEvent(remote), {
          type: 'subscription.renewed',
          occurredAt: new Date(activatedAt.getTime() + 1000),
        })
      ).status,
    ).toBe(200);
    // The same delivery twice (same webhook-id) leaves one receipt and one payment record.
    const messageId = crypto.randomUUID();
    const paidAtStamp = new Date(activatedAt.getTime() + 2000);
    for (let delivery = 0; delivery < 2; delivery += 1) {
      fetcher
        .mockResolvedValueOnce(Response.json(payment))
        .mockResolvedValueOnce(Response.json(renewed));
      expect(
        (
          await webhook(
            { payload_type: 'Payment', payment_id: payment.payment_id },
            { type: 'payment.succeeded', messageId, occurredAt: paidAtStamp },
          )
        ).status,
      ).toBe(200);
    }

    expect((await storedSubscription(userId))?.renewsAt?.getTime()).toBe(nextPeriod.getTime());
    const starter = publicPlans.find((plan) => plan.id === 'starter');
    expect(await (await billing('/status', session)).json()).toMatchObject({
      data: {
        plan: { id: 'starter', interval: 'month' },
        entitlement: { canScan: true, warning: null },
        allowance: { promptLimit: starter?.promptLimit, dailyChecks: starter?.dailyChecks },
      },
    });
    const limits = await dodoEnv.DB.prepare(
      `SELECT ${planLimitSql(dodoEnv, 'promptLimit')} AS prompts, ${planLimitSql(dodoEnv, 'dailyChecks')} AS daily FROM projects p WHERE p.id=?`,
    )
      .bind(projectId)
      .first();
    expect(limits).toEqual({ prompts: starter?.promptLimit, daily: starter?.dailyChecks });
    expect(
      await db
        .select()
        .from(billingWebhookReceipts)
        .where(eq(billingWebhookReceipts.fingerprint, `dodo:${messageId}`)),
    ).toHaveLength(1);
    const events = await db
      .select()
      .from(productEvents)
      .where(eq(productEvents.dedupeKey, `invoice:dodo:${payment.payment_id}`));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ name: 'renewal_verified', userId });
    expect(events[0]?.propertiesJson).toContain('"billingReason":"renewal"');
  });

  it('keeps access until the period ends after cancelling at the next billing date', async () => {
    const { userId, projectId } = await seed(0);
    const session = await cookie(userId);
    const remote = await canonical(userId);
    const fetcher = vi.mocked(globalThis.fetch);
    fetcher
      .mockResolvedValueOnce(Response.json(remote))
      .mockResolvedValueOnce(Response.json({ ...remote, cancel_at_next_billing_date: true }));
    const activatedAt = new Date(Date.now() - 60_000);
    expect((await webhook(subscriptionEvent(remote), { occurredAt: activatedAt })).status).toBe(
      200,
    );
    expect(
      (
        await webhook(subscriptionEvent(remote), {
          type: 'subscription.updated',
          occurredAt: new Date(activatedAt.getTime() + 1000),
        })
      ).status,
    ).toBe(200);

    const periodEnd = Date.parse(remote.next_billing_date);
    expect(await storedSubscription(userId)).toMatchObject({
      status: 'cancelled',
      cancelled: true,
    });
    expect((await storedSubscription(userId))?.endsAt?.getTime()).toBe(periodEnd);
    expect(await (await billing('/status', session)).json()).toMatchObject({
      data: { entitlement: { canScan: true }, checkoutAvailable: false },
    });
    await expect(mcpEntitlement(dodoEnv, userId)).resolves.toMatchObject({ paid: true });
    expect(await paidAt(dodoEnv, projectId, Date.now())).toEqual({ allowed: 1 });
    expect(await paidAt(dodoEnv, projectId, periodEnd)).toEqual({ allowed: 0 });
    expect(await paidAt(dodoEnv, projectId, periodEnd + 1)).toEqual({ allowed: 0 });
  });

  it('ends access on expiry and ignores a late older renewal', async () => {
    const { userId, projectId } = await seed(0);
    const session = await cookie(userId);
    const remote = await canonical(userId);
    const fetcher = vi.mocked(globalThis.fetch);
    const activatedAt = new Date(Date.now() - 60_000);
    fetcher
      .mockResolvedValueOnce(Response.json(remote))
      .mockResolvedValueOnce(
        Response.json({
          ...remote,
          status: 'expired',
          expires_at: new Date(Date.now() - 1000).toISOString(),
        }),
      )
      .mockResolvedValueOnce(Response.json(remote));
    expect((await webhook(subscriptionEvent(remote), { occurredAt: activatedAt })).status).toBe(
      200,
    );
    expect(
      (
        await webhook(subscriptionEvent(remote), {
          type: 'subscription.expired',
          occurredAt: new Date(activatedAt.getTime() + 2000),
        })
      ).status,
    ).toBe(200);
    // Delivered last but stamped before the expiry: the newer provider state wins.
    expect(
      (
        await webhook(subscriptionEvent(remote), {
          type: 'subscription.renewed',
          occurredAt: new Date(activatedAt.getTime() + 1000),
        })
      ).status,
    ).toBe(200);

    expect(await storedSubscription(userId)).toMatchObject({ status: 'expired' });
    expect(await (await billing('/status', session)).json()).toMatchObject({
      data: { entitlement: { canScan: false, warning: 'expired' }, checkoutAvailable: true },
    });
    expect(await paidAt(dodoEnv, projectId, Date.now())).toEqual({ allowed: 0 });
    await expect(mcpEntitlement(dodoEnv, userId)).resolves.toMatchObject({
      paid: false,
      reasons: ['SUBSCRIPTION_NOT_ACTIVE'],
    });
  });

  it('never turns a test-mode subscription into live access', async () => {
    const liveEnv = {
      ...dodoEnv,
      DODO_PAYMENTS_TEST_MODE: 'false',
      DODO_PAYMENTS_API_KEY: 'dodo_live_example',
    } as CloudflareBindings;
    const { userId, projectId } = await seed(0);
    const session = await cookie(userId);
    const remote = await canonical(userId);
    const fetcher = vi.mocked(globalThis.fetch);
    fetcher.mockResolvedValueOnce(Response.json(remote));
    expect((await webhook(subscriptionEvent(remote))).status).toBe(200);
    expect(await storedSubscription(userId)).toMatchObject({ status: 'active', testMode: true });

    // The same stored row read by a live deployment grants nothing.
    expect(await (await billing('/status', session, undefined, liveEnv)).json()).toMatchObject({
      data: { plan: null, allowance: null, entitlement: { canScan: false } },
    });
    expect(await paidAt(liveEnv, projectId, Date.now())).toEqual({ allowed: 0 });
    await expect(mcpEntitlement(liveEnv, userId)).resolves.toMatchObject({
      plan: null,
      paid: false,
    });

    // A test-mode product delivered to the live webhook is rejected and stores nothing.
    const other = await seed(0);
    const testRemote = await canonical(other.userId);
    fetcher.mockResolvedValueOnce(Response.json(testRemote));
    const response = await webhook(subscriptionEvent(testRemote), { env: liveEnv });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      error: { code: 'BILLING_CONFIGURATION_MISMATCH' },
    });
    expect(await storedSubscription(other.userId)).toBeUndefined();
  });
});

import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { Hono } from 'hono';
import { billingSelectionSchema, monthlyCheckLimit, publicPlans } from '../../shared/plans';
import { subscriptions } from '../../db/schema';
import { getEntitlement } from '../../domain/entitlements';
import { safeRedirect } from '../../domain/redirects';
import { signCheckoutIntent } from '../../integrations/dodo/signature';
import { createAuth } from '../auth';
import { getConfig } from '../config';
import { subscriptionEnded } from '../billing-sync';
import { dodoPlanProducts, subscriptionPlan } from '../billing-plans';
import {
  dodoClient,
  dodoConfigured,
  dodoPortalCustomer,
  previousSubscriptionState,
  verifyDodoCheckoutProduct,
} from '../dodo-billing';
import { readJson, requireSession } from '../http';
import { consumeRateLimit } from '../rate-limit';
import { eventStatement } from '../v2/events';
import { cancelReasonSchema } from '../../shared/cancel-reasons';

export const billingRoutes = new Hono<{ Bindings: CloudflareBindings }>();

billingRoutes.get('/status', async (c) => {
  const session = await requireSession(c, createAuth(c.env));
  if (!session)
    return c.json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } }, 401);
  const db = drizzle(c.env.DB);
  const subscription = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.userId, session.user.id))
    .get();
  const config = getConfig(c.env);
  const plan = subscriptionPlan(config, subscription ?? null);
  const plansEnabled = config.BILLING_PLANS_ENABLED === 'true';
  const products = dodoPlanProducts(config);
  const ready = dodoConfigured(c.env) && plansEnabled;
  const checkoutAvailable = ready && (!subscription || subscriptionEnded(subscription));
  const now = new Date();
  return c.json({
    data: {
      subscription: subscription ?? null,
      plan,
      plansEnabled,
      checkoutOptions: publicPlans.flatMap((value) =>
        (['month', 'year'] as const).map((interval) => ({
          planId: value.id,
          interval,
          available: checkoutAvailable && Boolean(products[value.id]?.[interval]),
        })),
      ),
      allowance: plan
        ? {
            promptLimit: plan.promptLimit,
            dailyChecks: plan.dailyChecks,
            monthlyChecks: monthlyCheckLimit(plan, now),
          }
        : null,
      checkoutAvailable,
      portalAvailable: Boolean(plan) && dodoConfigured(c.env),
      availabilityMessage: ready
        ? null
        : 'Billing is not available yet. Contact support@cite-scout.com for help.',
      entitlement: getEntitlement(
        subscription && plan ? { status: subscription.status, endsAt: subscription.endsAt } : null,
        now,
      ),
    },
  });
});

billingRoutes.post('/checkout', async (c) => {
  const config = getConfig(c.env);
  const session = await requireSession(c, createAuth(c.env));
  if (!session)
    return c.json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } }, 401);
  if (config.BILLING_PLANS_ENABLED !== 'true' || !dodoConfigured(c.env))
    return c.json(
      {
        error: {
          code: 'INTEGRATION_DISABLED',
          message: 'Checkout is not configured yet. Contact support@cite-scout.com for help.',
        },
      },
      503,
    );
  const payload = c.req.raw.body === null ? {} : await readJson(c.req.raw, 1024);
  const selection = billingSelectionSchema.safeParse(payload);
  if (!selection.success)
    return c.json(
      {
        error: {
          code: 'INVALID_SELECTION',
          message: 'Choose a plan and billing interval to continue.',
        },
      },
      422,
    );
  const productId = dodoPlanProducts(config)[selection.data.planId]?.[selection.data.interval];
  if (!productId)
    return c.json(
      { error: { code: 'INTEGRATION_DISABLED', message: 'Checkout is not available yet.' } },
      503,
    );
  const db = drizzle(c.env.DB);
  const current = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.userId, session.user.id))
    .get();
  if (current && !subscriptionEnded(current))
    return c.json(
      {
        error: {
          code: 'ALREADY_SUBSCRIBED',
          message: 'Manage your existing subscription in the billing portal.',
        },
      },
      409,
    );
  const redirectUrl = safeRedirect('/app/billing?checkout=complete', c.env.APP_URL);
  try {
    if (current && !subscriptionEnded(await previousSubscriptionState(c.env, current)))
      return c.json(
        {
          error: {
            code: 'ALREADY_SUBSCRIBED',
            message: 'Manage your existing subscription in the billing portal.',
          },
        },
        409,
      );
    const client = dodoClient(c.env);
    await verifyDodoCheckoutProduct(c.env, client, productId);
    const proof = await signCheckoutIntent(c.env.BETTER_AUTH_SECRET, [
      session.user.id,
      productId,
      config.DODO_PAYMENTS_BRAND_ID,
      config.DODO_PAYMENTS_TEST_MODE === 'true',
    ]);
    const url = await client.createCheckout({
      productId,
      email: session.user.email,
      returnUrl: redirectUrl,
      metadata: { citescout_user_id: session.user.id, citescout_checkout_proof: proof },
    });
    return c.json({ data: { url } });
  } catch {
    return c.json(
      {
        error: { code: 'CHECKOUT_UNAVAILABLE', message: 'Checkout is temporarily unavailable.' },
      },
      502,
    );
  }
});

// Optional cancel survey shown before the Dodo portal. It never blocks cancelling: the client
// opens the portal whether this succeeds, fails or is skipped.
// shortcut: reasons live in product_events, which is purged after 90 days; move them to their
// own table if longer history is needed.
billingRoutes.post('/cancel-reason', async (c) => {
  const session = await requireSession(c, createAuth(c.env));
  if (!session)
    return c.json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } }, 401);
  const parsed = cancelReasonSchema.safeParse(await readJson(c.req.raw, 4096));
  if (!parsed.success)
    return c.json(
      {
        error: {
          code: 'INVALID_CANCEL_REASON',
          message: 'Choose a reason and keep the note under 500 characters.',
        },
      },
      422,
    );
  const userId = session.user.id;
  if (!(await consumeRateLimit(c.env.DB, `cancel-reason:${userId}`, 10, 3600)))
    return c.json(
      { error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again later.' } },
      429,
    );
  const now = new Date();
  const { note, reason } = parsed.data;
  // One reason per user per UTC day; a repeat the same day is ignored, not an error.
  await eventStatement(c.env, {
    name: 'cancel_reason',
    dedupeKey: `cancel-reason:${userId}:${now.toISOString().slice(0, 10)}`,
    userId,
    properties: note ? { reason, note } : { reason },
    now,
  }).run();
  return c.json({ data: { saved: true } });
});

billingRoutes.post('/portal', async (c) => {
  const session = await requireSession(c, createAuth(c.env));
  if (!session)
    return c.json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } }, 401);
  const db = drizzle(c.env.DB);
  const owned = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.userId, session.user.id))
    .get();
  if (!owned)
    return c.json(
      { error: { code: 'NO_SUBSCRIPTION', message: 'No subscription is linked to this account.' } },
      404,
    );
  if (!dodoConfigured(c.env))
    return c.json(
      { error: { code: 'BILLING_UNAVAILABLE', message: 'Billing is not available yet.' } },
      503,
    );
  try {
    const customerId = await dodoPortalCustomer(c.env, owned);
    const url = await dodoClient(c.env).createPortal(
      customerId,
      safeRedirect('/app/billing', c.env.APP_URL),
    );
    return c.json({ data: { url } });
  } catch {
    return c.json(
      {
        error: {
          code: 'PORTAL_UNAVAILABLE',
          message: 'Billing portal is temporarily unavailable.',
        },
      },
      502,
    );
  }
});

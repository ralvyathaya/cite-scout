import { eq, or } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { Hono } from 'hono';
import { z } from 'zod';
import { subscriptions } from '../../db/schema';
import { syncDodoSubscription } from '../dodo-billing';
import { readJson } from '../http';
import { getConfig } from '../config';
import { reconcileGeoSubmission } from '../v2/collectors';
import { reconcileGeoProviderCost } from '../v2/geo-provider-budget';

const inputSchema = z
  .object({ userId: z.string().min(1).optional(), subscriptionId: z.string().min(1).optional() })
  .refine((value) => Boolean(value.userId ?? value.subscriptionId));
export const operatorRoutes = new Hono<{ Bindings: CloudflareBindings }>();
operatorRoutes.use('*', async (c, next) => {
  const config = getConfig(c.env);
  const authorization = c.req.header('Authorization');
  if (!authorization?.startsWith('Bearer ') || !config.OPERATOR_SECRET)
    return c.json(
      { error: { code: 'UNAUTHORIZED', message: 'Invalid operator credential.' } },
      401,
    );
  const provided = authorization.slice(7);
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(provided)),
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(config.OPERATOR_SECRET)),
  ]);
  const left = new Uint8Array(a);
  const right = new Uint8Array(b);
  let difference = 0;
  for (let index = 0; index < left.length; index += 1)
    difference |= (left[index] ?? 0) ^ (right[index] ?? 0);
  if (difference !== 0)
    return c.json(
      { error: { code: 'UNAUTHORIZED', message: 'Invalid operator credential.' } },
      401,
    );
  await next();
});
operatorRoutes.post('/billing/reconcile', async (c) => {
  const parsed = inputSchema.safeParse(await readJson(c.req.raw));
  if (!parsed.success)
    return c.json(
      { error: { code: 'VALIDATION_ERROR', message: 'Provide a user or subscription ID.' } },
      422,
    );
  const db = drizzle(c.env.DB);
  const local = await db
    .select()
    .from(subscriptions)
    .where(
      or(
        parsed.data.userId ? eq(subscriptions.userId, parsed.data.userId) : undefined,
        parsed.data.subscriptionId
          ? eq(subscriptions.dodoSubscriptionId, parsed.data.subscriptionId)
          : undefined,
      ),
    )
    .get();
  if (!local)
    return c.json({ error: { code: 'NOT_FOUND', message: 'Subscription was not found.' } }, 404);
  await syncDodoSubscription(c.env, local.dodoSubscriptionId);
  return c.json({ data: { reconciled: true, subscriptionId: local.dodoSubscriptionId } });
});
operatorRoutes.post('/geo/reconcile', async (c) => {
  const parsed = z
    .object({ itemId: z.string().min(1).max(100), taskId: z.string().min(1).max(100).nullable() })
    .safeParse(await readJson(c.req.raw));
  if (!parsed.success)
    return c.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message:
            'Provide an uncertain item and a recovered task ID, or null to close without retry.',
        },
      },
      422,
    );
  try {
    await reconcileGeoSubmission(c.env, parsed.data.itemId, parsed.data.taskId);
    return c.json({ data: { reconciled: true } });
  } catch (error) {
    const code = error instanceof Error ? error.message : 'RECONCILIATION_FAILED';
    return c.json(
      {
        error: {
          code: /^[A-Z_]+$/u.test(code) ? code : 'RECONCILIATION_FAILED',
          message:
            'The submission could not be reconciled. Check task identity and collector configuration.',
        },
      },
      409,
    );
  }
});
const HOUR_MS = 3_600_000;
const funnelDays = z.coerce
  .number()
  .int()
  .transform((days) => Math.min(365, Math.max(1, days)));

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const value =
    sorted.length % 2
      ? (sorted[middle] ?? 0)
      : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
  return Math.round((value / HOUR_MS) * 10) / 10;
}

const rate = (part: number, whole: number) =>
  whole ? Math.round((part / whole) * 1000) / 1000 : null;

/**
 * Signup -> first report -> subscribed for users who signed up in the last `days` days.
 * Aggregates only: no emails, names or ids leave this route. First report uses the rule in
 * first-report-email.ts (first completed analysis attempt of a project the user owns).
 * `subscribed` means the user has a non-test subscription row; the row keeps only the latest
 * status, so this is "subscribed at least once", not "paying now".
 */
operatorRoutes.get('/funnel', async (c) => {
  const raw = c.req.query('days');
  const parsed =
    raw === undefined ? { success: true as const, data: 30 } : funnelDays.safeParse(raw);
  if (!parsed.success)
    return c.json(
      { error: { code: 'VALIDATION_ERROR', message: 'days must be a whole number.' } },
      422,
    );
  const days = parsed.data;
  const now = Date.now();
  const since = now - days * 86_400_000;
  const excluded = getConfig(c.env).GEO_INTERNAL_TEST_USER_ID;
  const { results } = await c.env.DB.prepare(
    `SELECT u.created_at AS signedUpAt,
      (SELECT MIN(a.completed_at) FROM geo_processing_attempts a
        JOIN projects p ON p.id = a.project_id
        WHERE p.user_id = u.id AND a.kind = 'analysis' AND a.state = 'completed') AS firstReportAt,
      (SELECT MIN(s.created_at) FROM subscriptions s
        WHERE s.user_id = u.id AND s.test_mode = 0) AS subscribedAt
    FROM users u
    WHERE u.created_at >= ? AND (? = '' OR u.id <> ?)`,
  )
    .bind(since, excluded, excluded)
    .all<{ signedUpAt: number; firstReportAt: number | null; subscribedAt: number | null }>();
  const reported = results.filter((row) => row.firstReportAt !== null);
  const subscribed = results.filter((row) => row.subscribedAt !== null);
  return c.json({
    data: {
      days,
      since: new Date(since).toISOString(),
      signedUp: results.length,
      firstReport: reported.length,
      subscribed: subscribed.length,
      rates: {
        signupToFirstReport: rate(reported.length, results.length),
        signupToSubscribed: rate(subscribed.length, results.length),
      },
      medianHours: {
        signupToFirstReport: median(
          reported.map((row) => Math.max(0, (row.firstReportAt ?? 0) - row.signedUpAt)),
        ),
        signupToSubscribed: median(
          subscribed.map((row) => Math.max(0, (row.subscribedAt ?? 0) - row.signedUpAt)),
        ),
      },
    },
  });
});
operatorRoutes.post('/geo/cost', async (c) => {
  const parsed = z
    .object({
      operationKey: z.string().min(1).max(150),
      reportedCostUsd: z.number().nonnegative().max(1000),
    })
    .strict()
    .safeParse(await readJson(c.req.raw));
  if (!parsed.success)
    return c.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Provide a request ID and verified invoice cost in USD.',
        },
      },
      422,
    );
  try {
    await reconcileGeoProviderCost(c.env, parsed.data.operationKey, parsed.data.reportedCostUsd);
    return c.json({ data: { reconciled: true } });
  } catch {
    return c.json(
      {
        error: {
          code: 'PROVIDER_REQUEST_NOT_FOUND',
          message: 'This provider request is unavailable.',
        },
      },
      404,
    );
  }
});

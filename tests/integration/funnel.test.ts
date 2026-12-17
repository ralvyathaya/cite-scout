import { env } from 'cloudflare:workers';
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { operatorRoutes } from '../../src/server/routes/operator';
import { db, seed, withBindings } from './fixtures';
import { subscriptions } from '../../src/db/schema';

const secret = 'synthetic-operator-secret-at-least-32-characters';
const app = new Hono<{ Bindings: CloudflareBindings }>().route('/api/operator', operatorRoutes);
const day = 86_400_000;
const hour = 3_600_000;

interface Funnel {
  days: number;
  signedUp: number;
  firstReport: number;
  subscribed: number;
  rates: Record<string, number | null>;
  medianHours: Record<string, number | null>;
}

function get(query = '', bindings = withBindings({ OPERATOR_SECRET: secret }), auth = secret) {
  return app.request(
    `/api/operator/funnel${query}`,
    { headers: auth ? { Authorization: `Bearer ${auth}` } : {} },
    bindings,
  );
}
async function funnel(query = '?days=30', bindings?: CloudflareBindings) {
  const response = await get(query, bindings);
  expect(response.status).toBe(200);
  return (await response.json<{ data: Funnel }>()).data;
}
async function analysis(projectId: string, completedAt: number, state = 'completed') {
  await env.DB.prepare(
    `INSERT INTO geo_processing_attempts(id,project_id,request_id,kind,provider,input_hash,input_json,state,created_at,due_at,completed_at)
    VALUES (?,?,?,'analysis','synthetic',?,'{}',?,?,?,?)`,
  )
    .bind(
      crypto.randomUUID(),
      projectId,
      crypto.randomUUID(),
      crypto.randomUUID(),
      state,
      completedAt,
      completedAt,
      state === 'completed' ? completedAt : null,
    )
    .run();
}
async function subscribe(userId: string, testMode: boolean) {
  const at = new Date();
  await db.insert(subscriptions).values({
    id: crypto.randomUUID(),
    userId,
    dodoSubscriptionId: crypto.randomUUID(),
    dodoCustomerId: '1',
    dodoBrandId: 'bus_test',
    dodoProductId: 'pdt_test',
    status: 'active',
    testMode,
    createdAt: at,
    updatedAt: at,
  });
}

describe('operator funnel', () => {
  it('rejects a missing or wrong operator credential', async () => {
    expect((await get('', undefined, '')).status).toBe(401);
    expect((await get('', undefined, 'wrong-secret')).status).toBe(401);
  });

  it('counts signups, first reports and non-test subscriptions in the window', async () => {
    const before = await funnel();
    const now = Date.now();
    const full = await seed(0, false, new Date(now - 10 * hour));
    await analysis(full.projectId, now - 8 * hour);
    await analysis(full.projectId, now - hour);
    await subscribe(full.userId, false);
    const sandbox = await seed(0, false, new Date(now - hour));
    await analysis(sandbox.projectId, now, 'queued');
    await subscribe(sandbox.userId, true);
    const old = await seed(0, false, new Date(now - 40 * day));
    await analysis(old.projectId, now);

    const response = await get('?days=30');
    const body = await response.text();
    for (const user of [full, sandbox, old]) {
      expect(body).not.toContain(user.userId);
      expect(body).not.toContain(user.projectId);
    }
    expect(body).not.toContain('@example.test');
    const after = (JSON.parse(body) as { data: Funnel }).data;
    expect(after.signedUp - before.signedUp).toBe(2);
    expect(after.firstReport - before.firstReport).toBe(1);
    expect(after.subscribed - before.subscribed).toBe(1);
    expect(after.rates.signupToFirstReport).toBeGreaterThan(0);
    expect(after.medianHours.signupToFirstReport).toEqual(expect.any(Number));
  });

  it('excludes the internal test user when it is set', async () => {
    const user = await seed(0);
    await analysis(user.projectId, Date.now());
    const staging = {
      OPERATOR_SECRET: secret,
      DEPLOYMENT_ENV: 'staging',
      APP_URL: 'https://staging.cite-scout.com',
      GEO_INTERNAL_TEST_EXPIRES_AT: new Date(Date.now() + day).toISOString(),
    };
    const counted = await funnel(
      '?days=30',
      withBindings({ ...staging, GEO_INTERNAL_TEST_USER_ID: 'someone-else' }),
    );
    const excluded = await funnel(
      '?days=30',
      withBindings({ ...staging, GEO_INTERNAL_TEST_USER_ID: user.userId }),
    );
    expect(counted.signedUp - excluded.signedUp).toBe(1);
    expect(counted.firstReport - excluded.firstReport).toBe(1);
  });

  it('clamps days to 1-365 and rejects a non-number', async () => {
    expect((await funnel('?days=0')).days).toBe(1);
    expect((await funnel('?days=9999')).days).toBe(365);
    expect((await funnel('')).days).toBe(30);
    expect((await get('?days=abc')).status).toBe(422);
  });
});

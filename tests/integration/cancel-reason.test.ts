import { env } from 'cloudflare:workers';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { productEvents } from '../../src/db/schema';
import { billingRoutes } from '../../src/server/routes/billing';
import { cookie, db, seed } from './fixtures';

function send(session: string, body: unknown) {
  return billingRoutes.fetch(
    new Request('https://citescout.test/cancel-reason', {
      method: 'POST',
      headers: { Cookie: session, 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    env,
  );
}
function reasons(userId: string) {
  return db
    .select()
    .from(productEvents)
    .where(and(eq(productEvents.userId, userId), eq(productEvents.name, 'cancel_reason')))
    .all();
}

describe('cancel reason survey', () => {
  beforeEach(async () => {
    // The survey never calls Dodo or any other provider.
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('UNEXPECTED_NETWORK'));
    await env.DB.prepare("DELETE FROM rate_limits WHERE key LIKE 'cancel-reason:%'").run();
  });
  afterEach(() => vi.restoreAllMocks());

  it('rejects anonymous requests', async () => {
    expect((await send('', { reason: 'too_expensive' })).status).toBe(401);
  });

  it('stores one reason per user per UTC day, with the optional note', async () => {
    const { userId } = await seed(0, true);
    const session = await cookie(userId);
    const first = await send(session, { reason: 'missing_feature', note: '  Need Slack  ' });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ data: { saved: true } });
    expect((await send(session, { reason: 'other' })).status).toBe(200);
    const rows = await reasons(userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.dedupeKey).toBe(
      `cancel-reason:${userId}:${new Date().toISOString().slice(0, 10)}`,
    );
    expect(JSON.parse(rows[0]?.propertiesJson ?? '{}')).toEqual({
      reason: 'missing_feature',
      note: 'Need Slack',
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    {},
    { reason: 'discount_please' },
    { reason: 'other', note: 'x'.repeat(501) },
    { reason: 'other', userId: 'another-account' },
    '{broken',
  ])('rejects invalid payload %j', async (body) => {
    const { userId } = await seed(0, true);
    expect((await send(await cookie(userId), body)).status).toBe(422);
    expect(await reasons(userId)).toHaveLength(0);
  });

  it('rate-limits each account', async () => {
    const { userId } = await seed(0, true);
    const session = await cookie(userId);
    for (let i = 0; i < 10; i++)
      expect((await send(session, { reason: 'not_using' })).status).toBe(200);
    expect((await send(session, { reason: 'not_using' })).status).toBe(429);
  });
});

import { env } from 'cloudflare:workers';
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { mcpAudit, mcpTokens } from '../../src/db/schema';
import { deleteAccountData } from '../../src/server/account-deletion';
import {
  MAX_ACTIVE_TOKENS,
  TOUCH_INTERVAL_MS,
  createMcpToken,
  hashToken,
  listMcpTokens,
  revokeMcpToken,
  verifyMcpToken,
} from '../../src/server/mcp/tokens';
import { mcpTokenRoutes } from '../../src/server/routes/mcp-tokens';
import { cookie, db, seed, withBindings } from './fixtures';

async function make(userId: string, name = 'laptop', expiresInDays?: number, now?: Date) {
  const created = await createMcpToken(env.DB, userId, name, { expiresInDays, now });
  if (!created.ok) throw new Error(created.code);
  return created;
}

describe('MCP personal access tokens', () => {
  it('creates a prefixed token and stores only its SHA-256', async () => {
    const { userId, projectId } = await seed(0);
    const { token, summary } = await make(userId);
    expect(token).toMatch(/^cs_pat_[0-9a-f]{64}$/);
    const rows = await db.select().from(mcpTokens);
    const row = rows.find((r) => r.id === summary.id);
    expect(row?.tokenHash).toBe(await hashToken(token));
    expect(row?.tokenHash).not.toContain(token);
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row?.projectId).toBe(projectId);
    expect(row?.scopes).toBe('read');
    expect(summary.prefix).toBe(token.slice(0, 11));
  });

  it('verifies a token and rejects wrong, revoked and expired ones', async () => {
    const { userId, projectId } = await seed(0);
    const { token, summary } = await make(userId);
    expect(await verifyMcpToken(env.DB, token)).toEqual({
      userId,
      projectId,
      tokenId: summary.id,
      scopes: ['read'],
    });
    const wrongToken = `${token.slice(0, -1)}${token.endsWith('0') ? '1' : '0'}`;
    expect(await verifyMcpToken(env.DB, wrongToken)).toBeNull();
    expect(await verifyMcpToken(env.DB, 'not-a-token')).toBeNull();
    expect(await verifyMcpToken(env.DB, '')).toBeNull();
    expect(await revokeMcpToken(env.DB, userId, summary.id)).toBe(true);
    expect(await verifyMcpToken(env.DB, token)).toBeNull();
    expect(await revokeMcpToken(env.DB, userId, summary.id)).toBe(false);

    const short = await make(userId, 'short', 1);
    expect(await verifyMcpToken(env.DB, short.token)).not.toBeNull();
    expect(
      await verifyMcpToken(env.DB, short.token, new Date(Date.now() + 2 * 86_400_000)),
    ).toBeNull();
  });

  it('updates last_used_at only once per interval', async () => {
    const { userId } = await seed(0);
    const { token, summary } = await make(userId);
    const start = new Date();
    await verifyMcpToken(env.DB, token, start);
    const read = async () =>
      (await db.select().from(mcpTokens)).find((r) => r.id === summary.id)?.lastUsedAt?.getTime();
    expect(await read()).toBe(start.getTime());
    await verifyMcpToken(env.DB, token, new Date(start.getTime() + 1000));
    expect(await read()).toBe(start.getTime());
    const later = new Date(start.getTime() + TOUCH_INTERVAL_MS + 1);
    await verifyMcpToken(env.DB, token, later);
    expect(await read()).toBe(later.getTime());
  });

  it('allows at most 5 active tokens and frees a slot on revoke', async () => {
    const { userId } = await seed(0);
    const made = [];
    for (let i = 0; i < MAX_ACTIVE_TOKENS; i += 1) made.push(await make(userId, `t${String(i)}`));
    expect(await createMcpToken(env.DB, userId, 'sixth')).toEqual({
      ok: false,
      code: 'TOKEN_LIMIT',
    });
    await revokeMcpToken(env.DB, userId, made[0]?.summary.id ?? '');
    expect((await createMcpToken(env.DB, userId, 'sixth')).ok).toBe(true);
  });

  it('isolates users and never lists hashes', async () => {
    const a = await seed(0);
    const b = await seed(0);
    const tokenA = await make(a.userId, 'a');
    await make(b.userId, 'b');
    expect(await revokeMcpToken(env.DB, b.userId, tokenA.summary.id)).toBe(false);
    expect(await verifyMcpToken(env.DB, tokenA.token)).not.toBeNull();
    const listed = await listMcpTokens(env.DB, a.userId);
    expect(listed.map((t) => t.name)).toEqual(['a']);
    expect(JSON.stringify(listed)).not.toContain('tokenHash');
    expect(JSON.stringify(listed)).not.toContain(await hashToken(tokenA.token));
  });

  it('refuses a user with no project', async () => {
    expect(await createMcpToken(env.DB, crypto.randomUUID(), 'x')).toEqual({
      ok: false,
      code: 'NO_PROJECT',
    });
  });

  it('is removed with the account, with its audit rows', async () => {
    const { userId } = await seed(0);
    const { summary } = await make(userId);
    await db.insert(mcpAudit).values({
      id: crypto.randomUUID(),
      userId,
      tokenId: summary.id,
      tool: 'citescout_whoami',
      ok: true,
      durationMs: 3,
      createdAt: new Date(),
    });
    expect(await deleteAccountData(env, userId)).toBe(true);
    expect((await db.select().from(mcpTokens)).filter((r) => r.userId === userId)).toEqual([]);
    expect((await db.select().from(mcpAudit)).filter((r) => r.userId === userId)).toEqual([]);
  });
});

describe('MCP token routes', () => {
  const origin = 'https://citescout.test';
  const app = new Hono<{ Bindings: CloudflareBindings }>().route('/api/mcp-tokens', mcpTokenRoutes);
  const bindings = withBindings({
    APP_ENV: 'test',
    APP_URL: origin,
    MCP_ENABLED: 'true',
  });
  const call = (path: string, method: string, session?: string, body?: unknown) =>
    app.fetch(
      new Request(`${origin}/api/mcp-tokens${path}`, {
        method,
        headers: {
          Origin: origin,
          'Content-Type': 'application/json',
          ...(session ? { Cookie: session } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      bindings,
    );

  it('requires a session', async () => {
    expect((await call('', 'GET')).status).toBe(401);
    expect((await call('', 'POST', undefined, { name: 'x' })).status).toBe(401);
    expect((await call('/abc', 'DELETE')).status).toBe(401);
  });

  it('refuses an unpaid account and an expiry over 90 days', async () => {
    const free = await seed(0);
    const unpaid = await call('', 'POST', await cookie(free.userId), { name: 'x' });
    expect(unpaid.status).toBe(402);
    expect((await unpaid.json<{ error: { code: string } }>()).error.code).toBe('UPGRADE_REQUIRED');
    const paid = await seed(0, true);
    const session = await cookie(paid.userId);
    expect((await call('', 'POST', session, { name: 'x', expiresInDays: 91 })).status).toBe(422);
    expect((await call('', 'POST', session, { name: 'x', expiresInDays: 90 })).status).toBe(201);
  });

  it('creates, lists and revokes without leaking the secret again', async () => {
    const { userId } = await seed(0, true);
    const session = await cookie(userId);
    expect((await call('', 'POST', session, { name: '' })).status).toBe(422);
    const created = await call('', 'POST', session, { name: 'Cursor' });
    expect(created.status).toBe(201);
    const body = await created.json<{ data: { token: string; tokenInfo: { id: string } } }>();
    expect(body.data.token).toMatch(/^cs_pat_/);
    const listText = await (await call('', 'GET', session)).text();
    expect(listText).toContain('Cursor');
    expect(listText).not.toContain(body.data.token);
    expect((await call(`/${body.data.tokenInfo.id}`, 'DELETE', session)).status).toBe(200);
    expect((await call(`/${body.data.tokenInfo.id}`, 'DELETE', session)).status).toBe(404);
  });
});

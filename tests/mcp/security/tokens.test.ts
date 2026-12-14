/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
import { describe, expect, it, vi } from 'vitest';
import {
  MAX_ACTIVE_TOKENS,
  TOKEN_PREFIX,
  createMcpToken,
  hashToken,
  listMcpTokens,
  revokeMcpToken,
  verifyMcpToken,
} from '../../../src/server/mcp/tokens';
import {
  auditRows,
  call,
  env,
  jsonOf,
  owner,
  rpc,
  send,
  settle,
  cleanupAfterEach,
} from './harness';

cleanupAfterEach();

describe('mcp security: token handling', () => {
  it('stores only the SHA-256 hash, never the plaintext', async () => {
    const a = await owner();
    const row = await env.DB.prepare('SELECT * FROM mcp_tokens WHERE id=?').bind(a.tokenId).first();
    expect(row?.token_hash).toBe(await hashToken(a.token));
    expect(row?.token_hash).toMatch(/^[0-9a-f]{64}$/);
    for (const value of Object.values(row ?? {}))
      expect(String(value)).not.toContain(a.token.slice(TOKEN_PREFIX.length));
    // The display prefix is short: the secret part is never recoverable from it.
    expect(String(row?.prefix).length).toBeLessThanOrEqual(TOKEN_PREFIX.length + 4);
  });

  it('lists never include the token or its hash', async () => {
    const a = await owner();
    const listed = await listMcpTokens(env.DB, a.userId);
    const json = JSON.stringify(listed);
    expect(listed).toHaveLength(1);
    expect(json).not.toContain(a.token);
    expect(json).not.toContain(await hashToken(a.token));
    expect(json).not.toMatch(/token_?hash/i);
  });

  it('rejects a wrong prefix, wrong length, empty and over-long bearer values', async () => {
    const a = await owner();
    const secret = a.token.slice(TOKEN_PREFIX.length);
    for (const bad of [
      `cs_live_${secret}`,
      secret,
      `${a.token}x`,
      a.token.slice(0, -1),
      a.token.toUpperCase(),
      `${TOKEN_PREFIX}${'a'.repeat(5000)}`,
    ]) {
      const res = await send(rpc('ping', undefined, bad));
      expect(res.status, bad.slice(0, 20)).toBe(401);
    }
    expect(await verifyMcpToken(env.DB, '')).toBeNull();
    expect((await send(rpc('ping', undefined, a.token))).status).toBe(200);
  });

  it('rejects a revoked token at once, including a replay of the same request', async () => {
    const a = await owner();
    const request = () => rpc('tools/list', undefined, a.token);
    expect((await send(request())).status).toBe(200);
    expect(await revokeMcpToken(env.DB, a.userId, a.tokenId)).toBe(true);
    for (let i = 0; i < 3; i += 1) expect((await send(request())).status).toBe(401);
    expect(await revokeMcpToken(env.DB, a.userId, a.tokenId)).toBe(false);
    expect(await listMcpTokens(env.DB, a.userId)).toEqual([]);
  });

  it('rejects an expired token and honours the exact expiry instant', async () => {
    const a = await owner();
    const made = await createMcpToken(env.DB, a.userId, 'short', {
      expiresInDays: 1,
      now: new Date(Date.now() - 86_400_000 + 60_000),
    });
    if (!made.ok) throw new Error(made.code);
    expect((await send(rpc('ping', undefined, made.token))).status).toBe(200);
    const expiresAt = made.summary.expiresAt;
    if (!expiresAt) throw new Error('expiry');
    expect(
      await verifyMcpToken(env.DB, made.token, new Date(expiresAt.getTime() - 1)),
    ).not.toBeNull();
    expect(await verifyMcpToken(env.DB, made.token, expiresAt)).toBeNull();
  });

  it('ignores a token sent in the URL query or a non-Bearer scheme', async () => {
    const a = await owner();
    const viaQuery = new Request(`https://app.citescout.test/mcp?access_token=${a.token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
    expect((await send(viaQuery)).status).toBe(401);
    const basic = rpc('ping', undefined, undefined, {
      headers: { Authorization: `Basic ${a.token}` },
    });
    expect((await send(basic)).status).toBe(401);
  });

  it('never echoes the token in a response and never logs it', async () => {
    const a = await owner();
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => undefined),
    );
    const bad = `${a.token.slice(0, -4)}beef`;
    const responses = [
      await send(rpc('ping', undefined, bad)),
      await send(rpc('tools/list', undefined, a.token)),
      await send(rpc('x', undefined, a.token, { body: '{bad' })),
    ];
    await call(a.token, 'citescout_get_visibility', { bogus: true });
    await call(a.token, 'citescout_nope');
    await settle();
    for (const res of responses) {
      const body = await res.text();
      expect(body).not.toContain(a.token);
      expect(body).not.toContain(bad);
      expect(JSON.stringify([...res.headers])).not.toContain(a.token);
    }
    for (const spy of spies)
      expect(JSON.stringify(spy.mock.calls)).not.toContain(a.token.slice(TOKEN_PREFIX.length));
    expect(JSON.stringify(await auditRows(a.userId))).not.toContain(
      a.token.slice(TOKEN_PREFIX.length),
    );
  });

  it('caps active tokens per user and frees a slot on revoke', async () => {
    const a = await owner(); // already has 1
    for (let i = 1; i < MAX_ACTIVE_TOKENS; i += 1) {
      const t = await createMcpToken(env.DB, a.userId, `t${String(i)}`);
      expect(t.ok).toBe(true);
    }
    const over = await createMcpToken(env.DB, a.userId, 'over');
    expect(over).toEqual({ ok: false, code: 'TOKEN_LIMIT' });
    await revokeMcpToken(env.DB, a.userId, a.tokenId);
    expect((await createMcpToken(env.DB, a.userId, 'again')).ok).toBe(true);
  });

  it('a 401 body gives no hint about which part of the token was wrong', async () => {
    const a = await owner();
    await revokeMcpToken(env.DB, a.userId, a.tokenId);
    const revoked = await jsonOf(await send(rpc('ping', undefined, a.token)));
    const unknown = await jsonOf(
      await send(rpc('ping', undefined, `${TOKEN_PREFIX}${'0'.repeat(64)}`)),
    );
    expect(revoked).toEqual(unknown);
  });

  it('fails closed: a token without read scope, or with an unknown scope, runs no tool', async () => {
    const a = await owner();
    for (const scopes of ['admin', 'read admin', '']) {
      await env.DB.prepare('UPDATE mcp_tokens SET scopes=? WHERE id=?')
        .bind(scopes, a.tokenId)
        .run();
      const { text, body } = await call(a.token, 'citescout_whoami');
      expect(body.result.isError, scopes).toBe(true);
      expect(text, scopes).toContain('FORBIDDEN_SCOPE');
    }
    await env.DB.prepare("UPDATE mcp_tokens SET scopes='read' WHERE id=?").bind(a.tokenId).run();
    expect((await call(a.token, 'citescout_whoami')).body.result.isError).toBeUndefined();
  });

  it('a failing last_used_at write does not break token verification', async () => {
    const a = await owner();
    const failing = new Proxy(env.DB, {
      get(target, prop) {
        if (prop === 'prepare')
          return (sql: string) => {
            if (sql.startsWith('UPDATE mcp_tokens SET last_used_at')) throw new Error('D1 down');
            return target.prepare(sql);
          };
        const value = Reflect.get(target, prop) as unknown;
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    expect(await verifyMcpToken(failing, a.token)).not.toBeNull();
  });
});

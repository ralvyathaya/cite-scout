/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment */
import { describe, expect, it } from 'vitest';
import { geoBindings } from '../../integration/geo-fixtures';
import worker from '../../../src/server/index';
import { consumeRateLimit } from '../../../src/server/rate-limit';
import {
  call,
  auditRows,
  env,
  jsonOf,
  owner,
  rpc,
  send,
  settle,
  cleanupAfterEach,
} from './harness';

cleanupAfterEach();

describe('mcp security: flag, Origin, Host', () => {
  it('flag off or missing or not exactly "true" gives 404 for every method, with or without a token', async () => {
    const a = await owner();
    for (const value of [undefined, 'false', 'TRUE', '1', '', 'true ']) {
      const e = value === undefined ? geoBindings() : geoBindings({ MCP_ENABLED: value });
      for (const method of ['POST', 'GET', 'DELETE']) {
        for (const token of [a.token, undefined]) {
          const res = await send(rpc('ping', undefined, token, { method }), e);
          expect(res.status, `${String(value)} ${method}`).toBe(404);
        }
      }
    }
  });

  it('flag off through the real worker route returns 404 and leaks nothing', async () => {
    const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined };
    const res = await worker.fetch(
      new Request('https://example.com/mcp', { method: 'POST', body: '{}' }),
      geoBindings(),
      ctx as never,
    );
    expect(res.status).toBe(404);
    expect(res.headers.get('WWW-Authenticate')).toBeNull();
  });

  it('rejects any browser Origin that is not the server origin or allow-listed, before auth', async () => {
    const a = await owner();
    for (const origin of [
      'https://evil.example',
      'null',
      'http://app.citescout.test',
      'https://app.citescout.test.evil.example',
      'https://app.citescout.test:8443',
    ]) {
      const withToken = await send(
        rpc('ping', undefined, a.token, { headers: { Origin: origin } }),
      );
      expect(withToken.status, origin).toBe(403);
      const noToken = await send(
        rpc('ping', undefined, undefined, { headers: { Origin: origin } }),
      );
      expect(noToken.status, origin).toBe(403);
    }
    const ok = await send(
      rpc('ping', undefined, a.token, { headers: { Origin: 'https://app.citescout.test' } }),
    );
    expect(ok.status).toBe(200);
  });

  it('answers a CORS preflight without granting cross-origin access', async () => {
    const res = await send(
      new Request('https://app.citescout.test/mcp', {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' },
      }),
    );
    expect(res.status).toBe(405);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBeNull();
  });

  it('adds no CORS headers to any answer', async () => {
    const a = await owner();
    for (const res of [
      await send(rpc('ping', undefined, a.token)),
      await send(rpc('ping')),
      await send(rpc('ping', undefined, a.token, { headers: { Origin: 'https://evil.example' } })),
    ])
      expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('refuses a Host that is not the server host unless allow-listed', async () => {
    const a = await owner();
    // The request URL is the source of truth. A Host header that differs must not pass.
    const request = rpc('ping', undefined, a.token, { headers: { Host: 'evil.example' } });
    const kept = request.headers.get('Host') === 'evil.example';
    const res = await send(request);
    if (kept) expect(res.status).toBe(403);
    else expect(res.status).toBe(200); // The runtime dropped the forged header, so only the real host remains.
    const allowed = geoBindings({ MCP_ENABLED: 'true', MCP_ALLOWED_HOSTS: 'proxy.example' });
    const viaProxy = rpc('ping', undefined, a.token, { headers: { Host: 'proxy.example' } });
    if (viaProxy.headers.get('Host') === 'proxy.example')
      expect((await send(viaProxy, allowed)).status).toBe(200);
  });

  it('sets no-store and nosniff on answers, and refuses non-POST methods', async () => {
    const a = await owner();
    const ok = await send(rpc('ping', undefined, a.token));
    expect(ok.headers.get('Cache-Control')).toBe('no-store');
    expect(ok.headers.get('X-Content-Type-Options')).toBe('nosniff');
    for (const method of ['GET', 'PUT', 'DELETE']) {
      expect((await send(rpc('ping', undefined, a.token, { method }))).status).toBe(405);
    }
  });

  it('rejects an oversized body and a bad protocol version', async () => {
    const a = await owner();
    const big = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'ping',
      params: { x: 'a'.repeat(70_000) },
    });
    expect((await send(rpc('x', undefined, a.token, { body: big }))).status).toBe(413);
    const res = await send(
      rpc('ping', undefined, a.token, { headers: { 'MCP-Protocol-Version': 'nope' } }),
    );
    expect(res.status).toBe(400);
  });
});

describe('mcp security: rate limits', () => {
  it('limits one token to 60 calls per minute and does not affect another token', async () => {
    const a = await owner();
    const b = await owner();
    for (let i = 0; i < 60; i += 1) await consumeRateLimit(env.DB, `mcp:${a.tokenId}:call`, 60, 60);
    const blocked = await send(rpc('ping', undefined, a.token));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('Retry-After')).toBe('60');
    expect((await send(rpc('ping', undefined, b.token))).status).toBe(200);
    await settle();
    const rows = await auditRows(a.userId);
    expect(rows.map((r) => r.tool)).toContain('rate_limit');
  });

  it('a revoked or unknown token cannot use up another token bucket', async () => {
    const a = await owner();
    for (let i = 0; i < 80; i += 1) await send(rpc('ping', undefined, `cs_pat_${'0'.repeat(64)}`));
    expect((await send(rpc('ping', undefined, a.token))).status).toBe(200);
  });

  it('all tokens of one user share one 60 calls per minute MCP bucket; heavy tools get 10', async () => {
    const h = await owner();
    for (let i = 0; i < 10; i += 1)
      expect((await call(h.token, 'citescout_get_visibility')).body.result.isError).toBeUndefined();
    const heavy = await call(h.token, 'citescout_get_visibility');
    expect(heavy.body.result.isError).toBe(true);
    expect(heavy.text).toContain('RATE_LIMITED');
    expect((await call(h.token, 'citescout_whoami')).body.result.isError).toBeUndefined();
    const a = await owner();
    for (let i = 0; i < 60; i += 1) await consumeRateLimit(env.DB, `mcp:user:${a.userId}`, 60, 60);
    const { text, body } = await call(a.token, 'citescout_whoami');
    expect(body.result.isError).toBe(true);
    expect(text).toContain('RATE_LIMITED');
    // A second user is not affected.
    const b = await owner();
    expect((await call(b.token, 'citescout_whoami')).body.result.isError).toBeUndefined();
  });
});

describe('mcp security: entitlement', () => {
  it('blocks an unpaid user on every tool and says nothing about prices', async () => {
    const a = await owner({ paid: false });
    for (const name of [
      'citescout_whoami',
      'citescout_get_brand_status',
      'citescout_get_visibility',
      'citescout_list_competitors',
      'citescout_list_citations',
      'citescout_list_fixes',
      'citescout_get_progress',
    ]) {
      const { text, body } = await call(a.token, name);
      expect(body.result.isError, name).toBe(true);
      expect(text, name).toContain('UPGRADE_REQUIRED');
      expect(text, name).not.toMatch(/\$|USD|per month/i);
    }
    for (const [name, args] of [
      ['citescout_get_fix', { type: 'llms_txt' }],
      ['citescout_verify_fix', { type: 'llms_txt' }],
    ] as const) {
      const { text } = await call(a.token, name, args);
      expect(text, name).toContain('UPGRADE_REQUIRED');
    }
  });

  it('blocks a user whose subscription is cancelled after the token was made', async () => {
    const a = await owner();
    expect((await call(a.token, 'citescout_whoami')).body.result.isError).toBeUndefined();
    await env.DB.prepare("UPDATE subscriptions SET status='expired' WHERE user_id=?")
      .bind(a.userId)
      .run();
    const { text } = await call(a.token, 'citescout_whoami');
    expect(text).toContain('UPGRADE_REQUIRED');
    const body = await jsonOf(await send(rpc('tools/list', undefined, a.token)));
    expect(body.result.tools).toHaveLength(9); // Listing tools is allowed; running them is not.
  });
});

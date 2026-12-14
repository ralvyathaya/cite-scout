import { describe, expect, it } from 'vitest';
import worker from '../../src/server/index';
import { geoBindings } from './geo-fixtures';

const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined };
const call = (path: string, env: CloudflareBindings, init?: RequestInit) =>
  worker.fetch(new Request(`https://example.com${path}`, init), env, ctx as never);

describe('MCP mounting', () => {
  it('returns 404 on /mcp when MCP_ENABLED is off', async () => {
    const res = await call('/mcp', geoBindings(), { method: 'POST', body: '{}' });
    expect(res.status).toBe(404);
  });

  it('returns 401 with WWW-Authenticate on /mcp without a token when enabled', async () => {
    const res = await call('/mcp', geoBindings({ MCP_ENABLED: 'true' }), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(res.status).toBe(401);
    expect(res.headers.get('WWW-Authenticate')).toMatch(/^Bearer/);
  });

  it('requires a session on /api/mcp-tokens', async () => {
    const env = geoBindings({ MCP_ENABLED: 'true' });
    expect((await call('/api/mcp-tokens', env)).status).toBe(401);
    const post = await call('/api/mcp-tokens', env, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'x' }),
    });
    expect(post.status).toBe(401);
  });

  it('returns 404 on every /api/mcp-tokens method when MCP_ENABLED is off', async () => {
    const env = geoBindings();
    const headers = { 'content-type': 'application/json' };
    expect((await call('/api/mcp-tokens', env)).status).toBe(404);
    expect(
      (await call('/api/mcp-tokens', env, { method: 'POST', headers, body: '{"name":"x"}' })).status,
    ).toBe(404);
    expect((await call('/api/mcp-tokens/abc', env, { method: 'DELETE' })).status).toBe(404);
  });

  it('tells the client whether MCP is available', async () => {
    const off = await (await call('/api/public-config', geoBindings())).json();
    const on = await (
      await call('/api/public-config', geoBindings({ MCP_ENABLED: 'true' }))
    ).json();
    expect((off as { data: { mcpAvailable: boolean } }).data.mcpAvailable).toBe(false);
    expect((on as { data: { mcpAvailable: boolean } }).data.mcpAvailable).toBe(true);
  });
});

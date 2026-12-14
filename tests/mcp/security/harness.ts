/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-explicit-any */
import { afterEach, vi } from 'vitest';
import { deleteAccountData } from '../../../src/server/account-deletion';
import { handleMcpRequest } from '../../../src/server/mcp/handler';
import { createMcpToken } from '../../../src/server/mcp/tokens';
import { geoBindings, seedGeoSubscriber } from '../../integration/geo-fixtures';

export const URL_BASE = 'https://app.citescout.test/mcp';
export const hour = 3_600_000;
export const env = geoBindings({ MCP_ENABLED: 'true' });

const owners: string[] = [];
const pending: Promise<unknown>[] = [];
export const ctx = { waitUntil: (p: Promise<unknown>) => void pending.push(p) };
export const settle = () => Promise.all(pending.splice(0));

/** Call once per test file. Removes every owner created by `owner()` after each test. */
export function cleanupAfterEach() {
  afterEach(async () => {
    vi.restoreAllMocks();
    await settle();
    for (const id of owners) {
      await env.DB.prepare('DELETE FROM subscriptions WHERE user_id=?').bind(id).run();
      await deleteAccountData(env, id);
    }
    owners.length = 0;
  });
}

export async function owner(options: { paid?: boolean; brand?: string; domain?: string } = {}) {
  const o = await seedGeoSubscriber(3, options.paid ?? true, new Date(Date.now() - 6 * hour));
  owners.push(o.userId);
  if (options.brand || options.domain)
    await env.DB.prepare(
      'UPDATE projects SET brand_name=COALESCE(?,brand_name), canonical_domain=COALESCE(?,canonical_domain) WHERE id=?',
    )
      .bind(options.brand ?? null, options.domain ?? null, o.projectId)
      .run();
  const created = await createMcpToken(env.DB, o.userId, 'test');
  if (!created.ok) throw new Error(created.code);
  return { ...o, token: created.token, tokenId: created.summary.id };
}

export function rpc(
  method: string,
  params?: unknown,
  token?: string,
  init: { headers?: Record<string, string>; method?: string; body?: string } = {},
) {
  return new Request(URL_BASE, {
    method: init.method ?? 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
    body:
      init.method === 'GET'
        ? undefined
        : (init.body ?? JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })),
  });
}

export const jsonOf = async (res: Response): Promise<any> => (await res.json()) as any;
export const send = (request: Request, e: CloudflareBindings = env) =>
  handleMcpRequest(request, e, ctx);

export async function call(token: string, name: string, args: unknown = {}, e = env) {
  const res = await send(rpc('tools/call', { name, arguments: args }, token), e);
  const body = await jsonOf(res);
  return {
    res,
    body,
    data: body.result?.structuredContent,
    text: body.result?.content?.[0]?.text as string,
  };
}

export const auditRows = (userId: string) =>
  env.DB.prepare('SELECT * FROM mcp_audit WHERE user_id=?')
    .bind(userId)
    .all()
    .then((r) => r.results);

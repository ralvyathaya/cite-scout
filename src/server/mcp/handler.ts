import { drizzle } from 'drizzle-orm/d1';
import { z } from 'zod';
import { mcpAudit } from '../../db/schema';
import { consumeRateLimit } from '../rate-limit';
import { mcpEntitlement } from './entitlement';
import { MCP_INSTRUCTIONS } from './instructions';
import { MCP_TOOLS } from './tools';
import { THIRD_PARTY_NOTE, type McpTool } from './tools/types';
import { verifyMcpToken, type VerifiedToken } from './tokens';

/*
 * MCP Streamable HTTP server, stateless, JSON responses only (no sessions, no SSE).
 * Hand-rolled on purpose: the surface is five JSON-RPC methods, the official SDK server pulls in
 * a code-generating JSON-schema validator and Node/Express modules that do not fit Workers, and
 * auth, rate limits and audit need to sit in front of every call anyway.
 */

type McpEnv = CloudflareBindings & {
  MCP_ENABLED?: string;
  /** Optional comma-separated extra allowed Origin values (browser clients). */
  MCP_ALLOWED_ORIGINS?: string;
  /** Optional comma-separated extra allowed Host values (custom domains behind a proxy). */
  MCP_ALLOWED_HOSTS?: string;
};

type Ctx = Pick<ExecutionContext, 'waitUntil'>;

export const SUPPORTED_PROTOCOLS = [
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
] as const;
export const MAX_REQUEST_BYTES = 64 * 1024;
/** Cap on one tool result: the structured JSON plus the short text summary together stay under it. */
export const MAX_STRUCTURED_BYTES = 24_000;
export const TOKEN_CALLS_PER_MINUTE = 60;
// MCP has its own per-user bucket, apart from the dashboard's geo:<user>:read, so a looping token cannot lock the owner out of the dashboard.
export const USER_CALLS_PER_MINUTE = 60;
// Tools that read up to 2,000 observation rows each. Own per-user bucket (simpler than a result cache).
export const HEAVY_TOOLS: ReadonlySet<string> = new Set([
  'citescout_get_visibility',
  'citescout_list_competitors',
  'citescout_list_citations',
  'citescout_get_progress',
]);
export const HEAVY_CALLS_PER_MINUTE = 10;
export const READ_AUDIT_SAMPLE = 10;
const SERVER_INFO = { name: 'citescout', title: 'CiteScout', version: '1.0.0' };

const SECURITY_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
} as const;

const rpcRequest = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string(),
  params: z.record(z.string(), z.unknown()).optional(),
});

const callParams = z.object({
  name: z.string(),
  arguments: z.record(z.string(), z.unknown()).optional(),
});

type RpcId = string | number | null;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...SECURITY_HEADERS, ...headers },
  });

const rpcError = (id: RpcId, code: number, message: string, status = 200) =>
  json({ jsonrpc: '2.0', id, error: { code, message } }, status);

const list = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

function unauthorized(error?: 'invalid_token') {
  const challenge = error
    ? 'Bearer realm="citescout-mcp", error="invalid_token", error_description="Token missing, invalid, revoked or expired"'
    : 'Bearer realm="citescout-mcp"';
  return json(
    {
      jsonrpc: '2.0',
      id: null,
      error: {
        code: -32001,
        message:
          'Unauthorized. Send a CiteScout access token as "Authorization: Bearer <token>". Create one in CiteScout settings.',
      },
    },
    401,
    { 'WWW-Authenticate': challenge },
  );
}

function originAllowed(request: Request, env: McpEnv, url: URL): boolean {
  const origin = request.headers.get('Origin');
  if (origin === null) return true; // Non-browser clients (coding agents) send no Origin.
  return origin === url.origin || list(env.MCP_ALLOWED_ORIGINS).includes(origin);
}

function hostAllowed(request: Request, env: McpEnv, url: URL): boolean {
  const host = request.headers.get('Host');
  if (host === null) return true;
  return host === url.host || list(env.MCP_ALLOWED_HOSTS).includes(host);
}

/**
 * Fits a tool result into the cap. Order: drop the `diff` echo, then halve the longest array
 * anywhere in the object until it fits. Strings are never cut (a half llms.txt would be worse
 * than none), so returns null when it still does not fit and the caller answers RESPONSE_TOO_LARGE.
 */
export function capStructured(
  data: Record<string, unknown>,
  maxBytes = MAX_STRUCTURED_BYTES,
): Record<string, unknown> | null {
  const size = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
  if (size(data) <= maxBytes) return data;
  const out = structuredClone(data);
  out.responseTruncated = true;
  delete out.diff;
  const arrays = (value: unknown, found: unknown[][] = [], depth = 0): unknown[][] => {
    if (depth > 6 || !value || typeof value !== 'object') return found;
    if (Array.isArray(value)) found.push(value);
    for (const child of Object.values(value)) arrays(child, found, depth + 1);
    return found;
  };
  while (size(out) > maxBytes) {
    let longest: unknown[] | undefined;
    for (const items of arrays(out)) if (items.length > (longest?.length ?? 0)) longest = items;
    if (!longest) return null;
    longest.length = Math.floor(longest.length / 2);
  }
  return out;
}
const schemaCache = new Map<string, unknown>();
function toolDescriptor(tool: McpTool) {
  let cached = schemaCache.get(tool.name);
  if (!cached) {
    cached = {
      name: tool.name,
      title: tool.title,
      description: tool.description,
      inputSchema: z.toJSONSchema(tool.inputSchema, { io: 'input', target: 'draft-7' }),
      outputSchema: z.toJSONSchema(tool.outputSchema, { io: 'output', target: 'draft-7' }),
      annotations: { ...tool.annotations, title: tool.title },
    };
    schemaCache.set(tool.name, cached);
  }
  return cached;
}

function toolError(id: RpcId, code: string, message: string) {
  return json({
    jsonrpc: '2.0',
    id,
    result: {
      isError: true,
      content: [{ type: 'text', text: `${code}: ${message}` }],
    },
  });
}

function audit(
  env: McpEnv,
  ctx: Ctx,
  token: VerifiedToken,
  tool: string,
  ok: boolean,
  errorCode: string | null,
  startedAt: number,
  kind: 'read' | 'write',
): void {
  // Sample cheap reads. Errors and non-read tools are always written. No arguments or results are stored.
  if (ok && kind === 'read' && Math.floor(Math.random() * READ_AUDIT_SAMPLE) !== 0) return;
  const write = drizzle(env.DB)
    .insert(mcpAudit)
    .values({
      id: crypto.randomUUID(),
      userId: token.userId,
      tokenId: token.tokenId,
      tool: tool.slice(0, 64),
      ok,
      errorCode,
      durationMs: Math.max(0, Date.now() - startedAt),
      createdAt: new Date(),
    })
    .then(
      () => undefined,
      () => undefined, // Audit failure must never break a call.
    );
  ctx.waitUntil(write);
}

/** One `rate_limit` audit row per token per minute, so a flood cannot write a row per request. */
function auditRateLimitOncePerMinute(env: McpEnv, ctx: Ctx, token: VerifiedToken): void {
  const now = Date.now();
  const minuteStart = Math.floor(now / 60_000) * 60_000;
  ctx.waitUntil(
    env.DB.prepare(
      `INSERT INTO mcp_audit (id,user_id,token_id,tool,ok,error_code,duration_ms,created_at)
       SELECT ?,?,?,'rate_limit',0,'RATE_LIMITED',0,?
       WHERE NOT EXISTS (SELECT 1 FROM mcp_audit WHERE user_id=? AND token_id=? AND tool='rate_limit' AND created_at>=?)`,
    )
      .bind(
        crypto.randomUUID(),
        token.userId,
        token.tokenId,
        now,
        token.userId,
        token.tokenId,
        minuteStart,
      )
      .run()
      .then(
        () => undefined,
        () => undefined, // Audit failure must never break a call.
      ),
  );
}

async function callTool(
  env: McpEnv,
  ctx: Ctx,
  token: VerifiedToken,
  id: RpcId,
  params: Record<string, unknown> | undefined,
): Promise<Response> {
  const startedAt = Date.now();
  const parsed = callParams.safeParse(params ?? {});
  const tool = parsed.success
    ? MCP_TOOLS.find((item) => item.name === parsed.data.name)
    : undefined;
  if (!parsed.success || !tool) return rpcError(id, -32602, 'Unknown tool.');
  const fail = (code: string, message: string) => {
    audit(env, ctx, token, tool.name, false, code, startedAt, tool.kind);
    return toolError(id, code, message);
  };
  // Fail closed: every tool is read-only, so the token needs 'read' and nothing this server does not know.
  if (!token.scopes.includes('read') || token.scopes.some((scope) => scope !== 'read'))
    return fail('FORBIDDEN_SCOPE', 'This token does not have the read scope.');

  // userId and projectId come from the token only. A tool argument with any other key is rejected by the strict schema.
  const args = tool.inputSchema.safeParse(parsed.data.arguments ?? {});
  if (!args.success)
    return fail(
      'INVALID_ARGUMENTS',
      `Invalid arguments: ${args.error.issues
        .slice(0, 3)
        .map((issue) => `${issue.path.join('.') || 'arguments'} ${issue.message}`)
        .join('; ')}`,
    );

  const entitlement = await mcpEntitlement(env, token.userId);
  if (!entitlement.allowed)
    return fail(
      'UPGRADE_REQUIRED',
      'CiteScout MCP access needs an active paid plan. Ask the user to upgrade or fix their subscription in CiteScout, then try again.',
    );
  if (!(await consumeRateLimit(env.DB, `mcp:user:${token.userId}`, USER_CALLS_PER_MINUTE, 60)))
    return fail('RATE_LIMITED', 'Too many requests for this account. Try again in a minute.');
  if (
    HEAVY_TOOLS.has(tool.name) &&
    !(await consumeRateLimit(env.DB, `mcp:heavy:${token.userId}`, HEAVY_CALLS_PER_MINUTE, 60))
  )
    return fail(
      'RATE_LIMITED',
      `This tool is limited to ${String(HEAVY_CALLS_PER_MINUTE)} calls per minute. Try again in a minute.`,
    );

  try {
    const result = await tool.run(
      { env, userId: token.userId, projectId: token.projectId },
      args.data as never,
    );
    // The text copy is a short summary only; the full result is in structuredContent. Its bytes count against the cap.
    const intro = [result.summary, THIRD_PARTY_NOTE, 'Full result: structuredContent.'].join('\n');
    const budget = MAX_STRUCTURED_BYTES - new TextEncoder().encode(intro).length - 100;
    const data = capStructured(result.data, budget);
    if (!data)
      return fail(
        'RESPONSE_TOO_LARGE',
        'The result is too large to return. Ask for less data (for example a smaller existing_content).',
      );
    const text = data.responseTruncated
      ? `${intro}\nThe result was shortened to fit the size limit.`
      : intro;
    audit(env, ctx, token, tool.name, true, null, startedAt, tool.kind);
    return json({
      jsonrpc: '2.0',
      id,
      result: { content: [{ type: 'text', text }], structuredContent: data },
    });
  } catch {
    return fail('INTERNAL', 'The tool failed. Try again later.');
  }
}

export async function handleMcpRequest(
  request: Request,
  env: CloudflareBindings,
  ctx: Ctx,
): Promise<Response> {
  const mcpEnv = env as McpEnv;
  if (mcpEnv.MCP_ENABLED !== 'true') return new Response('Not found', { status: 404 });

  if (request.method !== 'POST')
    return new Response(null, { status: 405, headers: { Allow: 'POST', ...SECURITY_HEADERS } });

  const url = new URL(request.url);
  if (!hostAllowed(request, mcpEnv, url) || !originAllowed(request, mcpEnv, url))
    return rpcError(null, -32000, 'Forbidden origin or host.', 403);

  const bearer = /^Bearer\s+(\S+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!bearer) return unauthorized();
  const token = await verifyMcpToken(env.DB, bearer);
  if (!token) return unauthorized('invalid_token');

  if (!(await consumeRateLimit(env.DB, `mcp:${token.tokenId}:call`, TOKEN_CALLS_PER_MINUTE, 60))) {
    auditRateLimitOncePerMinute(mcpEnv, ctx, token);
    return json(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32002, message: 'Rate limit: 60 calls per minute per token.' },
      },
      429,
      { 'Retry-After': '60' },
    );
  }

  const version = request.headers.get('MCP-Protocol-Version');
  if (version && !(SUPPORTED_PROTOCOLS as readonly string[]).includes(version))
    return rpcError(null, -32600, `Unsupported MCP-Protocol-Version ${version.slice(0, 20)}.`, 400);

  const declared = Number(request.headers.get('Content-Length') ?? 0);
  if (declared > MAX_REQUEST_BYTES) return rpcError(null, -32600, 'Request too large.', 413);
  const body = await request.text();
  if (body.length > MAX_REQUEST_BYTES) return rpcError(null, -32600, 'Request too large.', 413);
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return rpcError(null, -32700, 'Parse error.', 400);
  }
  const message = rpcRequest.safeParse(payload);
  if (!message.success) {
    // A JSON-RPC response (no method) or a batch is not accepted by this server.
    const isResponse =
      typeof payload === 'object' &&
      payload !== null &&
      !Array.isArray(payload) &&
      !('method' in payload) &&
      ('result' in payload || 'error' in payload);
    if (isResponse) return new Response(null, { status: 202, headers: SECURITY_HEADERS });
    return rpcError(null, -32600, 'Invalid request. Send one JSON-RPC 2.0 message per POST.', 400);
  }

  const { id, method, params } = message.data;
  if (id === undefined) return new Response(null, { status: 202, headers: SECURITY_HEADERS }); // notifications, e.g. notifications/initialized
  switch (method) {
    case 'initialize': {
      const asked = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '';
      const protocolVersion = (SUPPORTED_PROTOCOLS as readonly string[]).includes(asked)
        ? asked
        : SUPPORTED_PROTOCOLS[0];
      return json({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions: MCP_INSTRUCTIONS,
        },
      });
    }
    case 'ping':
      return json({ jsonrpc: '2.0', id, result: {} });
    case 'tools/list':
      return json({ jsonrpc: '2.0', id, result: { tools: MCP_TOOLS.map(toolDescriptor) } });
    case 'tools/call':
      return callTool(mcpEnv, ctx, token, id, params);
    default:
      return rpcError(id, -32601, 'Method not found.');
  }
}

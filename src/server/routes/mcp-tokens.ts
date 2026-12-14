import { Hono } from 'hono';
import { z } from 'zod';
import { createAuth } from '../auth';
import { BodyTooLargeError, readJson, requireSession } from '../http';
import { mcpEntitlement } from '../mcp/entitlement';
import { createMcpToken, listMcpTokens, revokeMcpToken } from '../mcp/tokens';

const createSchema = z.object({
  name: z.string().trim().min(1).max(60),
  expiresInDays: z.number().int().min(1).max(90).optional(),
});

const unauthenticated = {
  error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' },
} as const;

/** Cookie-session endpoints to manage MCP personal access tokens. Mount at /api/mcp-tokens. */
export const mcpTokenRoutes = new Hono<{ Bindings: CloudflareBindings }>();

// The token API is part of the MCP feature: it does not exist while the flag is off.
mcpTokenRoutes.use('*', async (c, next) => {
  if ((c.env as { MCP_ENABLED?: string }).MCP_ENABLED !== 'true') return c.notFound();
  await next();
});

mcpTokenRoutes.get('/', async (c) => {
  const session = await requireSession(c, createAuth(c.env));
  if (!session) return c.json(unauthenticated, 401);
  c.header('Cache-Control', 'no-store');
  return c.json({ data: { tokens: await listMcpTokens(c.env.DB, session.user.id) } });
});

mcpTokenRoutes.post('/', async (c) => {
  const session = await requireSession(c, createAuth(c.env));
  if (!session) return c.json(unauthenticated, 401);
  let body: unknown;
  try {
    body = await readJson(c.req.raw);
  } catch (error) {
    if (error instanceof BodyTooLargeError)
      return c.json({ error: { code: 'BODY_TOO_LARGE', message: 'Request is too large.' } }, 413);
    throw error;
  }
  const input = createSchema.safeParse(body);
  if (!input.success)
    return c.json(
      { error: { code: 'INVALID_INPUT', message: 'Give the token a name of 1 to 60 characters.' } },
      422,
    );
  if (!(await mcpEntitlement(c.env, session.user.id)).allowed)
    return c.json(
      {
        error: {
          code: 'UPGRADE_REQUIRED',
          message: 'Connecting an AI tool needs an active paid plan. Upgrade, then try again.',
        },
      },
      402,
    );
  const created = await createMcpToken(c.env.DB, session.user.id, input.data.name, {
    expiresInDays: input.data.expiresInDays,
  });
  if (!created.ok) {
    const limit = created.code === 'TOKEN_LIMIT';
    return c.json(
      {
        error: {
          code: created.code,
          message: limit
            ? 'You can have up to 5 active tokens. Revoke one first.'
            : 'Finish setting up your brand before connecting an AI tool.',
        },
      },
      limit ? 409 : 422,
    );
  }
  c.header('Cache-Control', 'no-store');
  return c.json({ data: { token: created.token, tokenInfo: created.summary } }, 201);
});

mcpTokenRoutes.delete('/:id', async (c) => {
  const session = await requireSession(c, createAuth(c.env));
  if (!session) return c.json(unauthenticated, 401);
  const revoked = await revokeMcpToken(c.env.DB, session.user.id, c.req.param('id'));
  if (!revoked) return c.json({ error: { code: 'NOT_FOUND', message: 'Token not found.' } }, 404);
  return c.json({ data: { revoked: true } });
});

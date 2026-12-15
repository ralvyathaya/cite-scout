import { desc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { mcpTokens, projects } from '../../db/schema';

export const TOKEN_PREFIX = 'cs_pat_';
export const MAX_ACTIVE_TOKENS = 5;
export const DEFAULT_EXPIRY_DAYS = 90;
// shortcut: last_used_at is refreshed at most once per interval to avoid a D1 write on every call; lower it if the UI needs finer detail.
export const TOUCH_INTERVAL_MS = 10 * 60 * 1000;

export interface VerifiedToken {
  userId: string;
  projectId: string;
  tokenId: string;
  scopes: string[];
}

export interface TokenSummary {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
}

export type CreateTokenResult =
  | { ok: true; token: string; summary: TokenSummary }
  | { ok: false; code: 'TOKEN_LIMIT' | 'NO_PROJECT' };

const encoder = new TextEncoder();

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function hashToken(token: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(token))));
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function toSummary(row: typeof mcpTokens.$inferSelect): TokenSummary {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    scopes: row.scopes.split(' ').filter(Boolean),
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    expiresAt: row.expiresAt,
  };
}

/** Creates a token. The plaintext is returned once and never stored; only its SHA-256 is. */
export async function createMcpToken(
  database: D1Database,
  userId: string,
  name: string,
  options: { expiresInDays?: number; now?: Date } = {},
): Promise<CreateTokenResult> {
  const db = drizzle(database);
  const project = await db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.userId, userId))
    .orderBy(projects.createdAt)
    .get();
  if (!project) return { ok: false, code: 'NO_PROJECT' };

  const random = crypto.getRandomValues(new Uint8Array(32));
  const token = `${TOKEN_PREFIX}${hex(random)}`;
  const now = options.now ?? new Date();
  const expiresAt = new Date(
    now.getTime() + (options.expiresInDays ?? DEFAULT_EXPIRY_DAYS) * 86_400_000,
  );
  const id = crypto.randomUUID();
  const prefix = token.slice(0, TOKEN_PREFIX.length + 4);
  // The count check and insert are one statement, so concurrent requests cannot exceed the limit.
  const result = await database
    .prepare(
      `INSERT INTO mcp_tokens (id,user_id,project_id,name,token_hash,prefix,scopes,created_at,expires_at)
       SELECT ?,?,?,?,?,?,'read',?,?
       WHERE (SELECT COUNT(*) FROM mcp_tokens WHERE user_id = ? AND revoked_at IS NULL
              AND (expires_at IS NULL OR expires_at > ?)) < ?`,
    )
    .bind(
      id,
      userId,
      project.id,
      name,
      await hashToken(token),
      prefix,
      now.getTime(),
      expiresAt.getTime(),
      userId,
      now.getTime(),
      MAX_ACTIVE_TOKENS,
    )
    .run();
  if (result.meta.changes === 0) return { ok: false, code: 'TOKEN_LIMIT' };
  const row = await db.select().from(mcpTokens).where(eq(mcpTokens.id, id)).get();
  if (!row) return { ok: false, code: 'TOKEN_LIMIT' };
  return { ok: true, token, summary: toSummary(row) };
}

/** Returns the token owner and scope, or null for unknown, revoked or expired tokens. */
export async function verifyMcpToken(
  database: D1Database,
  bearer: string,
  now = new Date(),
): Promise<VerifiedToken | null> {
  if (!bearer.startsWith(TOKEN_PREFIX) || bearer.length > 200) return null;
  const hash = await hashToken(bearer);
  const db = drizzle(database);
  const row = await db.select().from(mcpTokens).where(eq(mcpTokens.tokenHash, hash)).get();
  if (!row || !safeEqual(row.tokenHash, hash)) return null;
  if (row.revokedAt) return null;
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) return null;
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() >= TOUCH_INTERVAL_MS) {
    try {
      await database
        .prepare(
          'UPDATE mcp_tokens SET last_used_at = ? WHERE id = ? AND (last_used_at IS NULL OR last_used_at <= ?)',
        )
        .bind(now.getTime(), row.id, now.getTime() - TOUCH_INTERVAL_MS)
        .run();
    } catch {
      // A failed bookkeeping write must not turn a valid call into an error.
    }
  }
  return {
    userId: row.userId,
    projectId: row.projectId,
    tokenId: row.id,
    scopes: row.scopes.split(' ').filter(Boolean),
  };
}

/** Revokes one of the user's tokens. Returns false when it is missing, not theirs or already revoked. */
export async function revokeMcpToken(
  database: D1Database,
  userId: string,
  tokenId: string,
  now = new Date(),
): Promise<boolean> {
  const result = await database
    .prepare(
      'UPDATE mcp_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL',
    )
    .bind(now.getTime(), tokenId, userId)
    .run();
  return result.meta.changes > 0;
}

/** Lists the user's active tokens. Never returns hashes or plaintext. */
export async function listMcpTokens(
  database: D1Database,
  userId: string,
  now = new Date(),
): Promise<TokenSummary[]> {
  const rows = await drizzle(database)
    .select()
    .from(mcpTokens)
    .where(eq(mcpTokens.userId, userId))
    .orderBy(desc(mcpTokens.createdAt))
    .all();
  return rows
    .filter((row) => !row.revokedAt && (!row.expiresAt || row.expiresAt.getTime() > now.getTime()))
    .map(toSummary);
}

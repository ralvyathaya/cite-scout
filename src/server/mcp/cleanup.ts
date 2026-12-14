export const AUDIT_RETENTION_DAYS = 60;
export const DEAD_TOKEN_RETENTION_DAYS = 30;
const BATCH = 5000;
const DAY_MS = 86_400_000;

/**
 * Deletes MCP audit rows older than 60 days, and revoked or expired tokens older than 30 days.
 * Called from the scheduled handler. Each table loses at most BATCH rows per run (D1 statement cost); the next run continues.
 */
export async function purgeMcpOldRows(
  database: D1Database,
  now = new Date(),
): Promise<{ audit: number; tokens: number }> {
  const t = now.getTime();
  const audit = await database
    .prepare(
      'DELETE FROM mcp_audit WHERE id IN (SELECT id FROM mcp_audit WHERE created_at < ? LIMIT ?)',
    )
    .bind(t - AUDIT_RETENTION_DAYS * DAY_MS, BATCH)
    .run();
  const cutoff = t - DEAD_TOKEN_RETENTION_DAYS * DAY_MS;
  const tokens = await database
    .prepare(
      `DELETE FROM mcp_tokens WHERE id IN (
         SELECT id FROM mcp_tokens WHERE (revoked_at IS NOT NULL AND revoked_at < ?)
           OR (expires_at IS NOT NULL AND expires_at < ?) LIMIT ?)`,
    )
    .bind(cutoff, cutoff, BATCH)
    .run();
  return { audit: audit.meta.changes, tokens: tokens.meta.changes };
}

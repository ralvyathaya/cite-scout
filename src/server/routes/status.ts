import { Hono } from 'hono';

// shortcut: the cron heartbeat reuses one rate_limits row (no code deletes from that table);
// move it to its own table if more system rows appear.
export const CRON_HEARTBEAT_KEY = 'system:cron-heartbeat';
// The body is the same for every visitor (no cookies, no user data), so one fixed key is safe.
// Never vary it on request headers.
export const STATUS_CACHE_KEY = 'https://cite-scout.com/__status-cache';
export const STATUS_CACHE_NAME = 'citescout-status-v1';
const CACHE_SECONDS = 60;
// The cron runs every 5 minutes; three missed ticks count as delayed.
const HEARTBEAT_STALE_MS = 15 * 60_000;

export interface PublicStatus {
  api: 'ok';
  database: 'ok' | 'down';
  scheduledJobs: 'ok' | 'delayed';
  monitoring: 'ok' | 'delayed' | 'paused';
  checkedAt: string;
}

/** One upsert at the end of each cron tick. Callers swallow errors so it never stops the cron. */
export async function recordCronHeartbeat(db: D1Database, now = Date.now()): Promise<void> {
  await db
    .prepare(
      'INSERT INTO rate_limits(key,window_started_at,count,expires_at) VALUES(?,?,1,?) ON CONFLICT(key) DO UPDATE SET window_started_at=excluded.window_started_at, expires_at=excluded.expires_at',
    )
    .bind(CRON_HEARTBEAT_KEY, now, now + 86_400_000)
    .run();
}

async function readStatus(env: CloudflareBindings, now: number): Promise<PublicStatus> {
  let database: PublicStatus['database'] = 'ok';
  let heartbeat: number | null = null;
  try {
    const row = await env.DB.prepare('SELECT window_started_at AS at FROM rate_limits WHERE key=?')
      .bind(CRON_HEARTBEAT_KEY)
      .first<{ at: number }>();
    heartbeat = typeof row?.at === 'number' ? row.at : null;
  } catch {
    // Fixed words only: the error, its message and any binding name stay on the server.
    database = 'down';
  }
  // Without a readable, recent heartbeat the scheduler cannot be shown as running.
  const scheduledJobs =
    heartbeat !== null && now - heartbeat <= HEARTBEAT_STALE_MS ? 'ok' : 'delayed';
  return {
    api: 'ok',
    database,
    scheduledJobs,
    // Production keeps monitoring checks off for now; the cron alone does not mean checks run.
    monitoring: env.GEO_SCANS_ENABLED === 'true' ? scheduledJobs : 'paused',
    checkedAt: new Date(now).toISOString(),
  };
}

export const statusRoutes = new Hono<{ Bindings: CloudflareBindings }>();

statusRoutes.get('/', async (c) => {
  // A named cache, like the brand-mark cache in v2/routes.ts: the lint and app typings know
  // caches.open but not the Workers-only caches.default. Same Cache API, same fixed key.
  const cache = await caches.open(STATUS_CACHE_NAME).catch(() => null);
  const hit = await cache?.match(STATUS_CACHE_KEY).catch(() => undefined);
  const headers = {
    'Content-Type': 'application/json; charset=UTF-8',
    'Cache-Control': `public, max-age=${String(CACHE_SECONDS)}`,
  };
  // c.body keeps the request id and security headers the other routes carry.
  if (hit) return c.body(await hit.text(), 200, headers);
  const body = JSON.stringify({ data: await readStatus(c.env, Date.now()) });
  await cache?.put(STATUS_CACHE_KEY, new Response(body, { headers })).catch(() => undefined);
  return c.body(body, 200, headers);
});

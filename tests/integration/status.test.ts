import { createExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import worker from '../../src/server/index';
import {
  CRON_HEARTBEAT_KEY,
  recordCronHeartbeat,
  STATUS_CACHE_KEY,
  STATUS_CACHE_NAME,
} from '../../src/server/routes/status';
import { withBindings } from './fixtures';

async function status(bindings: CloudflareBindings = env, path = '/api/status') {
  const response = await worker.fetch(
    new Request(`https://cite-scout.com${path}`),
    bindings,
    createExecutionContext(),
  );
  const text = await response.text();
  return { response, text, body: JSON.parse(text) as { data: Record<string, string> } };
}

async function clearCache() {
  await (await caches.open(STATUS_CACHE_NAME)).delete(STATUS_CACHE_KEY);
}

async function setHeartbeat(at: number | null) {
  await env.DB.prepare('DELETE FROM rate_limits WHERE key=?').bind(CRON_HEARTBEAT_KEY).run();
  if (at !== null) await recordCronHeartbeat(env.DB, at);
}

const leaks = [
  'GEO_SCANS',
  'ENABLED',
  'rate_limits',
  'window_started_at',
  'D1',
  'DB',
  'SQLITE',
  'error',
  'message',
  'count',
];

describe('public status endpoint', () => {
  beforeEach(clearCache);

  it('reports a fresh heartbeat as ok and monitoring as paused while scans are off', async () => {
    await setHeartbeat(Date.now() - 60_000);
    const { response, text, body } = await status();
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=60');
    expect(Object.keys(body.data).sort()).toEqual([
      'api',
      'checkedAt',
      'database',
      'monitoring',
      'scheduledJobs',
    ]);
    expect(body.data).toMatchObject({
      api: 'ok',
      database: 'ok',
      scheduledJobs: 'ok',
      monitoring: 'paused',
    });
    expect(new Date(body.data.checkedAt ?? '').toISOString()).toBe(body.data.checkedAt);
    for (const word of leaks) expect(text).not.toContain(word);
  });

  it('says delayed for a stale or missing heartbeat', async () => {
    await setHeartbeat(Date.now() - 16 * 60_000);
    expect((await status()).body.data.scheduledJobs).toBe('delayed');
    await clearCache();
    await setHeartbeat(null);
    expect((await status()).body.data.scheduledJobs).toBe('delayed');
  });

  it('follows the heartbeat for monitoring only when scans are on', async () => {
    const scansOn = withBindings({ GEO_SCANS_ENABLED: 'true' });
    await setHeartbeat(Date.now());
    expect((await status(scansOn)).body.data.monitoring).toBe('ok');
    await clearCache();
    await setHeartbeat(Date.now() - 20 * 60_000);
    expect((await status(scansOn)).body.data.monitoring).toBe('delayed');
    // Config only accepts 'true' or 'false'; 'false' and an unset flag both mean paused.
    await setHeartbeat(Date.now());
    const unset = { ...env } as Partial<CloudflareBindings>;
    delete unset.GEO_SCANS_ENABLED;
    for (const bindings of [withBindings({ GEO_SCANS_ENABLED: 'false' }), unset]) {
      await clearCache();
      const { body } = await status(bindings as CloudflareBindings);
      expect(body.data.monitoring).toBe('paused');
    }
  });

  it('answers 200 with database down and no detail when D1 throws', async () => {
    const broken = {
      prepare() {
        throw new Error('D1_ERROR: no such table: rate_limits (binding DB, count 3)');
      },
    } as unknown as D1Database;
    const { response, text, body } = await status({ ...env, DB: broken });
    expect(response.status).toBe(200);
    expect(body.data).toMatchObject({
      api: 'ok',
      database: 'down',
      scheduledJobs: 'delayed',
      monitoring: 'paused',
    });
    for (const word of leaks) expect(text).not.toContain(word);
  });

  it('serves one cached body for 60 seconds, whatever the query string', async () => {
    await setHeartbeat(Date.now());
    const first = await status();
    await setHeartbeat(null);
    const second = await status(env, '/api/status?nocache=1');
    expect(second.text).toBe(first.text);
    expect(second.response.headers.get('Cache-Control')).toBe('public, max-age=60');
    expect(second.response.headers.get('X-Request-ID')).not.toBeNull();
  });

  it('keeps a trailing slash and unknown sub-paths clean', async () => {
    for (const path of ['/api/status/', '/api/status/x']) {
      const response = await worker.fetch(
        new Request(`https://cite-scout.com${path}`),
        env,
        createExecutionContext(),
      );
      const text = await response.text();
      expect([200, 404], path).toContain(response.status);
      for (const word of ['GEO_SCANS', 'rate_limits', 'DB', 'D1']) expect(text).not.toContain(word);
    }
  });

  it('writes the heartbeat at the end of a cron tick', async () => {
    await setHeartbeat(null);
    const before = Date.now();
    const controller: ScheduledController = {
      scheduledTime: before,
      cron: '*/5 * * * *',
      noRetry: () => undefined,
    };
    await worker.scheduled(controller, env);
    const row = await env.DB.prepare('SELECT window_started_at AS at FROM rate_limits WHERE key=?')
      .bind(CRON_HEARTBEAT_KEY)
      .first<{ at: number }>();
    expect(row?.at).toBeGreaterThanOrEqual(before);
  });
});

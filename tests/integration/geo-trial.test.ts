import { afterEach, describe, expect, it, vi } from 'vitest';
import { geoBindings, seedGeoSubscriber } from './geo-fixtures';
import {
  readGeoTrial,
  startGeoTrial,
  stopGeoTrial,
  scheduleGeoTrialFollowUps,
} from '../../src/server/v2/geo-trial';
import { readGeoRun, startGeoRun } from '../../src/server/v2/geo-store';
import { processGeoCollectors } from '../../src/server/v2/collectors';
import { queueGeoAnalysis } from '../../src/server/v2/analysis';
import { geoTrialRequestSchema } from '../../src/shared/geo-trial';
import { startScan } from '../../src/server/v2/scans';

const at = new Date('2026-10-23T00:30:00Z');
const input = geoTrialRequestSchema.parse({});
const bindings = (overrides: Record<string, string> = {}) => ({
  ...geoBindings({
    GEO_TRIAL_ENABLED: 'true',
    GEO_TRIAL_STARTS_PER_DAY: '10',
    GEO_TRIAL_DAILY_BUDGET_USD: '1',
    GEO_TRIAL_KEY: 'fixture-geo-trial-only-no-live-credentials',
    GEO_SCANS_ENABLED: 'true',
    GEO_ANALYSIS_ENABLED: 'true',
    GEO_CLASSIFIER_MODEL: 'clef-flash',
    GEO_PROCESSING_PROJECT_DAILY_CAP: '6',
    GEO_PROCESSING_GLOBAL_DAILY_CAP: '24',
    GEO_GLOBAL_DAILY_CALL_CAP: '24',
    GEO_PROJECT_DAILY_CALL_CAP: '6',
    GEO_PROJECT_MONTHLY_CALL_CAP: '6',
    EXTERNAL_INTEGRATIONS_ENABLED: 'true',
    V2_SCANS_ENABLED: 'true',
    DATAFORSEO_LOGIN: 'fixture',
    DATAFORSEO_PASSWORD: 'fixture',
    GEO_PRODUCTION_COST_POLICY: JSON.stringify({
      version: 'fixture',
      globalMonthlyUsd: 100,
      projectMonthlyUsd: 2,
      globalMonthlyRequests: 500,
      projectMonthlyRequests: 12,
      requestCeilingsUsd: { dataforseo_standard: 0.0024, workers_ai: 0.001 },
    }),
    ...overrides,
  }),
  AI: { run: vi.fn() } as unknown as Ai,
});

async function owner(env: CloudflareBindings, domain = crypto.randomUUID() + '.test') {
  const account = await seedGeoSubscriber(3, false, at);
  await env.DB.prepare('UPDATE projects SET canonical_domain=? WHERE id=?')
    .bind(domain, account.projectId)
    .run();
  return account;
}
afterEach(async () => {
  vi.restoreAllMocks();
  const db = bindings().DB;
  const reservations = await db
    .prepare(
      'SELECT i.reservation_id FROM geo_run_items i JOIN geo_trials t ON i.run_id IN (t.baseline_run_id,t.follow_up_run_id) AND i.project_id=t.project_id',
    )
    .all<{ reservation_id: string }>();
  await db.batch([
    db.prepare('DELETE FROM geo_provider_requests WHERE trial_id IS NOT NULL'),
    db.prepare('DELETE FROM projects WHERE id IN (SELECT project_id FROM geo_trials)'),
    db
      .prepare(
        'DELETE FROM provider_call_reservations WHERE id IN (SELECT value FROM json_each(?))',
      )
      .bind(JSON.stringify(reservations.results.map(({ reservation_id }) => reservation_id))),
    db.prepare('DELETE FROM geo_trials'),
  ]);
});

function enrollPilot(env: CloudflareBindings, userId: string) {
  return env.DB.prepare(
    `INSERT OR IGNORE INTO pilot_enrollments
      (user_id,qualified_at,manual_check_at,role,authority_confirmed,example_verified)
      VALUES (?,?,?,'founder',1,1)`,
  )
    .bind(userId, at.getTime(), at.getTime())
    .run();
}

describe('one free trial per account', () => {
  it('reserves a pilot even before project setup and after the pilot ends', async () => {
    const env = bindings();
    const { userId, projectId } = await owner(env);
    await env.DB.prepare('DELETE FROM projects WHERE id=?').bind(projectId).run();
    await enrollPilot(env, userId);
    expect(await readGeoTrial(env, userId, at)).toMatchObject({ reason: 'ineligible' });
    await env.DB.prepare("UPDATE pilot_enrollments SET trial_state='expired' WHERE user_id=?")
      .bind(userId)
      .run();
    await expect(startGeoTrial(env, userId, input, at)).rejects.toThrow('GEO_TRIAL_UNAVAILABLE');
  });

  it('keeps the trial with the account after stopping it or removing the project', async () => {
    const env = bindings();
    const { userId, projectId } = await owner(env);
    await startGeoTrial(env, userId, input, at);
    expect((await enrollPilot(env, userId)).meta.changes).toBe(0);
    await stopGeoTrial(env, userId, at);
    await env.DB.prepare('DELETE FROM projects WHERE id=?').bind(projectId).run();
    expect((await enrollPilot(env, userId)).meta.changes).toBe(0);
    expect(await readGeoTrial(env, userId, at)).toMatchObject({ reason: 'ineligible' });
    await env.DB.prepare('DELETE FROM users WHERE id=?').bind(userId).run();
    expect(await env.DB.prepare('SELECT user_id,project_id FROM geo_trials').first()).toEqual({
      user_id: null,
      project_id: null,
    });
  });

  it('admits exactly one path during competing requests, without duplicate work', async () => {
    const env = bindings();
    const { userId, projectId } = await owner(env);
    const [geo] = await Promise.allSettled([
      startGeoTrial(env, userId, input, at),
      enrollPilot(env, userId),
      enrollPilot(env, userId),
    ]);
    const pilot = await env.DB.prepare('SELECT 1 FROM pilot_enrollments WHERE user_id=?')
      .bind(userId)
      .first();
    expect(geo.status).toBe(pilot ? 'rejected' : 'fulfilled');
    const counts = await env.DB.prepare(
      `SELECT (SELECT count(*) FROM geo_trials WHERE project_id=?) AS trials,
       (SELECT count(*) FROM scan_runs WHERE project_id=?) AS runs,
       (SELECT count(*) FROM provider_call_reservations WHERE user_id=?) AS checks`,
    )
      .bind(projectId, projectId, userId)
      .first();
    expect(counts).toEqual(
      pilot ? { trials: 0, runs: 0, checks: 0 } : { trials: 1, runs: 1, checks: 3 },
    );
  });

  it('refuses a pilot baseline after an expired GEO trial even when GEO is off', async () => {
    const env = bindings();
    const { userId, projectId } = await owner(env);
    await startGeoTrial(env, userId, input, at);
    await env.DB.prepare('UPDATE projects SET v2_enabled_at=? WHERE id=?')
      .bind(at.getTime(), projectId)
      .run();
    const later = new Date(at.getTime() + 8 * 86400000);
    expect((await readGeoTrial(env, userId, later)).state).toBe('expired');
    await expect(
      startScan(bindings({ GEO_TRIAL_ENABLED: 'false' }), userId, 'baseline', later),
    ).rejects.toThrow('TRIAL_ALREADY_USED');
    expect(
      await env.DB.prepare("SELECT id FROM scan_runs WHERE project_id=? AND trigger_type='trial'")
        .bind(projectId)
        .first(),
    ).toBeNull();
  });
});

describe('GEO trial admission and spending', () => {
  it('returns quietly when disabled and requires a verified account and unused brand', async () => {
    const env = bindings();
    const visitor = await owner(env, 'shared-trial.test');
    const other = await owner(env, 'shared-trial.test');
    expect(
      await readGeoTrial(
        { ...env, GEO_TRIAL_ENABLED: 'false' } as CloudflareBindings,
        visitor.userId,
        at,
      ),
    ).toMatchObject({ state: 'unavailable' });
    await env.DB.prepare('UPDATE users SET email_verified=0 WHERE id=?').bind(visitor.userId).run();
    await expect(startGeoTrial(env, visitor.userId, input, at)).rejects.toThrow(
      'GEO_TRIAL_UNAVAILABLE',
    );
    await env.DB.prepare('UPDATE users SET email_verified=1 WHERE id=?').bind(visitor.userId).run();
    const result = await Promise.allSettled([
      startGeoTrial(env, visitor.userId, input, at),
      startGeoTrial(env, other.userId, input, at),
    ]);
    expect(result.filter((request) => request.status === 'fulfilled')).toHaveLength(1);
    expect(await env.DB.prepare('SELECT count(*) FROM geo_trials').first('count(*)')).toBe(1);
  });

  it('starts one run across concurrent retries, respects cap, and settles a stopped baseline without dispatch', async () => {
    const env = bindings({ GEO_TRIAL_STARTS_PER_DAY: '1' });
    const first = await owner(env),
      other = await owner(env);
    const started = await Promise.all(
      Array.from({ length: 3 }, () => startGeoTrial(env, first.userId, input, at)),
    );
    expect(new Set(started.map((trial) => trial.baselineRunId)).size).toBe(1);
    const [trial] = started;
    if (!trial?.baselineRunId) throw new Error('expected baseline');
    expect(trial).toMatchObject({ state: 'active', checksUsed: 3, checksLimit: 6 });
    expect(await readGeoTrial(env, other.userId, at)).toMatchObject({
      state: 'unavailable',
      reason: 'capacity',
    });
    await expect(
      startGeoRun(env, first.userId, { requestId: crypto.randomUUID() }, at),
    ).rejects.toThrow('PAID_ACCESS_REQUIRED');
    const fetcher = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('Unexpected provider request'));
    await stopGeoTrial(env, first.userId, at);
    await processGeoCollectors(env, 10, at);
    expect(fetcher).not.toHaveBeenCalled();
    expect(
      (await readGeoRun(env, first.userId, trial.baselineRunId)).items.every(
        (item) => item.status === 'cancelled',
      ),
    ).toBe(true);
    expect(await startGeoTrial(env, first.userId, input, at)).toMatchObject({
      state: 'stopped',
      baselineRunId: trial.baselineRunId,
    });
  });

  it('allows only the armed staging owner and pauses when daily trial spending is exhausted', async () => {
    const fixture = bindings();
    const account = await owner(fixture),
      other = await owner(fixture);
    const env = bindings({
      DEPLOYMENT_ENV: 'staging',
      APP_URL: 'https://staging.cite-scout.com',
      GEO_INTERNAL_TEST_USER_ID: account.userId,
      GEO_INTERNAL_TEST_EXPIRES_AT: new Date(at.getTime() + 7 * 86_400_000).toISOString(),
      GEO_INTERNAL_TEST_SPEND_CAP_USD: '0.4',
      GEO_INTERNAL_TEST_LIMITS: JSON.stringify({
        observations: 6,
        openai: 0,
        perplexity: 0,
        serpapi: 0,
        classifier: 6,
      }),
      GEO_TRIAL_DAILY_BUDGET_USD: '0.005',
    });
    expect(await readGeoTrial(env, other.userId, at)).toMatchObject({ state: 'unavailable' });
    const trial = await startGeoTrial(env, account.userId, input, at);
    const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        Response.json({
          status_code: 20000,
          tasks: [{ id: crypto.randomUUID(), status_code: 20100, cost: 0.0024, result: null }],
        }),
      ),
    );
    await processGeoCollectors(env, 10, at);
    expect(fetcher).toHaveBeenCalledTimes(2);
    if (!trial.baselineRunId) throw new Error('expected baseline');
    const pending = (await readGeoRun(env, account.userId, trial.baselineRunId)).items.find(
      (item) => item.status === 'pending',
    );
    expect(pending?.terminalReason).toBe('GEO_PROVIDER_BUDGET_BLOCKED');
  });

  it('captures priority baseline and one matching standard follow-up after 72 hours', async () => {
    const env = bindings();
    const account = await owner(env);
    const trial = await startGeoTrial(env, account.userId, input, at);
    if (!trial.baselineRunId) throw new Error('expected baseline');
    const posts: { keyword: string; priority?: number }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) => {
      const address = url instanceof Request ? url.url : url.toString();
      if (!address.startsWith('https://api.dataforseo.com/'))
        throw new Error('Unexpected network request');
      if (init?.method === 'POST') {
        if (typeof init.body !== 'string') throw new Error('expected JSON body');
        const [request] = JSON.parse(init.body) as { keyword: string; priority?: number }[];
        if (!request) throw new Error('expected request');
        posts.push(request);
        return Promise.resolve(
          Response.json({
            status_code: 20000,
            tasks: [
              {
                id: 'task-' + String(posts.length),
                status_code: 20100,
                cost: request.priority ? 0.0024 : 0.0012,
                result: null,
              },
            ],
          }),
        );
      }
      const id = address.split('/').at(-1);
      return Promise.resolve(
        Response.json({
          status_code: 20000,
          tasks: [
            {
              id,
              status_code: 20000,
              cost: 0,
              result: [
                {
                  markdown: 'Example recommendation with sources.',
                  model: 'fixture',
                  sources: [{ url: 'https://source.test/reference' }],
                },
              ],
            },
          ],
        }),
      );
    });
    await processGeoCollectors(env, 10, at);
    expect(posts.map(({ priority }) => priority)).toEqual([2, 2, 2]);
    await processGeoCollectors(env, 10, new Date(at.getTime() + 310_000));
    const baseline = await readGeoRun(env, account.userId, trial.baselineRunId);
    expect(baseline.items.every((item) => item.status === 'succeeded')).toBe(true);
    const observationId = await env.DB.prepare(
      'SELECT id FROM geo_observations WHERE run_id=? LIMIT 1',
    )
      .bind(baseline.id)
      .first<string>('id');
    if (!observationId) throw new Error('expected observation');
    await expect(
      queueGeoAnalysis(
        env,
        account.userId,
        observationId,
        crypto.randomUUID(),
        new Date(at.getTime() + 320_000),
      ),
    ).resolves.toMatchObject({ state: 'queued' });
    const waiting = await readGeoTrial(env, account.userId, new Date(at.getTime() + 320_000));
    if (!waiting.followUpAt) throw new Error('expected follow-up');
    const due = Date.parse(waiting.followUpAt);
    if (!baseline.completedAt) throw new Error('expected completed baseline');
    expect(due - Date.parse(baseline.completedAt)).toBe(72 * 3600_000);
    await scheduleGeoTrialFollowUps(env, new Date(due - 1));
    expect((await readGeoTrial(env, account.userId, new Date(due - 1))).followUpRunId).toBeNull();
    await Promise.all(
      Array.from({ length: 3 }, () => scheduleGeoTrialFollowUps(env, new Date(due))),
    );
    const followUp = await readGeoTrial(env, account.userId, new Date(due));
    expect(followUp).toMatchObject({ checksUsed: 6, followUpState: 'scheduled' });
    if (!followUp.followUpRunId) throw new Error('expected follow-up run');
    const scheduled = await readGeoRun(env, account.userId, followUp.followUpRunId);
    expect(
      scheduled.items
        .map(({ context }) => context)
        .sort((a, b) => a.promptId.localeCompare(b.promptId)),
    ).toEqual(
      baseline.items
        .map(({ context }) => context)
        .sort((a, b) => a.promptId.localeCompare(b.promptId)),
    );
    await processGeoCollectors(env, 10, new Date(due + 1000));
    expect(posts.slice(3).map(({ priority }) => priority)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(
      await env.DB.prepare(
        'SELECT count(*) FROM geo_provider_requests WHERE trial_id IS NOT NULL',
      ).first('count(*)'),
    ).toBe(6);
    expect(
      await readGeoTrial(env, account.userId, new Date(at.getTime() + 7 * 86_400_000)),
    ).toMatchObject({ state: 'expired', checksUsed: 6 });
  });
});

import { assert, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { cookie, seed, withBindings } from './fixtures';
import { v2Routes } from '../../src/server/v2/routes';
import { reserveGeoProviderRequest } from '../../src/server/v2/geo-provider-budget';
import { paidAccess, projectPayload } from '../../src/server/v2/read-model';
import {
  claimGeoItem,
  geoAllowance,
  geoSchedule,
  readGeoSettings,
  saveGeoSettings,
  startGeoRun,
} from '../../src/server/v2/geo-store';
import { seedGeoEvidence } from './geo-fixtures';
import { processGeoAnalysis, queueGeoAnalysis } from '../../src/server/v2/analysis';

const at = new Date('2026-10-23T12:00:00Z');
const bindings = () =>
  withBindings({
    DEPLOYMENT_ENV: 'production',
    GEO_PRODUCTION_COST_POLICY: JSON.stringify({
      version: 'synthetic-plan-tests',
      globalMonthlyUsd: 100,
      projectMonthlyUsd: 10,
      globalMonthlyRequests: 1000,
      projectMonthlyRequests: 100,
      requestCeilingsUsd: {
        perplexity_api: 0.1,
        openai_responses: 0.1,
        serpapi: 0.01,
        workers_ai: 0.01,
        typesafe: 0.01,
      },
    }),
    DODO_PAYMENTS_TEST_MODE: 'false',
    DODO_PAYMENTS_BRAND_ID: '1',
    DODO_PAYMENTS_PRODUCTS: JSON.stringify({
      live: {
        starter: { month: 'pdt_11', year: 'pdt_12' },
        growth: { month: 'pdt_21', year: 'pdt_22' },
        pro: { month: 'pdt_31', year: 'pdt_32' },
      },
    }),
    GEO_SCANS_ENABLED: 'true',
    V2_SCANS_ENABLED: 'true',
    EXTERNAL_INTEGRATIONS_ENABLED: 'true',
    GEO_PROJECT_DAILY_CALL_CAP: '200',
    GEO_PROJECT_MONTHLY_CALL_CAP: '6000',
    GEO_GLOBAL_DAILY_CALL_CAP: '1000',
    GLOBAL_DAILY_PROVIDER_CALL_CAP: '1000',
  });
/** Claude flag, a synthetic key and an Anthropic ceiling. No request leaves the test. */
const claudeReady = (base: CloudflareBindings, ceiling = true) => ({
  ...base,
  GEO_CLAUDE_ENABLED: 'true',
  ANTHROPIC_API_KEY: 'synthetic-test-key-not-a-credential',
  GEO_PRODUCTION_COST_POLICY: JSON.stringify({
    version: 'synthetic-plan-tests',
    globalMonthlyUsd: 100,
    projectMonthlyUsd: 10,
    globalMonthlyRequests: 1000,
    projectMonthlyRequests: 100,
    requestCeilingsUsd: {
      perplexity_api: 0.1,
      openai_responses: 0.1,
      serpapi: 0.01,
      workers_ai: 0.01,
      typesafe: 0.01,
      ...(ceiling ? { anthropic_messages: 0.1 } : {}),
    },
  }),
});
async function subscriber(count: number, variant = '11', test = false) {
  const owner = await seed(count, true, at),
    env = bindings();
  await env.DB.prepare(
    "UPDATE subscriptions SET dodo_brand_id='1',dodo_product_id=?,test_mode=? WHERE user_id=?",
  )
    .bind('pdt_' + variant, Number(test), owner.userId)
    .run();
  return { owner, env };
}
const settings = {
  engines: ['perplexity', 'openai_web_search', 'google_aio'] as (
    'perplexity' | 'openai_web_search' | 'google_aio'
  )[],
  dailyEnabled: true,
  languageCode: 'en',
  locationCode: 2840,
  device: 'desktop' as const,
};
describe('public plan monitoring limits', () => {
  it('does not let prompt replacement bypass a downgrade and retains the old prompt', async () => {
    const { env, owner } = await subscriber(6, '21');
    await env.DB.prepare("UPDATE subscriptions SET dodo_product_id='pdt_11' WHERE user_id=?")
      .bind(owner.userId)
      .run();
    const app = new Hono<{ Bindings: CloudflareBindings }>().route('/api/v2', v2Routes);
    const id = owner.promptIds[0];
    assert(id);
    const headers = { Cookie: await cookie(owner.userId), 'Content-Type': 'application/json' };
    const replace = () =>
      app.request(
        `/api/v2/questions/${id}/replacement`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ text: 'Which service suits a replacement buyer question?' }),
        },
        env,
      );
    expect((await replace()).status).toBe(409);
    await env.DB.prepare('UPDATE prompts SET enabled=0 WHERE id=?').bind(id).run();
    const response = await replace();
    expect(response.status).toBe(201);
    const { data } = await response.json<{ data: { id: string } }>();
    expect(
      await env.DB.prepare('SELECT enabled FROM prompts WHERE id=?').bind(data.id).first('enabled'),
    ).toBe(0);
    expect(
      await env.DB.prepare(
        'SELECT count(*) AS n FROM prompts WHERE project_id=? AND enabled=1 AND archived_at IS NULL',
      )
        .bind(owner.projectId)
        .first('n'),
    ).toBe(5);
    expect(
      await env.DB.prepare('SELECT archived_at FROM prompts WHERE id=?')
        .bind(id)
        .first('archived_at'),
    ).not.toBeNull();
  });
  it('schedules untouched pairs after a manual subset without consuming used pairs twice', async () => {
    const { env, owner } = await subscriber(2);
    await saveGeoSettings(env, owner.userId, settings, at);
    const manual = await startGeoRun(
      env,
      owner.userId,
      {
        requestId: crypto.randomUUID(),
        promptIds: [owner.promptIds[0] ?? 'missing'],
        engines: ['perplexity'],
      },
      at,
    );
    await env.DB.batch([
      env.DB.prepare("UPDATE geo_run_items SET status='succeeded' WHERE run_id=?").bind(manual.id),
      env.DB.prepare(
        "UPDATE provider_call_reservations SET status='succeeded' WHERE scan_run_id=?",
      ).bind(manual.id),
    ]);
    const next = new Date(at.getTime() + 3600000);
    const daily = await startGeoRun(
      env,
      owner.userId,
      { requestId: crypto.randomUUID() },
      next,
      'scheduled',
    );
    expect(daily.items).toHaveLength(5);
    expect(
      daily.items.some((i) => i.promptId === owner.promptIds[0] && i.engine === 'perplexity'),
    ).toBe(false);
    expect(
      (await startGeoRun(env, owner.userId, { requestId: crypto.randomUUID() }, next, 'scheduled'))
        .id,
    ).toBe(daily.id);
  });
  it.each([
    ['11', 5, 15],
    ['12', 5, 15],
    ['21', 15, 45],
    ['22', 15, 45],
    ['31', 30, 90],
    ['32', 30, 90],
  ])('maps variant %s to the same UTC allowance', async (variant, promptLimit, dailyChecks) => {
    const { env, owner } = await subscriber(promptLimit, variant);
    expect(await paidAccess(env, owner.userId)).toBe(true);
    expect(await projectPayload(env, owner.userId)).toMatchObject({
      promptLimit,
      plan: { dailyChecks, promptLimit },
    });
    expect((await geoAllowance(env, owner.userId, at)).limits.projectDaily).toBe(dailyChecks);
    await saveGeoSettings(env, owner.userId, settings, at);
    const run = await startGeoRun(env, owner.userId, { requestId: crypto.randomUUID() }, at);
    expect(run.items).toHaveLength(dailyChecks);
  });
  it('rejects test subscriptions in live mode and unknown variants', async () => {
    for (const [variant, test] of [
      ['11', true],
      ['999', false],
    ] as const) {
      const { env, owner } = await subscriber(1, variant, test);
      expect(await paidAccess(env, owner.userId)).toBe(false);
      expect((await geoAllowance(env, owner.userId, at)).reason).toBe('PAID_ACCESS_REQUIRED');
    }
  });
  it('preserves downgrade history and blocks new work until active prompts fit the plan', async () => {
    const { env, owner } = await subscriber(6);
    await saveGeoSettings(env, owner.userId, { ...settings, dailyEnabled: false }, at);
    await expect(
      startGeoRun(
        env,
        owner.userId,
        { requestId: crypto.randomUUID(), promptIds: owner.promptIds.slice(0, 1) },
        at,
      ),
    ).rejects.toThrow('QUESTION_LIMIT');
    await env.DB.prepare('UPDATE prompts SET enabled=0 WHERE id=?').bind(owner.promptIds[5]).run();
    expect((await geoAllowance(env, owner.userId, at)).enabled).toBe(true);
    expect((await projectPayload(env, owner.userId)).project?.questions).toHaveLength(6);
  });
  it('shares each prompt/engine UTC-day slot between manual and scheduled requests', async () => {
    const { env, owner } = await subscriber(1);
    await saveGeoSettings(env, owner.userId, settings, at);
    const run = await startGeoRun(
      env,
      owner.userId,
      { requestId: crypto.randomUUID() },
      at,
      'scheduled',
    );
    await env.DB.batch([
      env.DB.prepare("UPDATE geo_run_items SET status='succeeded' WHERE run_id=?").bind(run.id),
      env.DB.prepare(
        "UPDATE provider_call_reservations SET status='succeeded' WHERE scan_run_id=?",
      ).bind(run.id),
    ]);
    await expect(
      startGeoRun(
        env,
        owner.userId,
        { requestId: crypto.randomUUID() },
        new Date(at.getTime() + 3600000),
      ),
    ).rejects.toThrow('GEO_DAILY_PAIR_LIMIT');
    expect(
      (
        await startGeoRun(
          env,
          owner.userId,
          { requestId: crypto.randomUUID() },
          new Date(at.getTime() + 86400000),
        )
      ).items,
    ).toHaveLength(3);
  });
  it('rechecks expiry, engine scope and downgrade before dispatch', async () => {
    const { env, owner } = await subscriber(1);
    await saveGeoSettings(env, owner.userId, settings, at);
    const run = await startGeoRun(env, owner.userId, { requestId: crypto.randomUUID() }, at);
    await env.DB.prepare("UPDATE subscriptions SET dodo_product_id='pdt_3' WHERE user_id=?")
      .bind(owner.userId)
      .run();
    const item = run.items[0];
    assert(item);
    expect(await claimGeoItem(env, item.id, at)).toBeNull();
  });
  it('returns the same run for a repeated manual request without using checks twice', async () => {
    const { env, owner } = await subscriber(2);
    await saveGeoSettings(env, owner.userId, settings, at);
    const requestId = crypto.randomUUID();
    const first = await startGeoRun(env, owner.userId, { requestId }, at);
    const retry = await startGeoRun(
      env,
      owner.userId,
      { requestId },
      new Date(at.getTime() + 1000),
    );
    expect(retry.id).toBe(first.id);
    expect((await geoAllowance(env, owner.userId, at)).today).toBe(6);
    expect(
      await env.DB.prepare(
        'SELECT count(DISTINCT idempotency_key) AS keys,count(*) AS n FROM provider_call_reservations WHERE project_id=?',
      )
        .bind(owner.projectId)
        .first(),
    ).toEqual({ keys: 6, n: 6 });
  });
  it('reports a round larger than the daily allowance and never admits a silent subset', async () => {
    const { env: base, owner } = await subscriber(5);
    const env = {
      ...base,
      GEO_CLAUDE_ENABLED: 'true',
      ANTHROPIC_API_KEY: 'synthetic-test-key-not-a-credential',
      GEO_PRODUCTION_COST_POLICY: JSON.stringify({
        version: 'synthetic-plan-tests',
        globalMonthlyUsd: 100,
        projectMonthlyUsd: 10,
        globalMonthlyRequests: 1000,
        projectMonthlyRequests: 100,
        requestCeilingsUsd: {
          perplexity_api: 0.1,
          openai_responses: 0.1,
          serpapi: 0.01,
          workers_ai: 0.01,
          typesafe: 0.01,
          anthropic_messages: 0.1,
        },
      }),
    };
    await saveGeoSettings(
      env,
      owner.userId,
      { ...settings, engines: [...settings.engines, 'claude_web_search'] },
      at,
    );
    const allowance = await geoAllowance(env, owner.userId, at);
    expect(await geoSchedule(env, owner.userId, allowance, at)).toMatchObject({
      activePrompts: 5,
      checksPerRound: 20,
      remainingToday: 15,
      fit: 'over_daily_limit',
    });
    await expect(
      startGeoRun(env, owner.userId, { requestId: crypto.randomUUID() }, at, 'scheduled'),
    ).rejects.toThrow('GEO_QUOTA_EXCEEDED');
    expect((await geoAllowance(env, owner.userId, at)).today).toBe(0);
    await saveGeoSettings(env, owner.userId, settings, at);
    expect(
      (await geoSchedule(env, owner.userId, await geoAllowance(env, owner.userId, at), at)).fit,
    ).toBe('fits');
  });
  it('tells a full schedule apart from checks already used today', async () => {
    const { env, owner } = await subscriber(5);
    await saveGeoSettings(env, owner.userId, settings, at);
    await env.DB.prepare(
      "INSERT INTO provider_call_reservations(id,idempotency_key,user_id,project_id,provider,usage_date,status,reserved_at) VALUES(?,?,?,?,'perplexity','2026-10-23','succeeded',?)",
    )
      .bind(crypto.randomUUID(), crypto.randomUUID(), owner.userId, owner.projectId, at.getTime())
      .run();
    const allowance = await geoAllowance(env, owner.userId, at);
    expect(await geoSchedule(env, owner.userId, allowance, at)).toMatchObject({
      checksPerRound: 15,
      pendingToday: 15,
      remainingToday: 14,
      fit: 'over_remaining_today',
    });
    await expect(
      startGeoRun(env, owner.userId, { requestId: crypto.randomUUID() }, at, 'scheduled'),
    ).rejects.toThrow('GEO_QUOTA_EXCEEDED');
    expect((await geoAllowance(env, owner.userId, at)).today).toBe(1);
  });
  it('defaults new and unconfigured projects to three engines without Claude', async () => {
    const { env, owner } = await subscriber(5);
    // Claude ready in this env: it is still not in the default selection.
    const ready = claudeReady(env);
    const stored = await readGeoSettings(ready, owner.userId);
    expect(stored.configured).toBe(false);
    expect(stored.engines).toEqual(['perplexity', 'openai_web_search', 'google_aio']);
    await saveGeoSettings(ready, owner.userId, { ...settings, engines: stored.engines }, at);
    expect(
      await geoSchedule(ready, owner.userId, await geoAllowance(ready, owner.userId, at), at),
    ).toMatchObject({ checksPerRound: 15, remainingToday: 15, fit: 'fits' });
    const plain = await seed(1, false, at);
    expect((await readGeoSettings(env, plain.userId)).engines).toEqual([
      'perplexity',
      'openai_web_search',
      'google_aio',
    ]);
  });
  it('rejects saving an engine outside the plan through the settings route', async () => {
    const { env, owner } = await subscriber(3);
    const app = new Hono<{ Bindings: CloudflareBindings }>().route('/api/v2', v2Routes);
    const response = await app.request(
      '/api/v2/geo/settings',
      {
        method: 'PUT',
        headers: { Cookie: await cookie(owner.userId), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...settings,
          dailyEnabled: false,
          engines: ['perplexity', 'chatgpt_search'],
        }),
      },
      env,
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: 'ENGINE_NOT_IN_PLAN' } });
    expect((await readGeoSettings(env, owner.userId)).configured).toBe(false);
  });
  describe('a user with no plan', () => {
    const app = new Hono<{ Bindings: CloudflareBindings }>().route('/api/v2', v2Routes);
    const put = async (userId: string, engines: string[], locationCode = 2840) =>
      app.request(
        '/api/v2/geo/settings',
        {
          method: 'PUT',
          headers: { Cookie: await cookie(userId), 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...settings, dailyEnabled: false, engines, locationCode }),
        },
        bindings(),
      );
    it('cannot add an engine beyond the saved or default set', async () => {
      const { userId } = await seed(1, false, at);
      const response = await put(userId, [...settings.engines, 'chatgpt_search']);
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ error: { code: 'ENGINE_NOT_IN_PLAN' } });
      expect((await readGeoSettings(bindings(), userId)).configured).toBe(false);
    });
    it('can save a location change with the default engines in any order', async () => {
      const { userId } = await seed(1, false, at);
      const response = await put(userId, [...settings.engines].reverse(), 2826);
      expect(response.status).toBe(200);
      expect((await readGeoSettings(bindings(), userId)).locationCode).toBe(2826);
    });
    it('can remove an engine it holds, even one outside the defaults', async () => {
      const { userId, projectId } = await seed(1, false, at);
      // Saved under a plan that no longer matches the config, so it holds a non-default engine.
      await bindings()
        .DB.prepare(
          `INSERT INTO geo_settings
          (project_id,engines_json,daily_enabled,language_code,location_code,device,revision,updated_at)
          VALUES (?,?,0,'en',2840,'desktop',1,?)`,
        )
        .bind(
          projectId,
          JSON.stringify(['chatgpt_search', 'perplexity', 'openai_web_search']),
          at.getTime(),
        )
        .run();
      const response = await put(userId, ['openai_web_search', 'chatgpt_search']);
      expect(response.status).toBe(200);
      expect((await readGeoSettings(bindings(), userId)).engines).toEqual([
        'chatgpt_search',
        'openai_web_search',
      ]);
    });
  });
  it('refuses to opt into Claude while its flag, key or budget ceiling is missing', async () => {
    const { env, owner } = await subscriber(3);
    const withClaude = {
      ...settings,
      engines: [...settings.engines, 'claude_web_search' as const],
    };
    for (const blocked of [
      env,
      { ...claudeReady(env), GEO_CLAUDE_ENABLED: 'false' },
      { ...claudeReady(env), ANTHROPIC_API_KEY: '' },
      claudeReady(env, false),
    ])
      await expect(saveGeoSettings(blocked, owner.userId, withClaude, at)).rejects.toThrow(
        'GEO_CLAUDE_DISABLED',
      );
    expect((await readGeoSettings(env, owner.userId)).configured).toBe(false);
    expect(
      (await saveGeoSettings(claudeReady(env), owner.userId, withClaude, at)).engines,
    ).toContain('claude_web_search');
  });
  it('shares the daily checks between a manual Claude check and the schedule', async () => {
    const { env: base, owner } = await subscriber(3);
    const env = claudeReady(base);
    await saveGeoSettings(
      env,
      owner.userId,
      { ...settings, engines: [...settings.engines, 'claude_web_search'] },
      at,
    );
    const manual = await startGeoRun(
      env,
      owner.userId,
      { requestId: crypto.randomUUID(), promptIds: owner.promptIds.slice(0, 1) },
      at,
    );
    expect(manual.items).toHaveLength(4);
    const allowance = await geoAllowance(env, owner.userId, at);
    expect(await geoSchedule(env, owner.userId, allowance, at)).toMatchObject({
      checksPerRound: 12,
      pendingToday: 8,
      remainingToday: 11,
      fit: 'fits',
    });
    const daily = await startGeoRun(
      env,
      owner.userId,
      { requestId: crypto.randomUUID() },
      new Date(at.getTime() + 3600000),
      'scheduled',
    );
    expect(daily.items).toHaveLength(8);
    expect((await geoAllowance(env, owner.userId, at)).today).toBe(12);
  });
  it('counts only the pairs a scheduled round still needs after a manual check', async () => {
    const { env, owner } = await subscriber(5);
    await saveGeoSettings(env, owner.userId, settings, at);
    const manual = await startGeoRun(
      env,
      owner.userId,
      { requestId: crypto.randomUUID(), promptIds: owner.promptIds.slice(0, 1) },
      at,
    );
    expect(manual.items).toHaveLength(3);
    const allowance = await geoAllowance(env, owner.userId, at);
    expect(await geoSchedule(env, owner.userId, allowance, at)).toMatchObject({
      checksPerRound: 15,
      pendingToday: 12,
      remainingToday: 12,
      fit: 'fits',
    });
  });
  it('atomically excludes concurrent different request ids for a pair', async () => {
    const { env, owner } = await subscriber(1);
    await saveGeoSettings(env, owner.userId, settings, at);
    const results = await Promise.allSettled([
      startGeoRun(env, owner.userId, { requestId: crypto.randomUUID() }, at),
      startGeoRun(env, owner.userId, { requestId: crypto.randomUUID() }, at),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((await geoAllowance(env, owner.userId, at)).today).toBe(3);
  });
  it('releases a proven pre-HTTP failure but retains dispatched failures', async () => {
    const { env, owner } = await subscriber(1);
    await saveGeoSettings(env, owner.userId, { ...settings, engines: ['perplexity'] }, at);
    const first = await startGeoRun(env, owner.userId, { requestId: crypto.randomUUID() }, at);
    await env.DB.batch([
      env.DB.prepare("UPDATE geo_run_items SET status='failed' WHERE run_id=?").bind(first.id),
      env.DB.prepare(
        "UPDATE provider_call_reservations SET status='failed' WHERE scan_run_id=?",
      ).bind(first.id),
    ]);
    expect((await geoAllowance(env, owner.userId, at)).today).toBe(0);
    const later = new Date(at.getTime() + 3600000);
    const retry = await startGeoRun(env, owner.userId, { requestId: crypto.randomUUID() }, later);
    const item = retry.items[0];
    assert(item);
    await claimGeoItem(env, item.id, later);
    await reserveGeoProviderRequest(env, {
      operationKey: `${item.id}:1`,
      reservationId: item.reservationId,
      collector: 'perplexity_api',
      at: later,
    });
    await env.DB.batch([
      env.DB.prepare("UPDATE geo_run_items SET status='failed' WHERE id=?").bind(item.id),
      env.DB.prepare("UPDATE provider_call_reservations SET status='failed' WHERE id=?").bind(
        item.reservationId,
      ),
    ]);
    expect((await geoAllowance(env, owner.userId, at)).today).toBe(1);
    await expect(
      startGeoRun(
        env,
        owner.userId,
        { requestId: crypto.randomUUID() },
        new Date(later.getTime() + 3600000),
      ),
    ).rejects.toThrow('GEO_DAILY_PAIR_LIMIT');
  });
  it('blocks prompt creation and resuming at the cap while pause and archive remain available', async () => {
    const { env, owner } = await subscriber(5);
    const app = new Hono<{ Bindings: CloudflareBindings }>().route('/api/v2', v2Routes);
    const headers = { Cookie: await cookie(owner.userId), 'Content-Type': 'application/json' };
    const create = () =>
      app.request(
        '/api/v2/questions',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ text: 'A unique buyer question to track' }),
        },
        env,
      );
    expect((await create()).status).toBe(409);
    const id = owner.promptIds[0];
    assert(id);
    const change = async (action: 'pause' | 'resume' | 'archive') => {
      const row = await env.DB.prepare('SELECT updated_at FROM prompts WHERE id=?')
        .bind(id)
        .first<{ updated_at: number }>();
      assert(row);
      return app.request(
        `/api/v2/questions/${id}`,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            action,
            expectedUpdatedAt: new Date(row.updated_at).toISOString(),
          }),
        },
        env,
      );
    };
    expect((await change('pause')).status).toBe(200);
    expect((await create()).status).toBe(201);
    expect((await change('resume')).status).toBe(409);
    expect((await change('archive')).status).toBe(200);
    expect((await projectPayload(env, owner.userId)).project?.questions).toHaveLength(6);
  });
  it('rebases pending annual work at a month boundary without expanding the daily allowance', async () => {
    const { env, owner } = await subscriber(1, '12');
    const before = new Date('2026-10-31T23:59:00Z'),
      after = new Date('2026-11-01T00:01:00Z');
    await saveGeoSettings(env, owner.userId, { ...settings, engines: ['perplexity'] }, before);
    const pending = await startGeoRun(
      env,
      owner.userId,
      { requestId: crypto.randomUUID() },
      before,
    );
    const item = pending.items[0];
    assert(item);
    expect((await claimGeoItem(env, item.id, after))?.status).toBe('submitting');
    expect((await geoAllowance(env, owner.userId, after)).limits.projectDaily).toBe(15);
    expect((await geoAllowance(env, owner.userId, after)).today).toBe(1);
  });
  it('keeps cached analysis readable and blocks fresh or queued processing after expiry', async () => {
    const fixture = await subscriber(1);
    const env = {
      ...fixture.env,
      GEO_ANALYSIS_ENABLED: 'true',
      GEO_PROCESSING_PROJECT_DAILY_CAP: '10',
      GEO_PROCESSING_GLOBAL_DAILY_CAP: '100',
    };
    const { owner } = fixture;
    const proof = await seedGeoEvidence(env, owner, 'perplexity', at);
    const requestId = crypto.randomUUID();
    const queued = await queueGeoAnalysis(env, owner.userId, proof.observation.id, requestId, at);
    await env.DB.prepare("UPDATE subscriptions SET status='expired' WHERE user_id=?")
      .bind(owner.userId)
      .run();
    expect(
      (await queueGeoAnalysis(env, owner.userId, proof.observation.id, requestId, at)).id,
    ).toBe(queued.id);
    const outbound = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('Unexpected outbound request'));
    try {
      await processGeoAnalysis({ ...env, AI: undefined }, 20, at);
      expect(outbound).not.toHaveBeenCalled();
      expect(
        await env.DB.prepare(
          'SELECT count(*) AS n FROM geo_provider_requests WHERE processing_id=?',
        )
          .bind(queued.id)
          .first('n'),
      ).toBe(0);
    } finally {
      outbound.mockRestore();
    }
    expect(
      await env.DB.prepare('SELECT failure_code FROM geo_processing_attempts WHERE id=?')
        .bind(queued.id)
        .first('failure_code'),
    ).toBe('PAID_ACCESS_REQUIRED');
    const fresh = await seedGeoEvidence(
      env,
      owner,
      'perplexity',
      new Date(at.getTime() + 86400000),
      'A different saved answer',
    );
    await expect(
      queueGeoAnalysis(env, owner.userId, fresh.observation.id, crypto.randomUUID(), at),
    ).rejects.toThrow('PAID_ACCESS_REQUIRED');
  });
});

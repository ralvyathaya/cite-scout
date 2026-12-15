import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { cookie, seed, withBindings } from './fixtures';
import { v2Routes } from '../../src/server/v2/routes';
import { readCurrentGeoContexts, saveGeoSettings } from '../../src/server/v2/geo-store';

const bindings = () =>
  withBindings({
    LEMON_SQUEEZY_TEST_MODE: 'false',
    LEMON_SQUEEZY_STORE_ID: '1',
    LEMON_SQUEEZY_PRODUCT_ID: '2',
    LEMON_SQUEEZY_VARIANT_ID: '3',
    BILLING_PLAN_VARIANTS: JSON.stringify({
      live: {
        starter: { month: '11', year: '12' },
        growth: { month: '21', year: '22' },
        pro: { month: '31', year: '32' },
      },
    }),
  });
const app = new Hono<{ Bindings: CloudflareBindings }>().route('/api/v2', v2Routes);
const questions = [
  'Which scheduling tools suit founders?',
  'Which calendar tools suit marketing teams?',
  'How do scheduling tools compare for small teams?',
];

interface MarketRow {
  id: string;
  marketId: string;
  isPrimary: boolean;
  locationCode: number;
}
/** Loose view of every response shape these tests read; each test reads only its own fields. */
interface ApiBody {
  data: {
    limit: number;
    planId: string;
    contextVersion: number;
    markets: MarketRow[];
    projectId: string;
    questionIds: string[];
    id: string;
    project: { questions: { id: string; marketRowId: string | null }[] };
  };
  error: { code: string };
}

/** A subscriber on `variant` (11 starter, 21 growth, 31 pro) with no project yet. */
async function account(variant: string) {
  const env = bindings(),
    owner = await seed(0, true);
  await env.DB.prepare(
    "UPDATE subscriptions SET lemon_squeezy_store_id='1',lemon_squeezy_product_id='2',lemon_squeezy_variant_id=?,test_mode=0 WHERE user_id=?",
  )
    .bind(variant, owner.userId)
    .run();
  await env.DB.prepare('DELETE FROM projects WHERE id=?').bind(owner.projectId).run();
  const headers = { Cookie: await cookie(owner.userId), 'Content-Type': 'application/json' };
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(
      `/api/v2${path}`,
      { method, headers, body: body === undefined ? undefined : JSON.stringify(body) },
      env,
    );
    return { status: res.status, json: await res.json<ApiBody>() };
  };
  const create = (markets?: unknown) =>
    call('POST', '/project', {
      brandName: 'OrbitCal',
      canonicalDomain: 'orbitcal.test',
      competitors: [{ name: 'Other', canonicalDomain: null }],
      questions,
      ...(markets === undefined ? {} : { markets }),
      idempotencyKey: crypto.randomUUID(),
    });
  return { env, owner, call, create };
}

describe('project markets', () => {
  it('saves markets on create, points prompts at the primary, and reads them back', async () => {
    const { env, owner, call, create } = await account('21');
    const created = await create([
      { country: 'DE', language: 'de' },
      { country: 'FR', language: 'fr', primary: true },
    ]);
    expect(created.status).toBe(201);
    const got = await call('GET', '/project/markets');
    expect(got.json.data).toMatchObject({ limit: 2, planId: 'growth' });
    expect(
      got.json.data.markets.map((m) => [m.marketId, m.isPrimary, m.locationCode]),
    ).toEqual([
      ['FR-fr', true, 2250],
      ['DE-de', false, 2276],
    ]);
    const rows = await env.DB.prepare('SELECT DISTINCT market_id FROM prompts WHERE project_id=?')
      .bind(created.json.data.projectId)
      .all<{ market_id: string }>();
    expect(rows.results.map((r) => r.market_id)).toEqual([got.json.data.markets[0]?.id]);
    expect(owner.userId).toBeTruthy();
  });

  it('defaults to one primary US-en market for old clients', async () => {
    const { call, create } = await account('11');
    expect((await create()).status).toBe(201);
    const { markets } = (await call('GET', '/project/markets')).json.data;
    expect(markets.map((m) => [m.marketId, m.isPrimary])).toEqual([['US-en', true]]);
  });

  it('rejects coming-soon markets, over-limit lists, duplicates and two primaries', async () => {
    const starter = await account('11');
    const soon = await starter.create([{ country: 'AF', language: 'ps' }]);
    expect(soon.status).toBe(422);
    expect(soon.json.error.code).toBe('MARKET_COMING_SOON');
    const over = await starter.create([
      { country: 'DE', language: 'de' },
      { country: 'FR', language: 'fr' },
    ]);
    expect(over.status).toBe(409);
    expect(over.json.error.code).toBe('MARKET_LIMIT');
    const pro = await account('31');
    const dup = await pro.create([
      { country: 'DE', language: 'de' },
      { country: 'de', language: 'DE' },
    ]);
    expect(dup.json.error.code).toBe('DUPLICATE_INPUT');
    const two = await pro.create([
      { country: 'DE', language: 'de', primary: true },
      { country: 'FR', language: 'fr', primary: true },
    ]);
    expect(two.json.error.code).toBe('VALIDATION_ERROR');
    expect((await pro.call('GET', '/project')).json.data.project).toBeNull();
  });

  it('patches markets: keeps ids, switches removed ones off, bumps context version', async () => {
    const { call, create } = await account('31');
    await create([
      { country: 'DE', language: 'de' },
      { country: 'FR', language: 'fr' },
    ]);
    const before = (await call('GET', '/project/markets')).json.data;
    const de = before.markets.find((m) => m.marketId === 'DE-de');
    const stale = await call('PATCH', '/project/markets', {
      markets: [{ country: 'FR', language: 'fr' }],
      expectedContextVersion: before.contextVersion + 1,
    });
    expect(stale.json.error.code).toBe('CONFLICT');
    const patched = await call('PATCH', '/project/markets', {
      markets: [
        { country: 'FR', language: 'fr' },
        { country: 'JP', language: 'ja', primary: true },
      ],
      expectedContextVersion: before.contextVersion,
    });
    expect(patched.status).toBe(200);
    expect(patched.json.data.contextVersion).toBe(before.contextVersion + 1);
    expect(patched.json.data.markets.map((m) => [m.marketId, m.isPrimary])).toEqual([
      ['JP-ja', true],
      ['FR-fr', false],
    ]);
    // Re-adding a removed market reuses its row (prompts keep pointing at it).
    const back = await call('PATCH', '/project/markets', {
      markets: [{ country: 'DE', language: 'de' }],
      expectedContextVersion: patched.json.data.contextVersion,
    });
    expect(back.json.data.markets.map((m) => [m.id, m.isPrimary])).toEqual([[de?.id, true]]);
  });

  it('scans each prompt in its own market country and language', async () => {
    const { env, owner, call, create } = await account('21');
    await create([
      { country: 'DE', language: 'de' },
      { country: 'JP', language: 'ja' },
    ]);
    const project = (await call('GET', '/project')).json.data.project;
    const markets = (await call('GET', '/project/markets')).json.data.markets;
    const jp = markets.find((m) => m.marketId === 'JP-ja');
    const [first, second] = project.questions;
    await env.DB.prepare('UPDATE prompts SET market_id=? WHERE id=?')
      .bind(jp?.id, first?.id)
      .run();
    await saveGeoSettings(env, owner.userId, {
      engines: ['perplexity'],
      dailyEnabled: false,
      languageCode: 'en',
      locationCode: 2840,
      device: 'desktop',
    });
    const contexts = await readCurrentGeoContexts(
      env,
      owner.userId,
      project.questions.map((q) => ({ promptId: q.id, engine: 'perplexity' as const })),
    );
    const by = Object.fromEntries(
      contexts.map((c) => [c.promptId, [c.languageCode, c.locationCode]]),
    );
    expect(by[first?.id ?? '']).toEqual(['ja', 2392]);
    expect(by[second?.id ?? '']).toEqual(['de', 2276]);
  });

  describe('prompts tagged with a market', () => {
    const tagged = (n: number, country: string, language: string, source = 'ai', from = 0) =>
      Array.from({ length: n }, (_, i) => ({
        text: `Which ${country} tools suit team number ${String(from + i)}?`,
        country,
        language,
        source,
      }));
    const send = (a: Awaited<ReturnType<typeof account>>, prompts: unknown, markets?: unknown) =>
      a.call('POST', '/project', {
        brandName: 'OrbitCal',
        canonicalDomain: 'orbitcal.test',
        competitors: [{ name: 'Other', canonicalDomain: null }],
        prompts,
        markets: markets ?? [
          { country: 'DE', language: 'de', primary: true },
          { country: 'FR', language: 'fr' },
        ],
        idempotencyKey: crypto.randomUUID(),
      });

    it('saves each prompt in its market with its source, and completes onboarding', async () => {
      const a = await account('21');
      const res = await send(a, [...tagged(4, 'DE', 'de'), ...tagged(3, 'FR', 'fr', 'user')]);
      expect(res.status).toBe(201);
      expect(res.json.data.questionIds).toHaveLength(7);
      const rows = await a.env.DB.prepare(
        `SELECT m.country||'-'||m.language AS market, p.source, count(*) AS n FROM prompts p
         JOIN project_markets m ON m.id=p.market_id WHERE p.project_id=? GROUP BY 1,2 ORDER BY 1`,
      )
        .bind(res.json.data.projectId)
        .all();
      expect(rows.results).toEqual([
        { market: 'DE-de', source: 'ai', n: 4 },
        { market: 'FR-fr', source: 'user', n: 3 },
      ]);
      const done = await a.env.DB.prepare(
        'SELECT onboarding_completed_at AS t FROM projects WHERE id=?',
      )
        .bind(res.json.data.projectId)
        .first<{ t: number | null }>();
      expect(done?.t).toBeGreaterThan(0);
    });

    it('rejects a prompt for an unselected market, repeats, too few and too many', async () => {
      const a = await account('21');
      const other = await send(a, [...tagged(3, 'DE', 'de'), ...tagged(1, 'ES', 'es')]);
      expect([other.status, other.json.error.code]).toEqual([422, 'PROMPT_MARKET_INVALID']);
      const same = tagged(3, 'DE', 'de');
      const dup = await send(a, [...same, { ...same[0], country: 'FR', language: 'fr' }]);
      expect([dup.status, dup.json.error.code]).toEqual([422, 'DUPLICATE_INPUT']);
      const few = await send(a, tagged(2, 'DE', 'de'));
      expect([few.status, few.json.error.code]).toEqual([422, 'PROMPT_COUNT']);
      const many = await send(a, [...tagged(8, 'DE', 'de'), ...tagged(8, 'FR', 'fr')]);
      expect([many.status, many.json.error.code]).toEqual([409, 'QUESTION_LIMIT']);
      expect((await a.call('GET', '/project')).json.data.project).toBeNull();
    });

    it('caps by plan: starter 5, growth 15 across markets, and still takes the old body', async () => {
      const starter = await account('11');
      const six = await send(starter, tagged(6, 'US', 'en'), [{ country: 'US', language: 'en' }]);
      expect(six.json.error.code).toBe('QUESTION_LIMIT');
      const five = await send(starter, tagged(5, 'US', 'en'), [{ country: 'US', language: 'en' }]);
      expect(five.status).toBe(201);
      const growth = await account('21');
      const fifteen = await send(growth, [...tagged(8, 'DE', 'de'), ...tagged(7, 'FR', 'fr')]);
      expect(fifteen.status).toBe(201);
      const old = await account('21');
      expect((await old.create()).status).toBe(201);
    });
  });

  it('adds a prompt to a chosen market and rejects a market outside the project', async () => {
    const { call, create } = await account('21');
    expect(
      (
        await create([
          { country: 'DE', language: 'de' },
          { country: 'FR', language: 'fr' },
        ])
      ).status,
    ).toBe(201);
    const { markets } = (await call('GET', '/project/markets')).json.data;
    const fr = markets.find((m) => m.marketId === 'FR-fr');
    const added = await call('POST', '/questions', {
      text: 'Quel outil de planification choisir pour une petite equipe?',
      marketId: 'FR-fr',
    });
    expect(added.status).toBe(201);
    const project = (await call('GET', '/project')).json.data.project;
    expect(project.questions.find((q) => q.id === added.json.data.id)?.marketRowId).toBe(fr?.id);
    const outside = await call('POST', '/questions', {
      text: 'Which scheduling tools work in Japan for teams?',
      marketId: 'JP-ja',
    });
    expect(outside.json.error.code).toBe('PROMPT_MARKET_INVALID');
  });
});

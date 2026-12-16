import { afterEach, describe, expect, it, vi } from 'vitest';
import { seed, withBindings } from './fixtures';
import { processGeoCollectors } from '../../src/server/v2/collectors';
import { geoCapabilities, geoCollectorConfigured } from '../../src/server/v2/geo-readiness';
import { readGeoRun, saveGeoSettings, startGeoRun } from '../../src/server/v2/geo-store';
import { anthropicReply } from '../unit/anthropic-fixture';

const at = new Date('2026-12-15T12:00:00Z');
const policy = {
  version: 'synthetic-claude-policy-v1',
  globalMonthlyUsd: 5,
  projectMonthlyUsd: 1,
  globalMonthlyRequests: 50,
  projectMonthlyRequests: 10,
  requestCeilingsUsd: { perplexity_api: 0.1, anthropic_messages: 0.25 },
};
const settings = {
  engines: ['claude_web_search' as const],
  dailyEnabled: false,
  languageCode: 'en',
  locationCode: 2840,
  device: 'desktop' as const,
};
const production = (overrides: Record<string, string> = {}) =>
  withBindings({
    DEPLOYMENT_ENV: 'production',
    DODO_PAYMENTS_TEST_MODE: 'false',
    DODO_PAYMENTS_BRAND_ID: '1',
    DODO_PAYMENTS_PRODUCTS: JSON.stringify({
      live: { starter: { month: 'pdt_11', year: 'pdt_12' } },
    }),
    GEO_SCANS_ENABLED: 'true',
    V2_SCANS_ENABLED: 'true',
    EXTERNAL_INTEGRATIONS_ENABLED: 'true',
    GEO_PROJECT_DAILY_CALL_CAP: '10',
    GEO_PROJECT_MONTHLY_CALL_CAP: '100',
    GEO_GLOBAL_DAILY_CALL_CAP: '100',
    GLOBAL_DAILY_PROVIDER_CALL_CAP: '100',
    GEO_PRODUCTION_COST_POLICY: JSON.stringify(policy),
    GEO_CLAUDE_ENABLED: 'true',
    ANTHROPIC_API_KEY: 'synthetic-anthropic-key',
    ...overrides,
  });
const owners: { env: CloudflareBindings; projectId: string }[] = [];
async function customer(env: CloudflareBindings) {
  const owner = await seed(1, true, at);
  owners.push({ env, projectId: owner.projectId });
  await env.DB.prepare(
    "UPDATE subscriptions SET dodo_brand_id='1',dodo_product_id='pdt_11',test_mode=0 WHERE user_id=?",
  )
    .bind(owner.userId)
    .run();
  return owner;
}
afterEach(async () => {
  vi.restoreAllMocks();
  // Same cleanup as geo-production-budget: a live Dodo subscription blocks account deletion here.
  for (const { env, projectId } of owners.splice(0))
    await env.DB.prepare('DELETE FROM geo_provider_requests WHERE project_id=?')
      .bind(projectId)
      .run();
});

describe('Claude for production customers', () => {
  it.each([
    [
      { GEO_CLAUDE_ENABLED: 'false' },
      'This engine is not enabled. Saved answers remain available.',
    ],
    [
      { ANTHROPIC_API_KEY: '' },
      'This collector is not configured. Stored answers remain available.',
    ],
    [
      {
        GEO_PRODUCTION_COST_POLICY: JSON.stringify({
          ...policy,
          requestCeilingsUsd: { perplexity_api: 0.1 },
        }),
      },
      'This engine has no request budget.',
    ],
  ])('stays unavailable with %j', async (overrides, reason) => {
    const env = production(overrides);
    expect(geoCapabilities(env).engines.claude_web_search).toMatchObject({
      available: false,
      reason,
    });
    const owner = await customer(env);
    const outbound = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('UNEXPECTED'));
    // Claude is opt-in: without its flag, key or budget ceiling it cannot be selected at all.
    await expect(saveGeoSettings(env, owner.userId, settings, at)).rejects.toThrow(
      'GEO_CLAUDE_DISABLED',
    );
    await expect(
      startGeoRun(env, owner.userId, { requestId: crypto.randomUUID() }, at),
    ).rejects.toThrow('GEO_CONFIGURATION_REQUIRED');
    expect(outbound).not.toHaveBeenCalled();
  });

  it('never runs outside staging owner tests or production', () => {
    const local = withBindings({
      DEPLOYMENT_ENV: 'local',
      GEO_CLAUDE_ENABLED: 'true',
      ANTHROPIC_API_KEY: 'synthetic-anthropic-key',
    });
    expect(geoCollectorConfigured(local, 'anthropic_messages')).toBe(false);
  });

  it('runs for a paid plan under the cost policy and records the Anthropic estimate', async () => {
    const env = production();
    expect(geoCapabilities(env).engines.claude_web_search).toMatchObject({
      enabled: true,
      available: true,
      reason: null,
      requestedModel: 'claude-sonnet-5-5',
    });
    const owner = await customer(env);
    // Claude is part of the Starter plan, the same as OpenAI.
    await saveGeoSettings(env, owner.userId, settings, at);
    const run = await startGeoRun(env, owner.userId, { requestId: crypto.randomUUID() }, at);
    expect(run.items.map((item) => item.engine)).toEqual(['claude_web_search']);
    const fetcher = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        Response.json(anthropicReply(), { headers: { 'request-id': 'req-synthetic' } }),
      );
    await processGeoCollectors(env, 20, at);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[0]).toBe('https://api.anthropic.com/v1/messages');
    const row = await env.DB.prepare(
      'SELECT collector,state,reserved_cost_usd,estimated_cost_usd,pricing_version FROM geo_provider_requests WHERE project_id=?',
    )
      .bind(owner.projectId)
      .first<Record<string, string>>();
    expect(row).toMatchObject({
      collector: 'anthropic_messages',
      state: 'completed',
      reserved_cost_usd: '0.25',
      pricing_version: policy.version,
    });
    // 50 input * $2/M + 30 output * $10/M + 1 search * $0.01.
    expect(Number(row?.estimated_cost_usd)).toBeCloseTo(0.0104);
    expect((await readGeoRun(env, owner.userId, run.id)).items[0]?.status).toBe('succeeded');
  });
});

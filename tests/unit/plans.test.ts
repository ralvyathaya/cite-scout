import { describe, expect, it } from 'vitest';
import {
  billingSelectionSchema,
  legacyPlan,
  marketLimit,
  publicPlans,
  planPrice,
} from '../../src/shared/plans';
import { dodoPlanProducts, subscriptionPlan } from '../../src/server/billing-plans';
import { defaultGeoEngines } from '../../src/shared/geo';

const bindings = {
  DODO_PAYMENTS_BRAND_ID: 'bus_1',
  DODO_PAYMENTS_TEST_MODE: 'true',
  DODO_PAYMENTS_PRODUCTS: JSON.stringify({
    test: {
      starter: { month: 'pdt_101', year: 'pdt_102' },
      growth: { month: 'pdt_103', year: 'pdt_104' },
      pro: { month: 'pdt_105', year: 'pdt_106' },
    },
    live: {
      starter: { month: 'pdt_201', year: 'pdt_202' },
      growth: { month: 'pdt_203', year: 'pdt_204' },
      pro: { month: 'pdt_205', year: 'pdt_206' },
    },
  }),
};

describe('commercial plan contract', () => {
  it('offers the approved prices, daily capacities and three actual surfaces', () => {
    expect(
      publicPlans.map((p) => [
        p.id,
        p.monthlyPriceUsd,
        p.annualPriceUsd,
        p.promptLimit,
        p.dailyChecks,
      ]),
    ).toEqual([
      ['starter', 29, 290, 5, 15],
      ['growth', 79, 790, 15, 45],
      ['pro', 149, 1490, 30, 90],
    ]);
    for (const plan of publicPlans) {
      expect(plan.engines).toEqual([
        'perplexity',
        'openai_web_search',
        'google_aio',
        'claude_web_search',
      ]);
      expect(planPrice(plan, 'year')).toBe(plan.monthlyPriceUsd * 10);
    }
    expect(legacyPlan.promptLimit).toBe(10);
    expect(legacyPlan.monthlyPriceUsd).toBe(19);
    expect(legacyPlan.engines).toEqual(['perplexity']);
  });
  it('selects three engines by default so one round fits the daily checks; Claude is opt-in', () => {
    for (const plan of publicPlans) {
      const engines = defaultGeoEngines(plan.engines);
      expect(engines).toEqual(['perplexity', 'openai_web_search', 'google_aio']);
      expect(plan.promptLimit * engines.length).toBe(plan.dailyChecks);
      expect(plan.promptLimit * plan.engines.length).toBeGreaterThan(plan.dailyChecks);
    }
    expect(defaultGeoEngines(legacyPlan.engines)).toEqual(['perplexity']);
  });
  it('allows 1, 2 and 5 markets on Starter, Growth and Pro; unknown plans get 1', () => {
    expect(publicPlans.map((p) => marketLimit(p.id))).toEqual([1, 2, 5]);
    expect(marketLimit(legacyPlan.id)).toBe(1);
    expect(marketLimit(undefined)).toBe(1);
  });
  it('accepts an explicit selection, never a client price or provider variant', () => {
    expect(billingSelectionSchema.safeParse({ planId: 'growth', interval: 'year' }).success).toBe(
      true,
    );
    for (const input of [
      {},
      { planId: 'pro' },
      { planId: 'pro', interval: 'year', price: 1 },
      { planId: 'legacy_perplexity', interval: 'month' },
    ])
      expect(billingSelectionSchema.safeParse(input).success).toBe(false);
  });
  it('maps each cadence only to its configured billing environment', () => {
    expect(dodoPlanProducts(bindings).pro?.year).toBe('pdt_106');
    expect(dodoPlanProducts({ ...bindings, DODO_PAYMENTS_TEST_MODE: 'false' }).pro?.year).toBe(
      'pdt_206',
    );
    expect(dodoPlanProducts({ ...bindings, DODO_PAYMENTS_PRODUCTS: '{}' }).pro).toBeUndefined();
  });
  it('recognizes verified Dodo subscriptions without multiplying annual allowance', () => {
    const sub = { dodoBrandId: 'bus_1', dodoProductId: 'pdt_104', testMode: true };
    expect(subscriptionPlan(bindings, sub)).toMatchObject({
      id: 'growth',
      interval: 'year',
      dailyChecks: 45,
      promptLimit: 15,
    });
    expect(subscriptionPlan(bindings, { ...sub, testMode: false })).toBeNull();
    expect(subscriptionPlan(bindings, { ...sub, dodoProductId: 'pdt_999' })).toBeNull();
    expect(subscriptionPlan(bindings, { ...sub, dodoBrandId: 'bus_2' })).toBeNull();
  });
  it('refuses ambiguous product mappings', () => {
    expect(
      dodoPlanProducts({
        ...bindings,
        DODO_PAYMENTS_PRODUCTS: JSON.stringify({
          test: { starter: { month: 'pdt_101' }, pro: { year: 'pdt_101' } },
        }),
      }),
    ).toEqual({});
  });
});

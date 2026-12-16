import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { evaluatePlanEconomics } from '../../src/domain/plan-economics';

// Synthetic figures for the calculator only. claudePerCheckUsd and retryFraction are not measured.
const input = {
  monthDays: 31,
  accounts: { starter: 5, growth: 4, pro: 1 },
  googleRequestsPerCheck: 2,
  searchPlan: {
    monthlyUsd: 150,
    monthlySearches: 15000,
    otherMonthlySearches: 0,
    headroomFraction: 0.2,
  },
  costs: {
    perplexityPerCheckUsd: 0.00356,
    openaiPerCheckUsd: 0.01152175,
    claudePerCheckUsd: 0.03,
    classificationPerCheckUsd: 0.0000984238,
    infrastructurePerAccountUsd: 2,
  },
  retryFraction: 0.1,
  payment: { rate: 0.06, perTransactionUsd: 0.4 },
  reserveFraction: 0.25,
  evidence: {
    providerRatesVerified: false,
    completeCapturesVerified: false,
    billingLifecycleVerified: false,
    paymentFeesVerified: false,
  },
};
const zeroCosts = {
  perplexityPerCheckUsd: 0,
  openaiPerCheckUsd: 0,
  claudePerCheckUsd: 0,
  classificationPerCheckUsd: 0,
  infrastructurePerAccountUsd: 0,
};
const verified = {
  providerRatesVerified: true,
  completeCapturesVerified: true,
  billingLifecycleVerified: true,
  paymentFeesVerified: true,
};
describe('package economics release gate', () => {
  it('reports the maximum service cost and required savings without changing prices', () => {
    const report = evaluatePlanEconomics(input);
    for (const plan of report.plans) {
      expect(plan.maximumServiceCostUsd).toBeCloseTo(
        plan.monthlyRevenueUsd * 0.4 - plan.monthlyPaymentFeeUsd,
      );
      expect(plan.costReductionRequiredUsd).toBeCloseTo(
        Math.max(0, (plan.serviceCostUsd ?? 0) - plan.maximumServiceCostUsd),
      );
    }
    const unknown = evaluatePlanEconomics({
      ...input,
      costs: { ...input.costs, openaiPerCheckUsd: null },
    });
    expect(unknown.plans[0]?.costReductionRequiredUsd).toBeNull();
  });
  it('can model one customer tier without inventing accounts in other tiers', () => {
    const report = evaluatePlanEconomics({ ...input, accounts: { starter: 1, growth: 0, pro: 0 } });
    expect(report.searchRequests).toBe(310);
    expect(report.plans.find((p) => p.planId === 'starter')?.searchAllocationUsd).toBe(150);
    expect(() =>
      evaluatePlanEconomics({ ...input, accounts: { starter: 0, growth: 0, pro: 0 } }),
    ).toThrow();
  });
  it.each([
    'providerRatesVerified',
    'completeCapturesVerified',
    'billingLifecycleVerified',
    'paymentFeesVerified',
  ] as const)('blocks profitable scenarios missing %s', (missing) => {
    const report = evaluatePlanEconomics({
      ...input,
      costs: zeroCosts,
      retryFraction: 0,
      searchPlan: { ...input.searchPlan, monthlyUsd: 0 },
      evidence: { ...verified, [missing]: false },
    });
    expect(report.plans.every((p) => p.contribution !== null && p.contribution >= 0.6)).toBe(true);
    expect(report.ready).toBe(false);
  });
  it('charges the shared search bill once, including headroom, retries and both Google requests', () => {
    const report = evaluatePlanEconomics(input);
    expect(report.searchRequests).toBe(7130);
    expect(report.requiredSearchCapacity).toBe(Math.ceil(7130 * 1.1 * 1.2));
    const allocated = report.plans
      .filter((p) => p.interval === 'month')
      .reduce((sum, p) => sum + p.searchAllocationUsd * input.accounts[p.planId], 0);
    expect(allocated).toBeCloseTo(150);
    expect(report.ready).toBe(false);
    expect(report.plans).toHaveLength(6);
  });
  it('keeps annual usage unchanged and amortizes one annual Dodo charge, not twelve', () => {
    const report = evaluatePlanEconomics(input);
    const monthly = report.plans.find((p) => p.planId === 'starter' && p.interval === 'month');
    const annual = report.plans.find((p) => p.planId === 'starter' && p.interval === 'year');
    if (!monthly || !annual) throw new Error('Missing Starter pricing');
    expect(annual.serviceCostUsd).toBe(monthly.serviceCostUsd);
    expect(annual.monthlyRevenueUsd).toBeCloseTo(290 / 12);
    expect(annual.monthlyPaymentFeeUsd).toBeCloseTo((290 * 0.06 + 0.4) / 12);
    expect(annual.contribution).toBeLessThan(0.6);
    expect(annual.viable).toBe(false);
  });
  it('does not turn unknown provider costs into zero or approve an undersized search plan', () => {
    const unknown = evaluatePlanEconomics({
      ...input,
      costs: { ...input.costs, openaiPerCheckUsd: null },
    });
    expect(unknown.ready).toBe(false);
    expect(unknown.plans[0]?.serviceCostUsd).toBeNull();
    expect(unknown.blockers).toContain('Provider costs are incomplete.');
    expect(
      evaluatePlanEconomics({
        ...input,
        searchPlan: { ...input.searchPlan, monthlySearches: 5000 },
      }).blockers,
    ).toContain('Shared search capacity is insufficient.');
  });
  it('keeps unvalidated Claude and retry costs unknown and names them', () => {
    const report = evaluatePlanEconomics({
      ...input,
      costs: { ...input.costs, claudePerCheckUsd: null },
      retryFraction: null,
    });
    expect(report.unvalidated).toEqual(['claudePerCheckUsd', 'retryFraction']);
    expect(report.requiredSearchCapacity).toBeNull();
    expect(report.plans.every((p) => p.serviceCostUsd === null && p.viable === null)).toBe(true);
    expect(report.notViable).toHaveLength(6);
    expect(report.notViable[0]?.reasons).toEqual([
      'Cost not validated: claudePerCheckUsd, retryFraction.',
    ]);
    expect(report.blockers).toContain('Shared search capacity is insufficient.');
  });
  it('flags every plan whose full four-engine round exceeds its daily checks for the owner', () => {
    const report = evaluatePlanEconomics(input);
    const monthly = report.plans.filter((p) => p.interval === 'month');
    expect(monthly.map((p) => [p.planId, p.checksPerRound, p.dailyChecks])).toEqual([
      ['starter', 20, 15],
      ['growth', 60, 45],
      ['pro', 120, 90],
    ]);
    expect(monthly.every((p) => !p.fullRoundFitsDaily)).toBe(true);
    expect(monthly.map((p) => p.monthlyChecks)).toEqual([15 * 31, 45 * 31, 90 * 31]);
    expect(report.ownerDecisions).toEqual([
      'A full round on every plan engine exceeds the daily checks for: starter, growth, pro. Prices and allowances are unchanged here.',
    ]);
  });
  it('prices the worst engine mix inside the daily checks and adds retries', () => {
    const base = {
      ...input,
      costs: { ...zeroCosts, claudePerCheckUsd: 1, openaiPerCheckUsd: 0.5 },
      retryFraction: 0,
      reserveFraction: 0,
      searchPlan: { ...input.searchPlan, monthlyUsd: 0 },
    };
    const starter = (value: unknown) =>
      evaluatePlanEconomics(value).plans.find(
        (p) => p.planId === 'starter' && p.interval === 'month',
      )?.serviceCostUsd;
    // Starter: 15 checks a day, at most 5 per engine: 5 Claude + 5 OpenAI + 5 free.
    expect(starter(base)).toBeCloseTo((5 * 1 + 5 * 0.5) * 31);
    expect(starter({ ...base, retryFraction: 0.5 })).toBeCloseTo((5 * 1 + 5 * 0.5) * 31 * 1.5);
  });
  it('requires measured evidence and the margin target for every cadence', () => {
    const report = evaluatePlanEconomics({
      ...input,
      costs: {
        perplexityPerCheckUsd: 0.001,
        openaiPerCheckUsd: 0.001,
        claudePerCheckUsd: 0.001,
        classificationPerCheckUsd: 0.00001,
        infrastructurePerAccountUsd: 0.1,
      },
      retryFraction: 0.05,
      searchPlan: { ...input.searchPlan, monthlyUsd: 5 },
      evidence: verified,
    });
    expect(report.ready).toBe(true);
    expect(report.notViable).toEqual([]);
    expect(report.plans.every((p) => p.contribution !== null && p.contribution >= 0.6)).toBe(true);
  });
  it('reads every committed scenario and keeps the launch scenario blocked on unknown costs', () => {
    for (const file of [
      'pricing-economics-scenario.json',
      'pricing-current-capacity-2026-10-31.json',
      'pricing-reference-fees-2026-10-31.json',
    ]) {
      const scenario = JSON.parse(readFileSync(`research/${file}`, 'utf8')) as unknown;
      const report = evaluatePlanEconomics(scenario);
      expect(report.basis).toBe('scenario');
      expect(report.ready).toBe(false);
      expect(report.unvalidated).toContain('claudePerCheckUsd');
    }
  });
});

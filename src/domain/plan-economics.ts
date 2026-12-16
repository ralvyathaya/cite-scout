import { z } from 'zod';
import { planPrice, publicPlans } from '../shared/plans';
import { defaultGeoEngines, type GeoEngine } from '../shared/geo';

/** default: the selection new projects get (no Claude). with_claude: every plan engine. */
const engineMixes = ['default', 'with_claude'] as const;
type EngineMix = (typeof engineMixes)[number];

const dollars = z.number().nonnegative();
const ratio = z.number().min(0).max(1);
/** Contribution after payment fees and service cost, as a share of revenue. */
const targetContribution = 0.6;
const economicsSchema = z
  .object({
    monthDays: z.number().int().min(28).max(31),
    accounts: z
      .object({
        starter: z.number().int().nonnegative(),
        growth: z.number().int().nonnegative(),
        pro: z.number().int().nonnegative(),
      })
      .strict()
      .refine(
        (accounts) => accounts.starter + accounts.growth + accounts.pro > 0,
        'At least one account is required.',
      ),
    googleRequestsPerCheck: z.number().int().min(1).max(2),
    searchPlan: z
      .object({
        monthlyUsd: dollars,
        monthlySearches: z.number().int().nonnegative(),
        otherMonthlySearches: z.number().int().nonnegative(),
        headroomFraction: ratio,
      })
      .strict(),
    /** null = not validated yet. Never read as zero. */
    costs: z
      .object({
        perplexityPerCheckUsd: dollars.nullable(),
        openaiPerCheckUsd: dollars.nullable(),
        claudePerCheckUsd: dollars.nullable(),
        classificationPerCheckUsd: dollars.nullable(),
        infrastructurePerAccountUsd: dollars.nullable(),
      })
      .strict(),
    /** Extra provider calls from retries, as a share of first attempts. null = not measured. */
    retryFraction: ratio.nullable(),
    /** Dodo Payments fee for one charge: rate on the price plus a fixed amount. */
    payment: z.object({ rate: ratio, perTransactionUsd: dollars }).strict(),
    reserveFraction: ratio,
    evidence: z
      .object({
        providerRatesVerified: z.boolean(),
        completeCapturesVerified: z.boolean(),
        billingLifecycleVerified: z.boolean(),
        paymentFeesVerified: z.boolean(),
      })
      .strict(),
  })
  .strict();
type EconomicsInput = z.infer<typeof economicsSchema>;

/** Marginal cost of one check per engine. Google AI Overviews is paid by the shared search plan. */
function engineCost(input: EconomicsInput, engine: GeoEngine): number | null {
  switch (engine) {
    case 'perplexity':
      return input.costs.perplexityPerCheckUsd;
    case 'openai_web_search':
      return input.costs.openaiPerCheckUsd;
    case 'claude_web_search':
      return input.costs.claudePerCheckUsd;
    case 'google_aio':
      return 0;
    case 'chatgpt_search':
    case 'bing_copilot':
      // Not in a public plan, so not priced here; unknown, never zero.
      return null;
  }
}

export function evaluatePlanEconomics(value: unknown) {
  const input = economicsSchema.parse(value);
  const totalPrompts = publicPlans.reduce(
    (sum, p) => sum + p.promptLimit * input.accounts[p.id],
    0,
  );
  const searchRequests = totalPrompts * input.monthDays * input.googleRequestsPerCheck;
  const requiredSearchCapacity =
    input.retryFraction === null
      ? null
      : Math.ceil(
          (searchRequests * (1 + input.retryFraction) + input.searchPlan.otherMonthlySearches) *
            (1 + input.searchPlan.headroomFraction),
        );
  const unvalidated = [
    ...Object.entries(input.costs)
      .filter(([, cost]) => cost === null)
      .map(([name]) => name),
    ...(input.retryFraction === null ? ['retryFraction'] : []),
  ];
  // Two scenarios per plan: the default selection (Claude off) and a customer who opts into Claude.
  const mixes = publicPlans.flatMap((plan) =>
    engineMixes.map((engineMix) => ({
      plan,
      engineMix,
      engines: engineMix === 'default' ? defaultGeoEngines(plan.engines) : [...plan.engines],
    })),
  );
  const plans = mixes.flatMap(({ plan, engineMix, engines }) => {
    const mixUnvalidated = unvalidated.filter(
      (name) => engineMix === 'with_claude' || name !== 'claudePerCheckUsd',
    );
    const searchAllocationUsd = (input.searchPlan.monthlyUsd * plan.promptLimit) / totalPrompts;
    const checksPerRound = plan.promptLimit * engines.length;
    const dailyChecksUsed = Math.min(checksPerRound, plan.dailyChecks);
    const costs = engines.map((engine) => engineCost(input, engine));
    const { classificationPerCheckUsd, infrastructurePerAccountUsd } = input.costs;
    let serviceCostUsd: number | null = null;
    if (
      costs.every((cost) => cost !== null) &&
      classificationPerCheckUsd !== null &&
      infrastructurePerAccountUsd !== null &&
      input.retryFraction !== null
    ) {
      // Worst case inside the plan: the daily checks go to the most expensive engines first,
      // each engine running at most every active prompt once a day.
      let left = dailyChecksUsed,
        providerPerDayUsd = 0;
      for (const cost of [...costs].sort((a, b) => b - a)) {
        const checks = Math.min(plan.promptLimit, left);
        providerPerDayUsd += checks * cost;
        left -= checks;
      }
      const perDayUsd =
        (providerPerDayUsd + dailyChecksUsed * classificationPerCheckUsd) *
        (1 + input.retryFraction);
      serviceCostUsd =
        (perDayUsd * input.monthDays + searchAllocationUsd) * (1 + input.reserveFraction) +
        infrastructurePerAccountUsd;
    }
    return (['month', 'year'] as const).map((interval) => {
      const divisor = interval === 'year' ? 12 : 1;
      const monthlyRevenueUsd = planPrice(plan, interval) / divisor;
      const monthlyPaymentFeeUsd =
        (planPrice(plan, interval) * input.payment.rate + input.payment.perTransactionUsd) /
        divisor;
      const maximumServiceCostUsd =
        monthlyRevenueUsd * (1 - targetContribution) - monthlyPaymentFeeUsd;
      const costReductionRequiredUsd =
        serviceCostUsd === null ? null : Math.max(0, serviceCostUsd - maximumServiceCostUsd);
      const contribution =
        serviceCostUsd === null
          ? null
          : (monthlyRevenueUsd - monthlyPaymentFeeUsd - serviceCostUsd) / monthlyRevenueUsd;
      const reasons: string[] = [];
      if (contribution === null) reasons.push(`Cost not validated: ${mixUnvalidated.join(', ')}.`);
      else if (contribution < targetContribution)
        reasons.push(
          `Scenario contribution ${(contribution * 100).toFixed(1)}% is below ${String(targetContribution * 100)}%; service cost must fall by $${(costReductionRequiredUsd ?? 0).toFixed(2)} a month.`,
        );
      return {
        planId: plan.id,
        interval,
        engineMix,
        engines,
        checksPerRound,
        dailyChecks: plan.dailyChecks,
        fullRoundFitsDaily: checksPerRound <= plan.dailyChecks,
        monthlyChecks: dailyChecksUsed * input.monthDays,
        monthlyRevenueUsd,
        monthlyPaymentFeeUsd,
        searchAllocationUsd,
        serviceCostUsd,
        maximumServiceCostUsd,
        costReductionRequiredUsd,
        contribution,
        viable: contribution === null ? null : contribution >= targetContribution,
        reasons,
      };
    });
  });
  const blockers: string[] = [];
  if (unvalidated.length) blockers.push('Provider costs are incomplete.');
  if (requiredSearchCapacity === null || requiredSearchCapacity > input.searchPlan.monthlySearches)
    blockers.push('Shared search capacity is insufficient.');
  if (!Object.values(input.evidence).every(Boolean))
    blockers.push(
      'Verified provider costs, complete captures, billing and payment fee evidence are required.',
    );
  if (plans.some((plan) => plan.contribution === null || plan.contribution < targetContribution))
    blockers.push('At least one package/cadence misses the 60% contribution target.');
  const oversized = (mix: EngineMix) => [
    ...new Set(
      plans
        .filter((plan) => plan.engineMix === mix && !plan.fullRoundFitsDaily)
        .map((plan) => plan.planId),
    ),
  ];
  const claudeOversized = oversized('with_claude');
  // The default selection must always fit one round a day; prices and allowances stay fixed.
  if (oversized('default').length)
    blockers.push(
      `The default engines do not fit one round a day for: ${oversized('default').join(', ')}.`,
    );
  return {
    ready: blockers.length === 0,
    /** Every figure is a scenario estimate from the input file, not a measured margin. */
    basis: 'scenario' as const,
    targetContribution,
    searchRequests,
    requiredSearchCapacity,
    unvalidated,
    plans,
    notViable: plans
      .filter((plan) => plan.viable !== true)
      .map(({ planId, interval, engineMix, reasons }) => ({
        planId,
        interval,
        engineMix,
        reasons,
      })),
    blockers,
    /** Owner decision 2026-12-16: Claude is opt-in; prices and daily checks stay fixed. */
    claudeOptIn: claudeOversized.length
      ? [
          `With Claude opted in, one full round exceeds the daily checks for: ${claudeOversized.join(', ')}. The customer is told before saving and can pause prompts or remove engines; the schedule skips a round that does not fit.`,
        ]
      : [],
  };
}

import { z } from 'zod';
import { publicPlans, type SubscriptionPlan } from '../shared/plans';

export interface BillingPlanBindings {
  BILLING_PLANS_ENABLED?: string;
  DODO_PAYMENTS_TEST_MODE?: string;
  DODO_PAYMENTS_BRAND_ID?: string;
  DODO_PAYMENTS_PRODUCTS?: string;
}

export interface StoredPlanIdentity {
  dodoBrandId: string;
  dodoProductId: string;
  testMode: boolean;
}

const dodoProductId = z.string().regex(/^pdt_[a-zA-Z0-9_-]{1,120}$/u);
const dodoCadence = z
  .object({ month: dodoProductId.optional(), year: dodoProductId.optional() })
  .strict();
const dodoMode = z
  .object({
    starter: dodoCadence.optional(),
    growth: dodoCadence.optional(),
    pro: dodoCadence.optional(),
  })
  .strict();
const dodoCatalog = z.object({ test: dodoMode.optional(), live: dodoMode.optional() }).strict();

export function dodoPlanProducts(env: BillingPlanBindings) {
  try {
    const parsed = dodoCatalog.parse(JSON.parse(env.DODO_PAYMENTS_PRODUCTS ?? '{}') as unknown);
    const ids = Object.values(parsed).flatMap((mode) =>
      Object.values(mode).flatMap((cadence) => Object.values(cadence)),
    );
    if (new Set(ids).size !== ids.length) return {};
    return parsed[env.DODO_PAYMENTS_TEST_MODE !== 'false' ? 'test' : 'live'] ?? {};
  } catch {
    return {};
  }
}

export function dodoProductPlan(
  env: BillingPlanBindings,
  productId: string,
): SubscriptionPlan | null {
  const products = dodoPlanProducts(env);
  for (const plan of publicPlans) {
    for (const interval of ['month', 'year'] as const) {
      if (products[plan.id]?.[interval] === productId) return { ...plan, interval };
    }
  }
  return null;
}

export function subscriptionPlan(
  env: BillingPlanBindings,
  sub: StoredPlanIdentity | null,
): SubscriptionPlan | null {
  return env.DODO_PAYMENTS_BRAND_ID &&
    sub?.testMode === (env.DODO_PAYMENTS_TEST_MODE !== 'false') &&
    sub.dodoBrandId === env.DODO_PAYMENTS_BRAND_ID
    ? dodoProductPlan(env, sub.dodoProductId)
    : null;
}

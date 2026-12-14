import { z } from 'zod';
import {
  legacyPlan,
  publicPlans,
  type BillingSelection,
  type SubscriptionPlan,
} from '../shared/plans';

export interface BillingPlanBindings {
  LEMON_SQUEEZY_STORE_ID?: string;
  LEMON_SQUEEZY_PRODUCT_ID?: string;
  LEMON_SQUEEZY_VARIANT_ID?: string;
  LEMON_SQUEEZY_TEST_MODE?: string;
  BILLING_PLAN_VARIANTS?: string;
  BILLING_PLANS_ENABLED?: string;
  DODO_PAYMENTS_TEST_MODE?: string;
  DODO_PAYMENTS_BRAND_ID?: string;
  DODO_PAYMENTS_PRODUCTS?: string;
}
const cadenceVariants = z
  .object({
    month: z
      .string()
      .regex(/^[1-9]\d*$/)
      .optional(),
    year: z
      .string()
      .regex(/^[1-9]\d*$/)
      .optional(),
  })
  .strict();
const modeVariants = z
  .object({
    starter: cadenceVariants.optional(),
    growth: cadenceVariants.optional(),
    pro: cadenceVariants.optional(),
  })
  .strict();
const variantSchema = z
  .object({ test: modeVariants.optional(), live: modeVariants.optional() })
  .strict();

export function billingPlanVariants(env: BillingPlanBindings) {
  const parsed = variantSchema.safeParse(
    (() => {
      try {
        const raw = env.BILLING_PLAN_VARIANTS ?? '';
        return JSON.parse(raw === '' ? '{}' : raw) as unknown;
      } catch {
        return null;
      }
    })(),
  );
  if (!parsed.success) throw new Error('INVALID_BILLING_PLAN_VARIANTS');
  const ids = Object.values(parsed.data).flatMap((mode) =>
    Object.values(mode).flatMap((cadence) => Object.values(cadence)),
  );
  if (new Set(ids).size !== ids.length || ids.includes(env.LEMON_SQUEEZY_VARIANT_ID ?? ''))
    throw new Error('INVALID_BILLING_PLAN_VARIANTS');
  return parsed.data[env.LEMON_SQUEEZY_TEST_MODE === 'false' ? 'live' : 'test'] ?? {};
}

export function billingVariantId(
  env: BillingPlanBindings,
  selection: BillingSelection,
): string | null {
  return billingPlanVariants(env)[selection.planId]?.[selection.interval] ?? null;
}

export function billingCatalogConfigured(env: BillingPlanBindings): boolean {
  try {
    const variants = billingPlanVariants(env);
    return publicPlans.every((plan) => variants[plan.id]?.month && variants[plan.id]?.year);
  } catch {
    return false;
  }
}

export interface StoredPlanIdentity {
  billingProvider?: 'lemonsqueezy' | 'dodo';
  lemonSqueezyStoreId: string;
  lemonSqueezyProductId: string;
  lemonSqueezyVariantId: string;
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
  if (sub?.billingProvider === 'dodo') {
    return env.DODO_PAYMENTS_BRAND_ID &&
      sub.testMode === (env.DODO_PAYMENTS_TEST_MODE !== 'false') &&
      sub.lemonSqueezyStoreId === env.DODO_PAYMENTS_BRAND_ID &&
      sub.lemonSqueezyProductId === sub.lemonSqueezyVariantId
      ? dodoProductPlan(env, sub.lemonSqueezyProductId)
      : null;
  }
  if (
    !env.LEMON_SQUEEZY_STORE_ID ||
    !env.LEMON_SQUEEZY_PRODUCT_ID ||
    sub?.testMode !== (env.LEMON_SQUEEZY_TEST_MODE !== 'false') ||
    sub.lemonSqueezyStoreId !== env.LEMON_SQUEEZY_STORE_ID ||
    sub.lemonSqueezyProductId !== env.LEMON_SQUEEZY_PRODUCT_ID
  )
    return null;
  if (env.LEMON_SQUEEZY_VARIANT_ID && sub.lemonSqueezyVariantId === env.LEMON_SQUEEZY_VARIANT_ID)
    return { ...legacyPlan, interval: 'month' };
  let variants: ReturnType<typeof billingPlanVariants>;
  try {
    variants = billingPlanVariants(env);
  } catch {
    return null;
  }
  for (const plan of publicPlans) {
    for (const interval of ['month', 'year'] as const) {
      if (variants[plan.id]?.[interval] === sub.lemonSqueezyVariantId) return { ...plan, interval };
    }
  }
  return null;
}

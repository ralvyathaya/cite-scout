import { utcDate } from '../domain/normalization';
import { dodoPlanProducts, type BillingPlanBindings } from './billing-plans';
import { publicPlans } from '../shared/plans';

// These expressions are used inside conditional writes, not as an authorization preflight.
const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;
// shortcut: the 'legacy' (v1 scan) mode matches no subscription now that Lemon Squeezy is gone; drop it when v1 scans are removed.
export function paidProjectSql(env: BillingPlanBindings, mode: 'legacy' | 'geo' | 'all' = 'all') {
  const products =
    mode === 'legacy'
      ? []
      : Object.values(dodoPlanProducts(env)).flatMap((product) => Object.values(product));
  const dodo =
    env.DODO_PAYMENTS_BRAND_ID && products.length
      ? `(s.test_mode=${env.DODO_PAYMENTS_TEST_MODE !== 'false' ? '1' : '0'}
    AND s.dodo_brand_id=${literal(env.DODO_PAYMENTS_BRAND_ID)}
    AND s.dodo_product_id IN (${products.map(literal).join(',')}))`
      : '0';
  return `EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id = p.user_id
    AND ${dodo}
    AND (s.status = 'active' OR (s.status = 'cancelled' AND s.ends_at > ?)))`;
}

export function planLimitSql(env: BillingPlanBindings, field: 'promptLimit' | 'dailyChecks') {
  const dodoProducts = dodoPlanProducts(env);
  const cases = publicPlans.flatMap((plan) =>
    Object.values(dodoProducts[plan.id] ?? {}).map(
      (id) => `WHEN ${literal(id)} THEN ${String(plan[field])}`,
    ),
  );
  if (!cases.length) return '0';
  return `(SELECT CASE s.dodo_product_id ${cases.join(' ')} ELSE 0 END FROM subscriptions s WHERE s.user_id=p.user_id)`;
}
export function monthBounds(now: Date): [string, string] {
  return [
    utcDate(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))),
    utcDate(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))),
  ];
}

export interface ScanAvailability {
  trialAvailable: boolean;
  manualAvailable: boolean;
  eligiblePromptIds: string[];
  reason: string | null;
}

export const customerSlotReservationSql = (alias = 'v') =>
  `(${alias}.status<>'deferred' AND (${alias}.status<>'failed' OR ${alias}.item_id IS NULL OR EXISTS(SELECT 1 FROM geo_provider_requests pr WHERE pr.reservation_id=${alias}.id)))`;

import type { V2ProjectPayload } from '../../shared/v2';

const settings = '/app/settings#monitoring';
const billing = '/app/billing';

const scheduledReasons: Record<string, { label: string; to?: string }> = {
  GEO_CONFIGURATION_REQUIRED: { label: 'Set up monitoring engines', to: settings },
  GEO_DAILY_DISABLED: { label: 'Daily monitoring is off', to: settings },
  CONFIGURATION_CHANGED: { label: 'Monitoring settings changed', to: settings },
  ENGINE_NOT_IN_PLAN: { label: 'An engine is outside your plan', to: settings },
  INVALID_PROMPT_SELECTION: { label: 'Review active prompts', to: '/app/questions' },
  QUESTION_LIMIT: { label: 'Active prompt limit reached', to: '/app/questions' },
  PAID_ACCESS_REQUIRED: { label: 'Paid plan required', to: billing },
  PAID_STARTS_NEXT_UTC_DAY: { label: 'Plan starts next UTC day', to: billing },
  GEO_QUOTA_EXCEEDED: { label: 'Monitoring allowance reached', to: billing },
  GEO_DAILY_PAIR_LIMIT: { label: 'Checks already recorded today' },
  GEO_COOLDOWN_OR_IN_FLIGHT: { label: 'A check is running or cooling down' },
};

export function scheduledCheckReason(reason: string | null) {
  return reason && Object.hasOwn(scheduledReasons, reason)
    ? (scheduledReasons[reason] ?? { label: 'Monitoring unavailable at the scheduled time' })
    : { label: 'Monitoring unavailable at the scheduled time' };
}
export function usesLegacyMonitoring(data: V2ProjectPayload, configured?: boolean) {
  if (data.plan?.id === 'legacy_perplexity') return true;
  if (configured || data.internalTestAccess) return false;
  return data.plan === undefined || (data.plan === null && data.trial !== null);
}

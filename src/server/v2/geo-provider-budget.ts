import { getConfig, internalTestUserId } from '../config';
import { anthropicPricingVersion } from '../../integrations/anthropic/geo';
import { utcDate } from '../../domain/normalization';
import { geoAccessSql } from './geo-store';
import { geoTrialForObservationSql, geoTrialForRunSql } from './geo-trial-policy';
import { readProductionCostPolicy } from '../../shared/geo-cost-policy';

const exposureMicrosSql = `max(CAST(round(COALESCE(CAST(reserved_cost_usd AS REAL),0)*1000000) AS INTEGER),CAST(round(COALESCE(CAST(reported_cost_usd AS REAL),0)*1000000) AS INTEGER),CAST(round(COALESCE(CAST(estimated_cost_usd AS REAL),0)*1000000) AS INTEGER))`;

interface RequestAdmission {
  operationKey: string;
  reservationId?: string;
  processingId?: string;
  collector: string;
  at?: Date;
}

// An admitted request is never released or retried: even a lost response may have been billed.
export async function reserveGeoProviderRequest(env: CloudflareBindings, input: RequestAdmission) {
  const at = input.at ?? new Date(),
    config = getConfig(env);
  const trialLookup = input.reservationId
    ? 'SELECT t.id FROM geo_trials t JOIN geo_run_items i ON i.project_id=t.project_id AND i.run_id IN (t.baseline_run_id,t.follow_up_run_id) WHERE i.reservation_id=?'
    : "SELECT t.id FROM geo_trials t JOIN geo_observations o ON o.project_id=t.project_id AND o.run_id IN (t.baseline_run_id,t.follow_up_run_id) JOIN geo_processing_attempts a ON a.observation_id=o.id AND a.kind='analysis' WHERE a.id=?";
  const trialId = await env.DB.prepare(trialLookup)
    .bind(input.reservationId ?? input.processingId)
    .first<string>('id');
  const stagingTrial = config.DEPLOYMENT_ENV === 'staging' && Boolean(trialId);
  const internal = config.DEPLOYMENT_ENV === 'staging' && !trialId;
  const production = config.DEPLOYMENT_ENV === 'production' || Boolean(trialId);
  const policy = production ? readProductionCostPolicy(config.GEO_PRODUCTION_COST_POLICY) : null;
  // Claude runs for production customers under the cost policy, or for the staging owner test.
  if (
    input.collector === 'anthropic_messages' &&
    (config.GEO_CLAUDE_ENABLED !== 'true' ||
      !config.ANTHROPIC_API_KEY?.trim() ||
      (internal
        ? !internalTestUserId(env, at) || config.GEO_INTERNAL_TEST_ANTHROPIC_REQUEST_CAP <= 0
        : !production))
  )
    throw new Error('GEO_CLAUDE_DISABLED');
  if (
    ![
      'anthropic_messages',
      'openai_responses',
      'perplexity_api',
      'workers_ai',
      'typesafe',
      'serpapi',
      'dataforseo_standard',
    ].includes(input.collector)
  )
    throw new Error('GEO_COLLECTOR_NOT_ALLOWED');
  const productionCeiling = policy
    ? Object.entries(policy.requestCeilingsUsd).find(
        ([collector]) => collector === input.collector,
      )?.[1]
    : undefined;
  if (production && (!policy || productionCeiling === undefined))
    throw new Error('GEO_PRODUCTION_COST_POLICY_REQUIRED');
  const ceiling =
    productionCeiling ??
    (input.collector === 'anthropic_messages'
      ? config.GEO_INTERNAL_TEST_ANTHROPIC_MAX_COST_USD
      : input.collector === 'openai_responses'
        ? config.GEO_INTERNAL_TEST_OPENAI_MAX_COST_USD
        : input.collector === 'perplexity_api'
          ? config.GEO_INTERNAL_TEST_PERPLEXITY_MAX_COST_USD
          : input.collector === 'workers_ai' || input.collector === 'typesafe'
            ? config.GEO_INTERNAL_TEST_PROCESSING_MAX_COST_USD
            : 0);
  if (
    internal &&
    (!internalTestUserId(env, at) ||
      config.GEO_INTERNAL_TEST_SPEND_CAP_USD <= 0 ||
      (input.collector !== 'serpapi' && ceiling <= 0))
  )
    throw new Error('GEO_TEST_BUDGET_REQUIRED');
  if (internal && input.collector === 'dataforseo_standard')
    throw new Error('GEO_TEST_COLLECTOR_NOT_ALLOWED');
  if (
    input.collector === 'serpapi' &&
    (config.GEO_SERPAPI_MONTHLY_REQUEST_CAP <= 0 ||
      (internal && config.GEO_SERPAPI_MONTHLY_REQUEST_CAP > 250))
  )
    throw new Error('GEO_PROVIDER_QUOTA_EXCEEDED');
  const source = input.reservationId
    ? `SELECT v.project_id FROM provider_call_reservations v JOIN geo_run_items i ON i.reservation_id=v.id JOIN projects p ON p.id=v.project_id WHERE v.id=? AND v.user_id=p.user_id AND i.status='submitting' AND i.lease_token=v.lease_token AND i.lease_until>?`
    : `SELECT a.project_id FROM geo_processing_attempts a JOIN projects p ON p.id=a.project_id WHERE a.id=? AND a.state='running' AND a.lease_until>?`;
  const trialGate = input.reservationId
    ? geoTrialForRunSql(env, at, 'i.run_id', 'i.engine')
    : geoTrialForObservationSql(env, at, 'a.observation_id');
  const result = await env.DB.prepare(
    `INSERT OR IGNORE INTO geo_provider_requests
    (operation_key,reservation_id,processing_id,project_id,trial_id,collector,usage_date,reserved_cost_usd,state,created_at,pricing_version,estimated_cost_usd)
    SELECT ?,?,?,s.project_id,?,?,?,?, 'started',?,?,? FROM (${source} AND (?='' OR p.user_id=?)
    AND ${
      trialId
        ? `${trialGate}=? ${input.processingId ? "AND a.kind='analysis' AND NOT EXISTS(SELECT 1 FROM geo_provider_requests pr JOIN geo_processing_attempts x ON x.id=pr.processing_id WHERE pr.trial_id=? AND x.observation_id=a.observation_id)" : ''}`
        : geoAccessSql(env, at)
    }) s
    WHERE (? IS NULL OR
      COALESCE((SELECT SUM(${exposureMicrosSql}) FROM geo_provider_requests WHERE trial_id IS NOT NULL AND usage_date=?),0)+?<=?)
    AND (?=0 OR (
      COALESCE((SELECT SUM(${exposureMicrosSql}) FROM geo_provider_requests),0)+?<=?
      AND (?<>'workers_ai' OR (SELECT count(*) FROM geo_provider_requests WHERE collector IN ('workers_ai','typesafe'))<?)
    ))
    AND (?<>'serpapi' OR (SELECT count(*) FROM geo_provider_requests WHERE collector='serpapi' AND usage_date LIKE ?)< ?)
    AND (?=0 OR (
      NOT EXISTS(SELECT 1 FROM geo_provider_requests WHERE state='uncertain' OR (state='started' AND created_at<?) OR (state='completed' AND reported_cost_usd IS NULL AND estimated_cost_usd IS NULL))
      AND COALESCE((SELECT SUM(max(CAST(reserved_cost_usd AS REAL),COALESCE(CAST(reported_cost_usd AS REAL),0),COALESCE(CAST(estimated_cost_usd AS REAL),0))) FROM geo_provider_requests),0)+?<=?
      AND (SELECT count(*) FROM geo_provider_requests WHERE collector=? OR (? IN ('workers_ai','typesafe') AND collector IN ('workers_ai','typesafe')))<?))
    AND (?=0 OR (
      NOT EXISTS(SELECT 1 FROM geo_provider_requests WHERE state='uncertain' OR (state='started' AND created_at<?) OR (state='completed' AND reported_cost_usd IS NULL AND estimated_cost_usd IS NULL))
      AND COALESCE((SELECT SUM(${exposureMicrosSql}) FROM geo_provider_requests WHERE usage_date LIKE ?),0)+?<=?
      AND COALESCE((SELECT SUM(${exposureMicrosSql}) FROM geo_provider_requests WHERE usage_date LIKE ? AND project_id=s.project_id),0)+?<=?
      AND (SELECT count(*) FROM geo_provider_requests WHERE usage_date LIKE ?)<?
      AND (SELECT count(*) FROM geo_provider_requests WHERE usage_date LIKE ? AND project_id=s.project_id)<?))`,
  )
    .bind(
      input.operationKey,
      input.reservationId ?? null,
      input.processingId ?? null,
      trialId,
      input.collector,
      utcDate(at),
      String(ceiling),
      at.getTime(),
      policy?.version ?? null,
      input.collector === 'serpapi' && policy?.serpapiEstimatedCostUsd !== undefined
        ? String(policy.serpapiEstimatedCostUsd)
        : null,
      input.reservationId ?? input.processingId ?? '',
      at.getTime(),
      config.GEO_INTERNAL_TEST_USER_ID,
      config.GEO_INTERNAL_TEST_USER_ID,
      ...(trialId ? [trialId, ...(input.processingId ? [trialId] : [])] : [at.getTime()]),
      trialId,
      utcDate(at),
      Math.round(ceiling * 1_000_000),
      Math.round(config.GEO_TRIAL_DAILY_BUDGET_USD * 1_000_000),
      stagingTrial ? 1 : 0,
      Math.round(ceiling * 1_000_000),
      Math.round(config.GEO_INTERNAL_TEST_SPEND_CAP_USD * 1_000_000),
      input.collector,
      config.internalTestLimits.classifier,
      input.collector,
      `${utcDate(at).slice(0, 7)}%`,
      config.GEO_SERPAPI_MONTHLY_REQUEST_CAP,
      internal ? 1 : 0,
      at.getTime() - 300_000,
      ceiling,
      config.GEO_INTERNAL_TEST_SPEND_CAP_USD,
      input.collector,
      input.collector,
      input.collector === 'serpapi'
        ? config.internalTestLimits.serpapi
        : input.collector === 'workers_ai' || input.collector === 'typesafe'
          ? config.internalTestLimits.classifier
          : input.collector === 'openai_responses'
            ? config.internalTestLimits.openai
            : input.collector === 'anthropic_messages'
              ? config.GEO_INTERNAL_TEST_ANTHROPIC_REQUEST_CAP
              : input.collector === 'perplexity_api'
                ? config.internalTestLimits.perplexity
                : 0,
      production ? 1 : 0,
      at.getTime() - 300_000,
      `${utcDate(at).slice(0, 7)}%`,
      Math.round(ceiling * 1_000_000),
      Math.round((policy?.globalMonthlyUsd ?? 0) * 1_000_000),
      `${utcDate(at).slice(0, 7)}%`,
      Math.round(ceiling * 1_000_000),
      Math.round((policy?.projectMonthlyUsd ?? 0) * 1_000_000),
      `${utcDate(at).slice(0, 7)}%`,
      policy?.globalMonthlyRequests ?? 0,
      `${utcDate(at).slice(0, 7)}%`,
      policy?.projectMonthlyRequests ?? 0,
    )
    .run();
  if (!result.meta.changes) throw new Error('GEO_PROVIDER_BUDGET_BLOCKED');
  return input.operationKey;
}

export async function completeGeoProviderRequests(
  env: CloudflareBindings,
  reservationId: string,
  result: {
    reportedCostUsd: number | null;
    estimatedCostUsd: number | null;
    status: 'completed' | 'uncertain';
  },
) {
  const stagingFreeSearch = getConfig(env).DEPLOYMENT_ENV === 'staging';
  await env.DB.prepare(
    `UPDATE geo_provider_requests SET state=?,reported_cost_usd=CASE WHEN collector='serpapi' THEN NULL ELSE ? END,estimated_cost_usd=CASE WHEN collector='serpapi' THEN CASE WHEN ?=1 AND ?='completed' THEN '0' ELSE estimated_cost_usd END ELSE ? END,
    pricing_version=COALESCE(pricing_version,CASE WHEN collector='serpapi' THEN ? WHEN collector='openai_responses' THEN 'openai-gpt-6-luna-2026-10-12' WHEN collector='anthropic_messages' THEN '${anthropicPricingVersion}' ELSE NULL END)
    WHERE reservation_id=? AND state='started'`,
  )
    .bind(
      result.status,
      result.reportedCostUsd === null ? null : String(result.reportedCostUsd),
      stagingFreeSearch ? 1 : 0,
      result.status,
      result.estimatedCostUsd === null ? null : String(result.estimatedCostUsd),
      stagingFreeSearch ? 'serpapi-free-250-2026-10-12' : 'serpapi-unpriced',
      reservationId,
    )
    .run();
}

export async function completeGeoProcessingRequest(
  env: CloudflareBindings,
  processingId: string,
  cost: number | null,
  uncertain = false,
) {
  await env.DB.prepare(
    "UPDATE geo_provider_requests SET state=?,estimated_cost_usd=?,pricing_version=COALESCE(pricing_version,'clef-2026-10-11') WHERE processing_id=? AND state='started'",
  )
    .bind(uncertain ? 'uncertain' : 'completed', cost === null ? null : String(cost), processingId)
    .run();
}

export function estimateOpenAiCost(
  model: string | null,
  inputTokens: number | null,
  outputTokens: number | null,
): number | null {
  return model?.startsWith('gpt-6-luna') && inputTokens !== null && outputTokens !== null
    ? 0.01 + (inputTokens * 0.1 + outputTokens * 0.5) / 1_000_000
    : null;
}

export async function reconcileGeoProviderCost(
  env: CloudflareBindings,
  operationKey: string,
  reportedCostUsd: number,
) {
  const result = await env.DB.prepare(
    "UPDATE geo_provider_requests SET reported_cost_usd=?,state='completed',pricing_version='operator-invoice-reconciliation' WHERE operation_key=?",
  )
    .bind(String(reportedCostUsd), operationKey)
    .run();
  if (!result.meta.changes) throw new Error('PROVIDER_REQUEST_NOT_FOUND');
}

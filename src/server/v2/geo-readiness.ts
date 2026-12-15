import { getConfig, internalTestUserId } from '../config';
import { geoSurfaces, type GeoEngine, type GeoCollector } from '../../shared/geo';
import { utcDate } from '../../domain/normalization';
import { readProductionCostPolicy } from '../../shared/geo-cost-policy';
const secretReady = (value: unknown) => typeof value === 'string' && value.trim().length > 0;
export function geoCollectorConfigured(env: CloudflareBindings, collector: GeoCollector): boolean {
  switch (collector) {
    case 'anthropic_messages': {
      const config = getConfig(env);
      // Production customers, or the staging owner test. Never local.
      return (
        config.GEO_CLAUDE_ENABLED === 'true' &&
        secretReady(config.ANTHROPIC_API_KEY) &&
        (config.DEPLOYMENT_ENV === 'production' ||
          (config.DEPLOYMENT_ENV === 'staging' && Boolean(internalTestUserId(env))))
      );
    }
    case 'perplexity_api':
      return secretReady(env.PERPLEXITY_API_KEY);
    case 'openai_responses':
      return secretReady(env.OPENAI_API_KEY);
    case 'serpapi':
      return secretReady(env.SERPAPI_API_KEY);
    case 'dataforseo_standard':
      return secretReady(env.DATAFORSEO_LOGIN) && secretReady(env.DATAFORSEO_PASSWORD);
  }
}
/** Claude spends only under an explicit ceiling: the production cost policy, or the staging owner-test caps. */
export function claudeBudgetReady(env: CloudflareBindings): boolean {
  const config = getConfig(env);
  return config.DEPLOYMENT_ENV === 'production'
    ? readProductionCostPolicy(config.GEO_PRODUCTION_COST_POLICY)?.requestCeilingsUsd
        .anthropic_messages !== undefined
    : config.GEO_INTERNAL_TEST_ANTHROPIC_REQUEST_CAP > 0 &&
        config.GEO_INTERNAL_TEST_ANTHROPIC_MAX_COST_USD > 0;
}
export function geoCapabilities(env: CloudflareBindings) {
  const config = getConfig(env);
  const paused =
    config.GEO_SCANS_ENABLED !== 'true' ||
    config.V2_SCANS_ENABLED !== 'true' ||
    config.EXTERNAL_INTEGRATIONS_ENABLED !== 'true';
  const noBudget =
    config.GEO_GLOBAL_DAILY_CALL_CAP <= 0 ||
    config.GEO_PROJECT_DAILY_CALL_CAP <= 0 ||
    config.GEO_PROJECT_MONTHLY_CALL_CAP <= 0 ||
    (config.DEPLOYMENT_ENV === 'staging' &&
      (config.internalTestLimits.observations <= 0 || config.GEO_INTERNAL_TEST_SPEND_CAP_USD <= 0));
  const engines = Object.fromEntries(
    (Object.keys(geoSurfaces) as GeoEngine[]).map((engine) => {
      const collector =
        engine === 'google_aio' || engine === 'bing_copilot'
          ? config.GEO_SERP_COLLECTOR
          : geoSurfaces[engine].collector;
      const enabled = engine !== 'claude_web_search' || config.GEO_CLAUDE_ENABLED === 'true';
      const credentialReady =
        geoCollectorConfigured(env, collector) &&
        (collector !== 'serpapi' || config.GEO_SERPAPI_MONTHLY_REQUEST_CAP > 0);
      const requestLimit = {
        openai_responses: config.internalTestLimits.openai,
        perplexity_api: config.internalTestLimits.perplexity,
        serpapi: config.internalTestLimits.serpapi,
        dataforseo_standard: 0,
        anthropic_messages: config.GEO_INTERNAL_TEST_ANTHROPIC_REQUEST_CAP,
      }[collector];
      const reason = !enabled
        ? 'This engine is not enabled. Saved answers remain available.'
        : collector === 'anthropic_messages' &&
            (config.DEPLOYMENT_ENV === 'production'
              ? !claudeBudgetReady(env)
              : config.GEO_INTERNAL_TEST_ANTHROPIC_MAX_COST_USD <= 0)
          ? 'This engine has no request budget.'
          : paused
            ? 'Monitoring is paused by the operator.'
            : noBudget
              ? 'A positive monitoring budget is required.'
              : config.DEPLOYMENT_ENV === 'staging' && requestLimit <= 0
                ? 'This collector has no owner-test request allowance.'
                : !credentialReady
                  ? 'This collector is not configured. Stored answers remain available.'
                  : null;
      return [
        engine,
        {
          enabled,
          available: reason === null,
          reason,
          collector,
          requestedModel:
            engine === 'openai_web_search'
              ? config.GEO_OPENAI_MODEL
              : engine === 'claude_web_search'
                ? config.GEO_CLAUDE_MODEL
                : null,
          nextStep: reason
            ? paused
              ? 'Ask the operator to enable monitoring after setup.'
              : noBudget
                ? 'Set observation and provider request limits.'
                : 'Configure this collector through environment secrets and verify account access.'
            : 'Ready for capture; account access and output quality still need a live run.',
        },
      ];
    }),
  ) as Record<
    GeoEngine,
    {
      enabled: boolean;
      available: boolean;
      reason: string | null;
      collector: GeoCollector;
      requestedModel: string | null;
      nextStep: string;
    }
  >;
  const classifierReady =
    config.GEO_CLASSIFIER_MODEL === 'jev-1.13.0'
      ? secretReady(env.TYPESAFE_API_KEY)
      : Boolean(env.AI);
  const processingEnabled =
    config.EXTERNAL_INTEGRATIONS_ENABLED === 'true' &&
    config.GEO_PROCESSING_PROJECT_DAILY_CAP > 0 &&
    config.GEO_PROCESSING_GLOBAL_DAILY_CAP > 0;
  const classifierAllowance =
    config.DEPLOYMENT_ENV !== 'staging' || config.internalTestLimits.classifier > 0;
  const classifierAvailable =
    processingEnabled &&
    config.GEO_ANALYSIS_ENABLED === 'true' &&
    classifierReady &&
    classifierAllowance;
  const pageAvailable = processingEnabled && config.GEO_PAGE_CHECKS_ENABLED === 'true';
  return {
    engines,
    classifier: {
      available: classifierAvailable,
      model: config.GEO_CLASSIFIER_MODEL,
      needsReview: true as const,
      reason: classifierAvailable
        ? null
        : !classifierAllowance
          ? 'Classification has no owner-test request allowance. Original answers remain readable.'
          : 'Classification is unavailable or paused. Original answers remain readable.',
    },
    pageChecks: {
      available: pageAvailable,
      reason: pageAvailable ? null : 'Owned page checks are paused or have no processing budget.',
    },
  };
}
export async function geoUsage(env: CloudflareBindings, userId: string, at = new Date()) {
  const date = utcDate(at),
    config = getConfig(env);
  const project = await env.DB.prepare('SELECT id FROM projects WHERE user_id=?')
    .bind(userId)
    .first<{ id: string }>();
  if (!project) throw new Error('PROJECT_NOT_FOUND');
  const [collector, processing, providerRequests] = await Promise.all([
    env.DB.prepare(
      `SELECT COUNT(*) AS attempts,COALESCE(SUM(CASE WHEN usage_date=? THEN 1 ELSE 0 END),0) AS today,COUNT(*) AS month,COALESCE(SUM(CAST(reported_cost AS REAL)),0) AS reportedCostUsd,COALESCE(SUM(CASE WHEN reported_cost IS NULL THEN 1 ELSE 0 END),0) AS unknownCostAttempts FROM provider_call_reservations WHERE project_id=? AND usage_date LIKE ?`,
    )
      .bind(date, project.id, `${date.slice(0, 7)}%`)
      .first<{
        today: number;
        month: number;
        reportedCostUsd: number;
        unknownCostAttempts: number;
        attempts: number;
      }>(),
    env.DB.prepare(
      `SELECT COUNT(*) AS attempts,COALESCE(SUM(CASE WHEN usage_date=? THEN 1 ELSE 0 END),0) AS today,COALESCE(SUM(CAST(estimated_cost_usd AS REAL)),0) AS estimatedCostUsd,COALESCE(SUM(CASE WHEN estimated_cost_usd IS NULL THEN 1 ELSE 0 END),0) AS unknownCostAttempts FROM geo_processing_attempts WHERE project_id=? AND usage_date LIKE ?`,
    )
      .bind(date, project.id, `${date.slice(0, 7)}%`)
      .first<{
        today: number;
        estimatedCostUsd: number;
        unknownCostAttempts: number;
        attempts: number;
      }>(),
    env.DB.prepare(
      `SELECT COUNT(*) AS total,(SELECT COUNT(*) FROM geo_provider_requests WHERE collector='serpapi' AND usage_date LIKE ?) AS serpapi,
      COALESCE(SUM(CAST(reported_cost_usd AS REAL)),0) AS reportedCostUsd,COALESCE(SUM(CAST(estimated_cost_usd AS REAL)),0) AS estimatedCostUsd,
      COALESCE(SUM(CASE WHEN reported_cost_usd IS NULL AND estimated_cost_usd IS NULL THEN 1 ELSE 0 END),0) AS unknownCostRequests,
      COALESCE(SUM(max(CAST(reserved_cost_usd AS REAL),COALESCE(CAST(reported_cost_usd AS REAL),0),COALESCE(CAST(estimated_cost_usd AS REAL),0))),0) AS reservedCostUsd
      FROM geo_provider_requests WHERE project_id=?`,
    )
      .bind(`${date.slice(0, 7)}%`, project.id)
      .first<{
        total: number;
        serpapi: number;
        reportedCostUsd: number;
        estimatedCostUsd: number;
        unknownCostRequests: number;
        reservedCostUsd: number;
      }>(),
  ]);
  return {
    collectors: collector ?? {
      today: 0,
      month: 0,
      reportedCostUsd: 0,
      unknownCostAttempts: 0,
      attempts: 0,
    },
    processing: processing ?? {
      today: 0,
      estimatedCostUsd: 0,
      unknownCostAttempts: 0,
      attempts: 0,
    },
    limits: {
      collectorDaily: config.GEO_PROJECT_DAILY_CALL_CAP,
      collectorMonthly: config.GEO_PROJECT_MONTHLY_CALL_CAP,
      processingDaily: config.GEO_PROCESSING_PROJECT_DAILY_CAP,
    },
    classifierModel: config.GEO_CLASSIFIER_MODEL,
    providerRequests: {
      ...providerRequests,
      cumulativeLimits: config.DEPLOYMENT_ENV === 'staging' ? config.internalTestLimits : null,
      spendCapUsd: config.GEO_INTERNAL_TEST_SPEND_CAP_USD,
      serpapiMonthlyCap: config.GEO_SERPAPI_MONTHLY_REQUEST_CAP,
    },
  };
}

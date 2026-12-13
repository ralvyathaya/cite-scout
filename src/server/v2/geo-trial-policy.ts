import { geoTrialEngine } from '../../shared/geo-trial';
import { readProductionCostPolicy } from '../../shared/geo-cost-policy';
import { getConfig, internalTestUserId } from '../config';

export function geoTrialConfigured(env: CloudflareBindings, at = new Date()): boolean {
  const config = getConfig(env);
  const policy = readProductionCostPolicy(config.GEO_PRODUCTION_COST_POLICY);
  // The trial admits only Workers AI classifiers with an existing token-based cost estimate.
  return (
    config.GEO_TRIAL_ENABLED === 'true' &&
    config.GEO_SCANS_ENABLED === 'true' &&
    config.GEO_ANALYSIS_ENABLED === 'true' &&
    config.V2_SCANS_ENABLED === 'true' &&
    config.EXTERNAL_INTEGRATIONS_ENABLED === 'true' &&
    config.GEO_TRIAL_DAILY_BUDGET_USD > 0 &&
    (config.GEO_TRIAL_KEY?.length ?? 0) >= 32 &&
    config.GEO_PROJECT_DAILY_CALL_CAP >= 3 &&
    config.GEO_PROJECT_MONTHLY_CALL_CAP >= 6 &&
    config.GEO_GLOBAL_DAILY_CALL_CAP >= 3 &&
    config.GEO_PROCESSING_PROJECT_DAILY_CAP >= 3 &&
    config.GEO_PROCESSING_GLOBAL_DAILY_CAP >= 3 &&
    typeof env.DATAFORSEO_LOGIN === 'string' &&
    env.DATAFORSEO_LOGIN.trim().length > 0 &&
    typeof env.DATAFORSEO_PASSWORD === 'string' &&
    env.DATAFORSEO_PASSWORD.trim().length > 0 &&
    config.GEO_CLASSIFIER_MODEL !== 'jev-1.13.0' &&
    Boolean(env.AI) &&
    (policy?.requestCeilingsUsd.dataforseo_standard ?? 0) >= 0.0024 &&
    (policy?.requestCeilingsUsd.workers_ai ?? 0) > 0 &&
    (config.DEPLOYMENT_ENV !== 'staging' ||
      (Boolean(internalTestUserId(env, at)) &&
        config.GEO_INTERNAL_TEST_SPEND_CAP_USD > 0 &&
        config.internalTestLimits.observations >= 3 &&
        config.internalTestLimits.classifier >= 3))
  );
}

// All expressions are supplied by callers using literal column references. The same
// predicate runs at queue assignment and spend admission so stop/pause takes effect
// even after a worker selected an item but before it reserves a provider request.
export function geoTrialForRunSql(
  env: CloudflareBindings,
  at: Date,
  run: string,
  engine: string,
  { requireEnabled = true } = {},
) {
  if (requireEnabled && !geoTrialConfigured(env, at)) return 'NULL';
  const owner = getConfig(env).DEPLOYMENT_ENV === 'staging' ? internalTestUserId(env, at) : null;
  if (requireEnabled && getConfig(env).DEPLOYMENT_ENV === 'staging' && !owner) return 'NULL';
  return `(SELECT t.id FROM geo_trials t
    WHERE t.project_id=p.id AND t.stopped_at IS NULL AND t.expires_at>${String(at.getTime())}
    AND ${engine}='${geoTrialEngine}' AND ${run} IN (t.baseline_run_id,t.follow_up_run_id)
    ${requireEnabled && owner ? `AND p.user_id='${owner}'` : ''}
    LIMIT 1)`;
}

export function geoTrialForObservationSql(env: CloudflareBindings, at: Date, observation: string) {
  return `(SELECT ${geoTrialForRunSql(env, at, 'o.run_id', 'o.engine')}
    FROM geo_observations o WHERE o.id=${observation} AND o.project_id=p.id)`;
}

import {
  geoHash,
  geoPayloadHash,
  geoRunRequestSchema,
  geoSettingsSchema,
  geoPromptSetSchema,
  geoSurfaces,
  geoCollectorPolicy,
  geoRoundFit,
  defaultGeoEngines,
  type GeoAllowance,
  type GeoSchedule,
  type GeoCapture,
  type GeoEngine,
  type GeoItemStatus,
  type GeoObservation,
  type GeoObservationPage,
  type GeoPromptSet,
  type GeoPromptSetInput,
  type GeoRequestContext,
  type GeoRun,
  type GeoRunHistory,
  type GeoRunItem,
  type GeoRunRequest,
  type GeoSettings,
  type GeoSettingsInput,
} from '../../shared/geo';
import { z } from 'zod';
import { normalizeText } from '../../domain/normalization';
import type { ProjectPromptInput } from '../../shared/onboarding';
import { getMarket, marketId } from '../../shared/markets';
import { getConfig, globalCollectorCallCap, internalTestUserId } from '../config';
import { paidProjectSql, planLimitSql, customerSlotReservationSql } from '../scan-policy';
import { marketLimit, monthlyCheckLimit, publicPlans } from '../../shared/plans';
import { readProductionCostPolicy } from '../../shared/geo-cost-policy';
import { geoTrialConfigured, geoTrialForRunSql } from './geo-trial-policy';
import { userPlan } from './read-model';
import { utcDate } from '../../domain/normalization';
import { claudeBudgetReady, geoCollectorConfigured } from './geo-readiness';
import { redactProviderData } from '../../integrations/provider-redaction';

const COOLDOWN = 300_000;
export function geoAccessSql(env: CloudflareBindings, at: Date): string {
  const owner = internalTestUserId(env, at);
  const paid = `(${paidProjectSql(env, 'geo')} AND (SELECT count(*) FROM prompts q WHERE q.project_id=p.id AND q.enabled=1 AND q.archived_at IS NULL)<=${planLimitSql(env, 'promptLimit')})`;
  if (getConfig(env).DEPLOYMENT_ENV === 'staging')
    return `(${paid} AND 0=1${owner ? ` OR p.user_id='${owner}'` : ''})`;
  // Owner IDs are restricted to alphanumeric, underscore and hyphen by getConfig.
  return owner ? `(${paid} OR p.user_id='${owner}')` : paid;
}
const publicEngines = publicPlans[0].engines.map((engine) => `'${engine}'`).join(',');
const ownerTest = (env: CloudflareBindings, userId: string, at: Date) =>
  internalTestUserId(env, at) === userId;
const paidGate = (env: CloudflareBindings, at: Date) =>
  `${geoAccessSql(env, at)} AND NOT EXISTS(SELECT 1 FROM pilot_enrollments e WHERE e.user_id=p.user_id AND e.paid_starts_at>?)`;
const sql = (env: CloudflareBindings, query: string, ...params: unknown[]) =>
  env.DB.prepare(query).bind(...params);
const iso = (at: number | null) => (at === null ? null : new Date(at).toISOString());

interface ProjectRow {
  id: string;
  user_id: string;
  brand_name: string;
  canonical_domain: string;
  context_version: number;
  updated_at: number;
}
interface PromptRow {
  id: string;
  text: string;
  updated_at: number;
  market_id: string | null;
}
interface SettingsRow {
  project_id: string;
  engines_json: string;
  daily_enabled: number;
  language_code: string;
  location_code: number;
  device: 'desktop' | 'mobile';
  revision: number;
}
export interface GeoItemRow {
  id: string;
  run_id: string;
  project_id: string;
  prompt_id: string;
  prompt_version_id: string;
  engine: GeoEngine;
  status: GeoItemStatus;
  context_json: string;
  reservation_id: string;
  provider_task_id: string | null;
  attempts_used: number;
  due_at: number;
  lease_token: string | null;
  lease_until: number | null;
  submitted_at: number | null;
  terminal_reason: string | null;
  created_at: number;
}

export async function projectFor(env: CloudflareBindings, userId: string): Promise<ProjectRow> {
  const project = await sql(
    env,
    'SELECT * FROM projects WHERE user_id=?',
    userId,
  ).first<ProjectRow>();
  if (!project) throw new Error('PROJECT_NOT_FOUND');
  return project;
}
async function hasPaidAccess(env: CloudflareBindings, userId: string, at: Date) {
  return Boolean(
    await sql(
      env,
      `SELECT p.id FROM projects p WHERE p.user_id=? AND ${geoAccessSql(env, at)}`,
      userId,
      at.getTime(),
    ).first(),
  );
}
async function paidStartPending(env: CloudflareBindings, userId: string, at: Date) {
  return Boolean(
    await sql(
      env,
      'SELECT user_id FROM pilot_enrollments WHERE user_id=? AND paid_starts_at>?',
      userId,
      at.getTime(),
    ).first(),
  );
}

export async function readGeoSettings(
  env: CloudflareBindings,
  userId: string,
): Promise<GeoSettings> {
  const project = await projectFor(env, userId);
  const row = await sql(
    env,
    'SELECT * FROM geo_settings WHERE project_id=?',
    project.id,
  ).first<SettingsRow>();
  if (!row)
    return {
      projectId: project.id,
      // Claude is opt-in: the default is the plan's other engines, so one round fits the daily checks.
      engines: defaultGeoEngines((await userPlan(env, userId))?.engines ?? publicPlans[0].engines),
      dailyEnabled: false,
      languageCode: 'en',
      locationCode: 2840,
      device: 'desktop',
      revision: 0,
      configured: false,
    };
  return {
    projectId: project.id,
    engines: geoSettingsSchema.shape.engines.parse(JSON.parse(row.engines_json)),
    dailyEnabled: row.daily_enabled === 1,
    languageCode: row.language_code,
    locationCode: row.location_code,
    device: row.device,
    revision: row.revision,
    configured: true,
  };
}

export async function saveGeoSettings(
  env: CloudflareBindings,
  userId: string,
  value: GeoSettingsInput,
  at = new Date(),
) {
  const input = geoSettingsSchema.parse(value),
    project = await projectFor(env, userId);
  const plan = await userPlan(env, userId);
  const owner = ownerTest(env, userId, at);
  if (!owner && plan && input.engines.some((engine) => !plan.engines.includes(engine)))
    throw new Error('ENGINE_NOT_IN_PLAN');
  if (
    input.engines.includes('claude_web_search') &&
    // Same gate as startGeoRun: flag, key and a budget ceiling. Opting in needs all three.
    (!geoCollectorConfigured(env, 'anthropic_messages') || !claudeBudgetReady(env))
  ) {
    const existing = await readGeoSettings(env, userId);
    if (!existing.engines.includes('claude_web_search') || input.dailyEnabled)
      throw new Error('GEO_CLAUDE_DISABLED');
  }
  // After the Claude gate, so a Claude opt-in while Claude is off still reports GEO_CLAUDE_DISABLED.
  if (!owner && !plan) {
    // No plan: keep or drop engines freely, but add none beyond what is saved or the default set.
    const allowed = new Set<string>([
      ...(await readGeoSettings(env, userId)).engines,
      ...defaultGeoEngines(publicPlans[0].engines),
    ]);
    if (input.engines.some((engine) => !allowed.has(engine))) throw new Error('ENGINE_NOT_IN_PLAN');
  }
  if (input.dailyEnabled && !(await hasPaidAccess(env, userId, at)))
    throw new Error('PAID_ACCESS_REQUIRED');
  await sql(
    env,
    `INSERT INTO geo_settings
    (project_id,engines_json,daily_enabled,language_code,location_code,device,revision,updated_at)
    SELECT ?,?,?,?,?,?,1,? WHERE EXISTS(SELECT 1 FROM projects WHERE id=? AND user_id=?)
    ON CONFLICT(project_id) DO UPDATE SET engines_json=excluded.engines_json,
    daily_enabled=excluded.daily_enabled,language_code=excluded.language_code,
    location_code=excluded.location_code,device=excluded.device,
    revision=geo_settings.revision+1,updated_at=excluded.updated_at
    WHERE geo_settings.engines_json<>excluded.engines_json OR geo_settings.daily_enabled<>excluded.daily_enabled
    OR geo_settings.language_code<>excluded.language_code OR geo_settings.location_code<>excluded.location_code
    OR geo_settings.device<>excluded.device`,
    project.id,
    JSON.stringify([...input.engines].sort()),
    input.dailyEnabled ? 1 : 0,
    input.languageCode,
    input.locationCode,
    input.device,
    at.getTime(),
    project.id,
    userId,
  ).run();
  await reconcileGeoItems(env, at);
  return readGeoSettings(env, userId);
}

export async function readGeoPromptSets(
  env: CloudflareBindings,
  userId: string,
): Promise<GeoPromptSet[]> {
  const project = await projectFor(env, userId);
  const rows = await sql(
    env,
    'SELECT * FROM geo_prompt_sets WHERE project_id=? ORDER BY name,id',
    project.id,
  ).all<{ id: string; name: string; prompt_ids_json: string; updated_at: number }>();
  return rows.results.map((row) => ({
    id: row.id,
    name: row.name,
    promptIds: JSON.parse(row.prompt_ids_json) as string[],
    updatedAt: new Date(row.updated_at).toISOString(),
  }));
}

export async function selectedPrompts(
  env: CloudflareBindings,
  projectId: string,
  promptIds?: string[],
) {
  const rows = await sql(
    env,
    `SELECT id,text,updated_at,market_id FROM prompts
    WHERE project_id=? AND enabled=1 AND archived_at IS NULL
    AND (market_id IS NULL OR market_id IN (SELECT id FROM project_markets WHERE enabled=1)) ORDER BY id`,
    projectId,
  ).all<PromptRow>();
  const selected = promptIds
    ? rows.results.filter((row) => promptIds.includes(row.id))
    : rows.results;
  if (
    !selected.length ||
    selected.length > 30 ||
    (promptIds && selected.length !== promptIds.length)
  )
    throw new Error('INVALID_PROMPT_SELECTION');
  return selected;
}
const promptVersionId = (prompt: PromptRow) => geoHash([prompt.id, prompt.text]);
const versionStatement = (
  env: CloudflareBindings,
  projectId: string,
  prompt: PromptRow,
  id: string,
  at: Date,
) =>
  sql(
    env,
    `INSERT OR IGNORE INTO geo_prompt_versions(id,project_id,prompt_id,text,created_at)
    SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM prompts WHERE id=? AND project_id=?)`,
    id,
    projectId,
    prompt.id,
    prompt.text,
    at.getTime(),
    prompt.id,
    projectId,
  );

export async function saveGeoPromptSet(
  env: CloudflareBindings,
  userId: string,
  value: GeoPromptSetInput,
  at = new Date(),
) {
  const input = geoPromptSetSchema.parse(value),
    project = await projectFor(env, userId);
  const prompts = await selectedPrompts(env, project.id, input.promptIds);
  const versioned = await Promise.all(
    prompts.map(async (prompt) => ({ prompt, versionId: await promptVersionId(prompt) })),
  );
  if (
    input.id &&
    !(await sql(
      env,
      'SELECT id FROM geo_prompt_sets WHERE id=? AND project_id=?',
      input.id,
      project.id,
    ).first())
  )
    throw new Error('PROMPT_SET_NOT_FOUND');
  const id = input.id ?? crypto.randomUUID();
  await env.DB.batch([
    ...versioned.map(({ prompt, versionId }) =>
      versionStatement(env, project.id, prompt, versionId, at),
    ),
    sql(
      env,
      `INSERT INTO geo_prompt_sets(id,project_id,name,prompt_ids_json,prompt_version_ids_json,updated_at)
      SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM projects WHERE id=? AND user_id=?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,prompt_ids_json=excluded.prompt_ids_json,
      prompt_version_ids_json=excluded.prompt_version_ids_json,updated_at=excluded.updated_at
      WHERE geo_prompt_sets.project_id=excluded.project_id`,
      id,
      project.id,
      input.name,
      JSON.stringify(prompts.map((prompt) => prompt.id)),
      JSON.stringify(versioned.map(({ versionId }) => versionId)),
      at.getTime(),
      project.id,
      userId,
    ),
  ]);
  const saved = (await readGeoPromptSets(env, userId)).find((set) => set.id === id);
  if (!saved) throw new Error('PROMPT_SET_NOT_FOUND');
  return saved;
}

export async function deleteGeoPromptSet(env: CloudflareBindings, userId: string, id: string) {
  const project = await projectFor(env, userId);
  const result = await sql(
    env,
    'DELETE FROM geo_prompt_sets WHERE id=? AND project_id=?',
    id,
    project.id,
  ).run();
  if (!result.meta.changes) throw new Error('PROMPT_SET_NOT_FOUND');
}

export async function geoAllowance(
  env: CloudflareBindings,
  userId: string,
  at = new Date(),
): Promise<GeoAllowance> {
  const project = await projectFor(env, userId),
    config = getConfig(env);
  const plan = await userPlan(env, userId),
    internal = ownerTest(env, userId, at);
  const date = utcDate(at),
    month = `${date.slice(0, 7)}%`;
  const counts = await sql(
    env,
    `SELECT
    (SELECT count(*) FROM provider_call_reservations v WHERE project_id=? AND usage_date=? AND ${internal ? '1=1' : customerSlotReservationSql()}) AS today,
    (SELECT count(*) FROM provider_call_reservations v WHERE project_id=? AND usage_date LIKE ? AND ${internal ? '1=1' : customerSlotReservationSql()}) AS month,
    (SELECT count(*) FROM provider_call_reservations WHERE usage_date=?) AS globalToday,
    (SELECT count(*) FROM provider_call_reservations) AS testTotal`,
    project.id,
    date,
    project.id,
    month,
    date,
  ).first<{ today: number; month: number; globalToday: number; testTotal: number }>();
  const limits = {
    projectDaily: Math.min(
      config.GEO_PROJECT_DAILY_CALL_CAP,
      !internal && plan ? plan.dailyChecks : Infinity,
    ),
    projectMonthly: Math.min(
      config.GEO_PROJECT_MONTHLY_CALL_CAP,
      !internal && plan ? monthlyCheckLimit(plan, at) : Infinity,
    ),
    globalDaily: globalCollectorCallCap(env),
  };
  const count = {
    today: counts?.today ?? 0,
    month: counts?.month ?? 0,
    globalToday: counts?.globalToday ?? 0,
  };
  let reason: string | null = null;
  const active = await sql(
    env,
    'SELECT count(*) AS n FROM prompts WHERE project_id=? AND enabled=1 AND archived_at IS NULL',
    project.id,
  ).first<number>('n');
  if (
    config.GEO_SCANS_ENABLED !== 'true' ||
    config.EXTERNAL_INTEGRATIONS_ENABLED !== 'true' ||
    config.V2_SCANS_ENABLED !== 'true'
  )
    reason = 'GEO_SCANS_DISABLED';
  else if (
    !internal &&
    plan &&
    plan.id !== 'legacy_perplexity' &&
    Number(active) > plan.promptLimit
  )
    reason = 'QUESTION_LIMIT';
  else if (!(await hasPaidAccess(env, userId, at))) reason = 'PAID_ACCESS_REQUIRED';
  else if (await paidStartPending(env, userId, at)) reason = 'PAID_STARTS_NEXT_UTC_DAY';
  else if (Object.values(limits).some((limit) => limit <= 0)) reason = 'GEO_BUDGET_REQUIRED';
  else if (
    config.DEPLOYMENT_ENV === 'production' &&
    !readProductionCostPolicy(config.GEO_PRODUCTION_COST_POLICY)
  )
    reason = 'GEO_PRODUCTION_COST_POLICY_REQUIRED';
  else if (
    count.today >= limits.projectDaily ||
    count.month >= limits.projectMonthly ||
    count.globalToday >= limits.globalDaily ||
    (config.DEPLOYMENT_ENV === 'staging' &&
      (counts?.testTotal ?? 0) >= config.internalTestLimits.observations)
  )
    reason = 'GEO_QUOTA_EXCEEDED';
  return { ...count, limits, enabled: reason === null, reason, cooldownSeconds: 300 };
}

/** What the daily round needs against today's allowance, using the same pairs the scheduler admits. */
export async function geoSchedule(
  env: CloudflareBindings,
  userId: string,
  allowance: GeoAllowance,
  at = new Date(),
): Promise<GeoSchedule> {
  const project = await projectFor(env, userId),
    settings = await readGeoSettings(env, userId),
    plan = await userPlan(env, userId),
    internal = ownerTest(env, userId, at);
  // Same engines startGeoRun reserves for a scheduled round: saved settings inside the plan.
  // saveGeoSettings refuses engines outside the plan and daily Claude while Claude is off;
  // whether an engine can run right now is geoCapabilities, which the client already reads.
  const engines = settings.configured
    ? settings.engines.filter(
        (engine) => internal || Boolean(plan?.engines.some((item) => item === engine)),
      )
    : [];
  const prompts = (
    await sql(
      env,
      'SELECT id FROM prompts WHERE project_id=? AND enabled=1 AND archived_at IS NULL',
      project.id,
    ).all<{ id: string }>()
  ).results;
  const used = (
    await sql(
      env,
      `SELECT v.prompt_id,v.provider FROM provider_call_reservations v WHERE v.project_id=? AND v.usage_date=? AND ${internal ? '1=1' : customerSlotReservationSql()}`,
      project.id,
      utcDate(at),
    ).all<{ prompt_id: string | null; provider: string }>()
  ).results;
  const checksPerRound = prompts.length * engines.length;
  const pendingToday = internal
    ? checksPerRound
    : prompts.reduce(
        (sum, prompt) =>
          sum +
          engines.filter(
            (engine) =>
              !used.some((pair) => pair.prompt_id === prompt.id && pair.provider === engine),
          ).length,
        0,
      );
  return {
    activePrompts: prompts.length,
    engines,
    checksPerRound,
    pendingToday,
    remainingToday: Math.max(0, allowance.limits.projectDaily - allowance.today),
    fit: geoRoundFit(checksPerRound, pendingToday, allowance.limits.projectDaily, allowance.today),
  };
}

function itemView(row: GeoItemRow): GeoRunItem {
  return {
    id: row.id,
    runId: row.run_id,
    promptId: row.prompt_id,
    engine: row.engine,
    status: row.status,
    context: JSON.parse(row.context_json) as GeoRequestContext,
    reservationId: row.reservation_id,
    providerTaskId: row.provider_task_id,
    attemptsUsed: row.attempts_used,
    dueAt: new Date(row.due_at).toISOString(),
    terminalReason: row.terminal_reason,
  };
}
export async function readGeoRun(
  env: CloudflareBindings,
  userId: string,
  runId: string,
): Promise<GeoRun> {
  const run = await sql(
    env,
    `SELECT r.* FROM scan_runs r JOIN projects p ON p.id=r.project_id
    JOIN geo_run_snapshots g ON g.run_id=r.id WHERE r.id=? AND p.user_id=?`,
    runId,
    userId,
  ).first<{
    id: string;
    trigger_type: 'manual' | 'scheduled';
    status: string;
    created_at: number;
    completed_at: number | null;
  }>();
  if (!run) throw new Error('GEO_RUN_NOT_FOUND');
  const items = await sql(
    env,
    'SELECT * FROM geo_run_items WHERE run_id=? ORDER BY prompt_id,engine',
    runId,
  ).all<GeoItemRow>();
  return {
    id: run.id,
    trigger: run.trigger_type,
    status: run.status,
    createdAt: new Date(run.created_at).toISOString(),
    completedAt: iso(run.completed_at),
    items: items.results.map(itemView),
  };
}

export async function readGeoRunHistory(
  env: CloudflareBindings,
  userId: string,
): Promise<GeoRunHistory> {
  const project = await projectFor(env, userId);
  const runs = await sql(
    env,
    `SELECT r.id,r.trigger_type,r.status,r.created_at,r.completed_at,
    (SELECT count(*) FROM geo_run_items WHERE run_id=r.id AND status='succeeded') AS successful_count,
    (SELECT count(*) FROM geo_run_items WHERE run_id=r.id) AS total_count
    FROM scan_runs r JOIN geo_run_snapshots g ON g.run_id=r.id
    WHERE r.project_id=? ORDER BY r.created_at DESC,r.id DESC LIMIT 10`,
    project.id,
  ).all<{
    id: string;
    trigger_type: 'manual' | 'scheduled';
    status: string;
    created_at: number;
    completed_at: number | null;
    successful_count: number;
    total_count: number;
  }>();
  const outcomes = await sql(
    env,
    `SELECT * FROM geo_daily_outcomes WHERE project_id=?
    ORDER BY usage_date DESC LIMIT 7`,
    project.id,
  ).all<{
    usage_date: string;
    status: 'admitted' | 'skipped';
    reason: string | null;
    run_id: string | null;
    first_attempt_at: number;
    last_attempt_at: number;
  }>();
  return {
    runs: runs.results.map((run) => ({
      id: run.id,
      trigger: run.trigger_type,
      status: run.status,
      createdAt: new Date(run.created_at).toISOString(),
      completedAt: iso(run.completed_at),
      successfulCount: run.successful_count,
      totalCount: run.total_count,
    })),
    dailyOutcomes: outcomes.results.map((outcome) => ({
      date: outcome.usage_date,
      status: outcome.status,
      reason: outcome.reason,
      runId: outcome.run_id,
      firstAttemptAt: new Date(outcome.first_attempt_at).toISOString(),
      lastAttemptAt: new Date(outcome.last_attempt_at).toISOString(),
    })),
  };
}

export async function currentContexts(
  env: CloudflareBindings,
  project: ProjectRow,
  settings: GeoSettings,
  prompts: PromptRow[],
  engines: GeoEngine[],
) {
  const config = getConfig(env);
  const competitors = (
    await sql(
      env,
      'SELECT id,name,canonical_domain AS domain FROM competitors WHERE project_id=? AND archived_at IS NULL ORDER BY id',
      project.id,
    ).all<GeoRequestContext['competitors'][number]>()
  ).results;
  const marketRows = (
    await sql(
      env,
      'SELECT id,country,language,location_code FROM project_markets WHERE project_id=? AND enabled=1',
      project.id,
    ).all<{ id: string; country: string; language: string; location_code: number | null }>()
  ).results;
  /** A prompt scans in its own market (country + language). No market: project settings. */
  const localeFor = (prompt: PromptRow) => {
    const row = marketRows.find((r) => r.id === prompt.market_id);
    const locationCode =
      row && (row.location_code ?? getMarket(marketId(row.country, row.language))?.locationCode);
    return row && locationCode
      ? { languageCode: row.language, locationCode }
      : { languageCode: settings.languageCode, locationCode: settings.locationCode };
  };
  const versioned = await Promise.all(
    prompts.map(async (prompt) => ({ prompt, versionId: await promptVersionId(prompt) })),
  );
  const contexts: GeoRequestContext[] = versioned.flatMap(({ prompt, versionId }) =>
    engines.map((engine) => ({
      schemaVersion: 'geo-context-1',
      projectId: project.id,
      contextVersion: project.context_version,
      settingsRevision: settings.revision,
      promptId: prompt.id,
      promptVersionId: versionId,
      promptText: prompt.text,
      engine,
      surface: geoSurfaces[engine].surface,
      collector:
        engine === 'google_aio' || engine === 'bing_copilot'
          ? config.GEO_SERP_COLLECTOR
          : geoSurfaces[engine].collector,
      ...geoCollectorPolicy(engine, config.GEO_SERP_COLLECTOR),
      ...(engine === 'openai_web_search'
        ? { requestedModel: config.GEO_OPENAI_MODEL }
        : engine === 'claude_web_search'
          ? { requestedModel: config.GEO_CLAUDE_MODEL }
          : {}),
      ...localeFor(prompt),
      device: settings.device,
      forceWebSearch: engine === 'chatgpt_search' || engine === 'openai_web_search',
      brand: { id: project.id, name: project.brand_name, domain: project.canonical_domain },
      competitors,
      instructionVersion: 'neutral-research-1',
    })),
  );
  return { versioned, contexts };
}

export function geoRunWrites(
  env: CloudflareBindings,
  {
    runId,
    projectId,
    userId,
    requestId,
    payloadHash,
    snapshotHash,
    contexts,
    settingsRevision,
    versioned,
    at,
  }: {
    runId: string;
    projectId: string;
    userId: string;
    requestId: string;
    payloadHash: string;
    snapshotHash: string;
    contexts: GeoRequestContext[];
    settingsRevision: number;
    versioned: { prompt: PromptRow; versionId: string }[];
    at: Date;
  },
) {
  const date = utcDate(at),
    now = at.getTime(),
    contextsJson = JSON.stringify(contexts);
  const items = contexts.map((context) => ({
    context,
    itemId: crypto.randomUUID(),
    reservationId: crypto.randomUUID(),
  }));
  const itemsJson = JSON.stringify(items);
  return [
    sql(
      env,
      `INSERT OR IGNORE INTO geo_run_snapshots(run_id,project_id,request_id,payload_hash,snapshot_hash,context_json,settings_revision)
      SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM scan_runs WHERE id=?)`,
      runId,
      projectId,
      requestId,
      payloadHash,
      snapshotHash,
      contextsJson,
      settingsRevision,
      runId,
    ),
    sql(
      env,
      `INSERT OR IGNORE INTO geo_prompt_versions(id,project_id,prompt_id,text,created_at)
      SELECT json_extract(value,'$.versionId'),?,json_extract(value,'$.prompt.id'),json_extract(value,'$.prompt.text'),?
      FROM json_each(?) WHERE EXISTS(SELECT 1 FROM scan_runs WHERE id=?)`,
      projectId,
      now,
      JSON.stringify(versioned),
      runId,
    ),
    sql(
      env,
      `INSERT INTO provider_call_reservations
      (id,idempotency_key,user_id,project_id,prompt_id,scan_run_id,provider,usage_date,status,reserved_at,item_id,request_context_json)
      SELECT json_extract(value,'$.reservationId'),'geo:'||json_extract(value,'$.itemId')||':1',?,?,
      json_extract(value,'$.context.promptId'),?,json_extract(value,'$.context.engine'),?,'reserved',?,
      json_extract(value,'$.itemId'),json_extract(value,'$.context') FROM json_each(?)
      WHERE EXISTS(SELECT 1 FROM scan_runs WHERE id=?)`,
      userId,
      projectId,
      runId,
      date,
      now,
      itemsJson,
      runId,
    ),
    sql(
      env,
      `INSERT INTO geo_run_items
      (id,run_id,project_id,prompt_id,prompt_version_id,engine,status,context_json,reservation_id,due_at,created_at)
      SELECT json_extract(value,'$.itemId'),?,?,json_extract(value,'$.context.promptId'),
      json_extract(value,'$.context.promptVersionId'),json_extract(value,'$.context.engine'),'pending',
      json_extract(value,'$.context'),json_extract(value,'$.reservationId'),?,? FROM json_each(?)
      WHERE EXISTS(SELECT 1 FROM scan_runs WHERE id=?)`,
      runId,
      projectId,
      now,
      now,
      itemsJson,
      runId,
    ),
  ];
}

export async function readCurrentGeoContexts(
  env: CloudflareBindings,
  userId: string,
  pairs: { promptId: string; engine: GeoEngine }[],
): Promise<GeoRequestContext[]> {
  const project = await projectFor(env, userId),
    settings = await readGeoSettings(env, userId);
  if (!settings.configured) throw new Error('GEO_CONFIGURATION_REQUIRED');
  const engines = [...new Set(pairs.map((pair) => pair.engine))];
  if (engines.some((engine) => !settings.engines.includes(engine)))
    throw new Error('ENGINE_NOT_SELECTED');
  const prompts = await selectedPrompts(env, project.id, [
    ...new Set(pairs.map((pair) => pair.promptId)),
  ]);
  const { contexts } = await currentContexts(env, project, settings, prompts, engines);
  return pairs.map((pair) => {
    const context = contexts.find(
      (context) => context.promptId === pair.promptId && context.engine === pair.engine,
    );
    if (!context) throw new Error('INVALID_PROMPT_SELECTION');
    return context;
  });
}

export async function startGeoRun(
  env: CloudflareBindings,
  userId: string,
  value: GeoRunRequest,
  at = new Date(),
  trigger: 'manual' | 'scheduled' = 'manual',
): Promise<GeoRun> {
  const input = geoRunRequestSchema.parse(value),
    project = await projectFor(env, userId),
    config = getConfig(env);
  const payloadHash = await geoPayloadHash(input);
  const existing = await sql(
    env,
    'SELECT run_id,payload_hash FROM geo_run_snapshots WHERE project_id=? AND request_id=?',
    project.id,
    input.requestId,
  ).first<{ run_id: string; payload_hash: string }>();
  if (existing) {
    if (existing.payload_hash !== payloadHash) throw new Error('IDEMPOTENCY_CONFLICT');
    return readGeoRun(env, userId, existing.run_id);
  }
  const allowance = await geoAllowance(env, userId, at);
  if (allowance.reason) throw new Error(allowance.reason);
  const settings = await readGeoSettings(env, userId);
  if (!settings.configured) throw new Error('GEO_CONFIGURATION_REQUIRED');
  if (trigger === 'scheduled' && !settings.dailyEnabled) throw new Error('GEO_DAILY_DISABLED');
  const prompts = await selectedPrompts(env, project.id, input.promptIds);
  const engines = [...(input.engines ?? settings.engines)].sort();
  const plan = await userPlan(env, userId),
    internal = ownerTest(env, userId, at);
  if (!internal && (!plan || engines.some((engine) => !plan.engines.includes(engine))))
    throw new Error('ENGINE_NOT_IN_PLAN');
  if (engines.some((engine) => !settings.engines.includes(engine)))
    throw new Error('ENGINE_NOT_SELECTED');
  if (
    engines.includes('claude_web_search') &&
    (!geoCollectorConfigured(env, 'anthropic_messages') || !claudeBudgetReady(env))
  )
    throw new Error('GEO_CLAUDE_DISABLED');
  const { versioned, contexts: selectedContexts } = await currentContexts(
    env,
    project,
    settings,
    prompts,
    engines,
  );
  let contexts = selectedContexts;
  const scopeHash = await geoHash(contexts);
  const intent =
    trigger === 'scheduled'
      ? `geo:daily:${project.id}:${utcDate(at)}:${scopeHash}`
      : `geo:manual:${project.id}:${input.requestId}`;
  if (trigger === 'scheduled') {
    const daily = await sql(env, 'SELECT id FROM scan_runs WHERE intent_key=?', intent).first<{
      id: string;
    }>();
    if (daily) return readGeoRun(env, userId, daily.id);
    if (!internal) {
      const used = await sql(
        env,
        `SELECT v.prompt_id,v.provider FROM provider_call_reservations v WHERE v.project_id=? AND v.usage_date=? AND ${customerSlotReservationSql()}`,
        project.id,
        utcDate(at),
      ).all<{ prompt_id: string; provider: string }>();
      contexts = contexts.filter(
        (context) =>
          !used.results.some(
            (pair) => pair.prompt_id === context.promptId && pair.provider === context.engine,
          ),
      );
      if (!contexts.length) throw new Error('GEO_DAILY_PAIR_LIMIT');
    }
  }
  const snapshotHash = contexts === selectedContexts ? scopeHash : await geoHash(contexts);
  const runId = crypto.randomUUID(),
    date = utcDate(at),
    month = `${date.slice(0, 7)}%`,
    now = at.getTime();
  const contextsJson = JSON.stringify(contexts);
  const params: unknown[] = [
    runId,
    project.id,
    trigger,
    date,
    intent,
    project.context_version,
    now,
    now,
    project.id,
    userId,
    project.context_version,
    project.updated_at,
    now,
    now,
    settings.revision,
    JSON.stringify(prompts),
    project.id,
    project.id,
    date,
    contexts.length,
    allowance.limits.projectDaily,
    project.id,
    month,
    contexts.length,
    allowance.limits.projectMonthly,
    date,
    contexts.length,
    allowance.limits.globalDaily,
    config.DEPLOYMENT_ENV === 'staging' ? 1 : 0,
    contexts.length,
    config.internalTestLimits.observations,
    contextsJson,
    contextsJson,
    now - COOLDOWN,
    now,
  ];
  const claim = sql(
    env,
    `INSERT OR IGNORE INTO scan_runs
    (id,project_id,trigger_type,provider,status,observation_date,intent_key,context_version,due_at,created_at)
    SELECT ?,?,?,'geo','pending',?,?,?, ?,? FROM projects p
    WHERE p.id=? AND p.user_id=? AND p.context_version=? AND p.updated_at=? AND ${paidGate(env, at)}
    AND EXISTS(SELECT 1 FROM geo_settings WHERE project_id=p.id AND revision=?)
    AND NOT EXISTS(SELECT 1 FROM json_each(?) selected WHERE NOT EXISTS(SELECT 1 FROM prompts q
      WHERE q.project_id=? AND q.id=json_extract(selected.value,'$.id') AND q.text=json_extract(selected.value,'$.text')
      AND q.updated_at=json_extract(selected.value,'$.updated_at') AND q.enabled=1 AND q.archived_at IS NULL))
    AND (SELECT count(*) FROM provider_call_reservations v WHERE project_id=? AND usage_date=? AND ${internal ? '1=1' : customerSlotReservationSql()}) + ? <= ?
    AND (SELECT count(*) FROM provider_call_reservations v WHERE project_id=? AND usage_date LIKE ? AND ${internal ? '1=1' : customerSlotReservationSql()}) + ? <= ?
    AND (SELECT count(*) FROM provider_call_reservations WHERE usage_date=?) + ? <= ?
    AND (?=0 OR (SELECT count(*) FROM provider_call_reservations) + ? <= ?)
    AND NOT EXISTS(SELECT 1 FROM json_each(?) selected JOIN geo_run_items i
      ON i.project_id=p.id AND i.prompt_id=json_extract(selected.value,'$.promptId') AND i.engine=json_extract(selected.value,'$.engine')
      WHERE i.status IN ('pending','submitting','submitted','submission_uncertain'))
    AND NOT EXISTS(SELECT 1 FROM json_each(?) selected JOIN provider_call_reservations v
      ON v.project_id=p.id AND v.prompt_id=json_extract(selected.value,'$.promptId') AND v.provider=json_extract(selected.value,'$.engine')
      WHERE (v.reserved_at>? OR (v.status='reserved' AND v.lease_until>?)) AND ${internal ? '1=1' : customerSlotReservationSql()})
    ${
      internal
        ? ''
        : `AND (SELECT count(*) FROM provider_call_reservations v WHERE v.project_id=p.id AND v.usage_date='${date}' AND ${customerSlotReservationSql()})+${String(contexts.length)}<=${planLimitSql(env, 'dailyChecks')}
    AND NOT EXISTS(SELECT 1 FROM json_each(?) selected JOIN provider_call_reservations v
      ON v.project_id=p.id AND v.prompt_id=json_extract(selected.value,'$.promptId') AND v.provider=json_extract(selected.value,'$.engine')
      WHERE v.usage_date='${date}' AND ${customerSlotReservationSql()})`
    }`,
    ...params,
    ...(!internal ? [contextsJson] : []),
  );
  await env.DB.batch([
    claim,
    ...geoRunWrites(env, {
      runId,
      projectId: project.id,
      userId,
      requestId: input.requestId,
      payloadHash,
      snapshotHash,
      contexts,
      settingsRevision: settings.revision,
      versioned,
      at,
    }),
  ]);
  const saved = await sql(
    env,
    'SELECT g.run_id,g.payload_hash FROM geo_run_snapshots g JOIN scan_runs r ON r.id=g.run_id WHERE g.project_id=? AND (g.request_id=? OR r.intent_key=?)',
    project.id,
    input.requestId,
    intent,
  ).first<{ run_id: string; payload_hash: string }>();
  if (saved) {
    if (saved.payload_hash !== payloadHash) throw new Error('IDEMPOTENCY_CONFLICT');
    return readGeoRun(env, userId, saved.run_id);
  }
  const current = await projectFor(env, userId);
  if (
    current.context_version !== project.context_version ||
    current.updated_at !== project.updated_at ||
    (await readGeoSettings(env, userId)).revision !== settings.revision
  )
    throw new Error('CONFIGURATION_CHANGED');
  const quota = await geoAllowance(env, userId, at);
  if (
    quota.today + contexts.length > quota.limits.projectDaily ||
    quota.month + contexts.length > quota.limits.projectMonthly ||
    quota.globalToday + contexts.length > quota.limits.globalDaily ||
    (config.DEPLOYMENT_ENV === 'staging' &&
      Number(
        await sql(env, 'SELECT count(*) AS total FROM provider_call_reservations').first('total'),
      ) +
        contexts.length >
        config.internalTestLimits.observations)
  )
    throw new Error('GEO_QUOTA_EXCEEDED');
  if (!(await hasPaidAccess(env, userId, at))) throw new Error('PAID_ACCESS_REQUIRED');
  if (await paidStartPending(env, userId, at)) throw new Error('PAID_STARTS_NEXT_UTC_DAY');
  if (
    !internal &&
    (await sql(
      env,
      `SELECT v.id FROM provider_call_reservations v JOIN json_each(?) selected ON v.prompt_id=json_extract(selected.value,'$.promptId') AND v.provider=json_extract(selected.value,'$.engine') WHERE v.project_id=? AND v.usage_date=? AND ${customerSlotReservationSql()} LIMIT 1`,
      contextsJson,
      project.id,
      date,
    ).first())
  )
    throw new Error('GEO_DAILY_PAIR_LIMIT');
  throw new Error('GEO_COOLDOWN_OR_IN_FLIGHT');
}

export async function createDailyGeoRuns(env: CloudflareBindings, at = new Date()) {
  const config = getConfig(env);
  if (
    config.GEO_SCANS_ENABLED !== 'true' ||
    config.EXTERNAL_INTEGRATIONS_ENABLED !== 'true' ||
    config.V2_SCANS_ENABLED !== 'true'
  )
    return;
  const projects = await sql(
    env,
    `SELECT p.id,p.user_id FROM projects p JOIN geo_settings g ON g.project_id=p.id
    WHERE g.daily_enabled=1 AND ${paidGate(env, at)} ORDER BY p.id`,
    at.getTime(),
    at.getTime(),
  ).all<{ id: string; user_id: string }>();
  for (const project of projects.results) {
    let runId: string | null = null;
    let reason: string | null = null;
    try {
      runId = (
        await startGeoRun(env, project.user_id, { requestId: crypto.randomUUID() }, at, 'scheduled')
      ).id;
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      if (
        ![
          'GEO_QUOTA_EXCEEDED',
          'GEO_BUDGET_REQUIRED',
          'GEO_PRODUCTION_COST_POLICY_REQUIRED',
          'GEO_COOLDOWN_OR_IN_FLIGHT',
          'GEO_CONFIGURATION_REQUIRED',
          'INVALID_PROMPT_SELECTION',
          'PAID_ACCESS_REQUIRED',
          'PAID_STARTS_NEXT_UTC_DAY',
          'CONFIGURATION_CHANGED',
          'PROJECT_NOT_FOUND',
          'GEO_DAILY_DISABLED',
          'GEO_DAILY_PAIR_LIMIT',
          'QUESTION_LIMIT',
          'ENGINE_NOT_IN_PLAN',
        ].includes(code)
      )
        throw error;
      reason = code;
    }
    // A denied daily intent is observable without reserving a provider call; later cron may admit it.
    await sql(
      env,
      `INSERT INTO geo_daily_outcomes(project_id,usage_date,status,reason,run_id,first_attempt_at,last_attempt_at)
      SELECT p.id,?,?,?,?,?,? FROM projects p WHERE p.id=? AND p.user_id=?
      ON CONFLICT(project_id,usage_date) DO UPDATE SET status=excluded.status,reason=excluded.reason,
      run_id=excluded.run_id,last_attempt_at=excluded.last_attempt_at
      WHERE geo_daily_outcomes.status='skipped' OR excluded.status='admitted'`,
      utcDate(at),
      runId ? 'admitted' : 'skipped',
      reason,
      runId,
      at.getTime(),
      at.getTime(),
      project.id,
      project.user_id,
    ).run();
  }
}

export async function reconcileGeoItems(env: CloudflareBindings, at = new Date()) {
  const now = at.getTime();
  const trial = geoTrialForRunSql(env, at, 'geo_run_items.run_id', 'geo_run_items.engine', {
    requireEnabled: false,
  });
  await env.DB.batch([
    sql(
      env,
      `UPDATE geo_run_items SET status='cancelled',terminal_reason=CASE
      WHEN NOT EXISTS(SELECT 1 FROM prompts q WHERE q.id=geo_run_items.prompt_id AND q.enabled=1 AND q.archived_at IS NULL) THEN 'prompt_inactive'
      WHEN NOT EXISTS(SELECT 1 FROM projects p WHERE p.id=geo_run_items.project_id AND (${trial} IS NOT NULL OR (json_extract(geo_run_items.context_json,'$.settingsRevision')<>0 AND ${geoAccessSql(env, at)}))) THEN 'paid_access_ended'
      ELSE 'configuration_changed' END
      WHERE status='pending' AND (
      NOT EXISTS(SELECT 1 FROM projects p WHERE p.id=geo_run_items.project_id AND p.context_version=json_extract(geo_run_items.context_json,'$.contextVersion') AND (${trial} IS NOT NULL OR (json_extract(geo_run_items.context_json,'$.settingsRevision')<>0 AND ${geoAccessSql(env, at)})))
      OR (json_extract(geo_run_items.context_json,'$.settingsRevision')<>0 AND NOT EXISTS(SELECT 1 FROM geo_settings g WHERE g.project_id=geo_run_items.project_id AND g.revision=json_extract(geo_run_items.context_json,'$.settingsRevision')))
      OR NOT EXISTS(SELECT 1 FROM prompts q WHERE q.id=geo_run_items.prompt_id AND q.text=json_extract(geo_run_items.context_json,'$.promptText') AND q.enabled=1 AND q.archived_at IS NULL)
      )`,
      now,
      now,
    ),
    sql(
      env,
      `UPDATE provider_call_reservations SET status='deferred',failure_code='cancelled_before_submission',completed_at=?
      WHERE status='reserved' AND EXISTS(SELECT 1 FROM geo_run_items i WHERE i.reservation_id=provider_call_reservations.id AND i.status='cancelled')`,
      now,
    ),
    // A POST may already have reached the provider: an expired submission lease is never reposted.
    sql(
      env,
      `UPDATE geo_run_items SET status='submission_uncertain',terminal_reason='submission_lease_expired',lease_token=NULL,lease_until=NULL
      WHERE status='submitting' AND lease_until<?`,
      now,
    ),
  ]);
}

export async function claimGeoItem(
  env: CloudflareBindings,
  itemId: string,
  at = new Date(),
): Promise<GeoItemRow | null> {
  const config = getConfig(env),
    now = at.getTime(),
    token = crypto.randomUUID();
  const itemOwner = await sql(
    env,
    `SELECT p.user_id, EXISTS(SELECT 1 FROM geo_trials t WHERE t.project_id=p.id AND i.run_id IN (t.baseline_run_id,t.follow_up_run_id)) AS is_trial
      FROM geo_run_items i JOIN projects p ON p.id=i.project_id WHERE i.id=?`,
    itemId,
  ).first<{ user_id: string; is_trial: number }>();
  if (!itemOwner) return null;
  const internal = ownerTest(env, itemOwner.user_id, at),
    plan = await userPlan(env, itemOwner.user_id);
  const pendingAllowed =
    config.GEO_SCANS_ENABLED === 'true' &&
    config.EXTERNAL_INTEGRATIONS_ENABLED === 'true' &&
    config.V2_SCANS_ENABLED === 'true' &&
    config.GEO_GLOBAL_DAILY_CALL_CAP > 0 &&
    config.GEO_PROJECT_DAILY_CALL_CAP > 0 &&
    config.GEO_PROJECT_MONTHLY_CALL_CAP > 0 &&
    (itemOwner.is_trial
      ? geoTrialConfigured(env, at)
      : internal || (plan !== null && plan.id !== 'legacy_perplexity'));
  const date = utcDate(at);
  const budgetGate = `
    (SELECT count(*) FROM provider_call_reservations v WHERE project_id=geo_run_items.project_id AND usage_date=? AND id<>geo_run_items.reservation_id AND ${internal ? '1=1' : customerSlotReservationSql()}) < ?
    AND (SELECT count(*) FROM provider_call_reservations v WHERE project_id=geo_run_items.project_id AND usage_date LIKE ? AND id<>geo_run_items.reservation_id AND ${internal ? '1=1' : customerSlotReservationSql()}) < ?
    AND (SELECT count(*) FROM provider_call_reservations WHERE usage_date=? AND id<>geo_run_items.reservation_id) < ?`;
  const budgetParams = [
    date,
    Math.min(config.GEO_PROJECT_DAILY_CALL_CAP, !internal && plan ? plan.dailyChecks : Infinity),
    `${date.slice(0, 7)}%`,
    Math.min(
      config.GEO_PROJECT_MONTHLY_CALL_CAP,
      !internal && plan ? monthlyCheckLimit(plan, at) : Infinity,
    ),
    date,
    globalCollectorCallCap(env),
  ];
  const trial = geoTrialForRunSql(env, at, 'geo_run_items.run_id', 'geo_run_items.engine');
  const gate = itemOwner.is_trial
    ? `${trial} IS NOT NULL`
    : `EXISTS(SELECT 1 FROM geo_settings g WHERE g.project_id=p.id AND g.revision=json_extract(geo_run_items.context_json,'$.settingsRevision'))
      AND ${paidGate(env, at)}
      ${
        internal
          ? ''
          : `AND geo_run_items.engine IN (${publicEngines})
        AND (SELECT count(*) FROM provider_call_reservations v WHERE v.project_id=p.id AND v.usage_date='${date}' AND v.id<>geo_run_items.reservation_id AND ${customerSlotReservationSql()})<${planLimitSql(env, 'dailyChecks')}
        AND NOT EXISTS(SELECT 1 FROM provider_call_reservations v WHERE v.project_id=p.id AND v.prompt_id=geo_run_items.prompt_id AND v.provider=geo_run_items.engine AND v.usage_date='${date}' AND v.id<>geo_run_items.reservation_id AND ${customerSlotReservationSql()})`
      }`;
  // Saved provider task ids are recoverable even when new paid submissions are paused.
  await env.DB.batch([
    sql(
      env,
      `UPDATE geo_run_items SET lease_token=?,lease_until=?,terminal_reason=NULL,status=CASE WHEN status='pending' THEN 'submitting' ELSE status END
    WHERE id=? AND due_at<=? AND (lease_until IS NULL OR lease_until<=?)
    AND (status='submitted' OR (status='pending' AND ?=1 AND ${budgetGate}
      AND EXISTS(SELECT 1 FROM projects p JOIN prompts q ON q.project_id=p.id
        WHERE p.id=geo_run_items.project_id AND p.context_version=json_extract(geo_run_items.context_json,'$.contextVersion')
        AND q.id=geo_run_items.prompt_id AND q.text=json_extract(geo_run_items.context_json,'$.promptText')
        AND q.enabled=1 AND q.archived_at IS NULL AND ${gate})))
    AND EXISTS(SELECT 1 FROM projects p JOIN provider_call_reservations v ON v.project_id=p.id
      WHERE p.id=geo_run_items.project_id AND v.id=geo_run_items.reservation_id AND v.user_id=p.user_id AND v.status='reserved')`,
      token,
      now + COOLDOWN,
      itemId,
      now,
      now,
      pendingAllowed ? 1 : 0,
      ...budgetParams,
      ...(!itemOwner.is_trial ? [now, now] : []),
    ),
    // The sticky reservation and its call-start day move with the item claim, never a POST retry.
    sql(
      env,
      `UPDATE provider_call_reservations SET lease_token=?,lease_until=?,usage_date=CASE
        WHEN EXISTS(SELECT 1 FROM geo_run_items WHERE id=? AND status='submitting') THEN ? ELSE usage_date END
      WHERE status='reserved' AND EXISTS(SELECT 1 FROM geo_run_items i WHERE i.id=? AND i.reservation_id=provider_call_reservations.id AND i.lease_token=?)`,
      token,
      now + COOLDOWN,
      itemId,
      date,
      itemId,
      token,
    ),
    sql(
      env,
      `UPDATE geo_run_items SET terminal_reason='GEO_QUOTA_EXCEEDED',due_at=?
      WHERE id=? AND status='pending' AND due_at<=? AND ?=1 AND NOT (${budgetGate})`,
      Date.parse(`${date}T00:00:00Z`) + 86400_000,
      itemId,
      now,
      pendingAllowed ? 1 : 0,
      ...budgetParams,
    ),
  ]);
  return sql(
    env,
    'SELECT * FROM geo_run_items WHERE id=? AND lease_token=?',
    itemId,
    token,
  ).first<GeoItemRow>();
}

interface ObservationRow {
  id: string;
  project_id: string;
  run_id: string;
  item_id: string;
  prompt_version_id: string;
  engine: GeoEngine;
  context_json: string;
  capture_json: string;
  captured_at: number;
}
function observationView(row: ObservationRow, env: CloudflareBindings): GeoObservation {
  const capture = JSON.parse(row.capture_json) as GeoCapture;
  return {
    id: row.id,
    projectId: row.project_id,
    runId: row.run_id,
    itemId: row.item_id,
    promptVersionId: row.prompt_version_id,
    engine: row.engine,
    capturedAt: new Date(row.captured_at).toISOString(),
    context: JSON.parse(row.context_json) as GeoRequestContext,
    capture: {
      ...capture,
      raw: redactProviderData(capture.raw, [
        env.ANTHROPIC_API_KEY,
        env.OPENAI_API_KEY,
        env.SERPAPI_API_KEY,
        env.PERPLEXITY_API_KEY,
        env.DATAFORSEO_LOGIN,
        env.DATAFORSEO_PASSWORD,
        env.TYPESAFE_API_KEY,
      ]),
    },
  };
}
export async function readGeoObservations(
  env: CloudflareBindings,
  userId: string,
  cursor?: string,
  filter: { days?: number; engine?: GeoEngine; promptId?: string } = {},
  at = new Date(),
): Promise<GeoObservationPage> {
  const project = await projectFor(env, userId);
  if (cursor && !/^\d{1,16}\.[a-zA-Z0-9_-]{1,100}$/.test(cursor)) throw new Error('INVALID_CURSOR');
  const [time, id] = cursor?.split('.') ?? [];
  const rows = await sql(
    env,
    `SELECT id,project_id,run_id,item_id,prompt_version_id,engine,context_json,captured_at,
    json_set(capture_json,'$.raw',NULL,'$.answerText',substr(answer_text,1,1600),'$.textParts',json('[]')) AS capture_json
    FROM geo_observations WHERE project_id=? ${filter.days ? 'AND captured_at>=? AND captured_at<=?' : ''} ${filter.engine ? 'AND engine=?' : ''} ${filter.promptId ? "AND json_extract(context_json,'$.promptId')=?" : ''} ${cursor ? 'AND (captured_at<? OR (captured_at=? AND id<?))' : ''}
    ORDER BY captured_at DESC,id DESC LIMIT 21`,
    project.id,
    ...(filter.days ? [at.getTime() - filter.days * 86400_000, at.getTime()] : []),
    ...(filter.engine ? [filter.engine] : []),
    ...(filter.promptId ? [filter.promptId] : []),
    ...(cursor ? [Number(time), Number(time), id] : []),
  ).all<ObservationRow>();
  const page = rows.results.slice(0, 20),
    last = page.at(-1);
  return {
    observations: page.map((row) => observationView(row, env)),
    nextCursor: rows.results.length > 20 && last ? `${String(last.captured_at)}.${last.id}` : null,
  };
}
export async function readGeoObservation(
  env: CloudflareBindings,
  userId: string,
  observationId: string,
): Promise<GeoObservation> {
  const row = await sql(
    env,
    `SELECT o.* FROM geo_observations o JOIN projects p ON p.id=o.project_id WHERE o.id=? AND p.user_id=?`,
    observationId,
    userId,
  ).first<ObservationRow>();
  if (!row) throw new Error('GEO_OBSERVATION_NOT_FOUND');
  return observationView(row, env);
}

/* ---- Project markets (country + language) ---- */

export const MAX_MARKETS = 5;
export const marketsInputSchema = z
  .array(
    z
      .object({
        country: z.string().regex(/^[A-Za-z]{2}$/),
        language: z.string().regex(/^[A-Za-z]{2}$/),
        primary: z.boolean().optional(),
      })
      .strict(),
  )
  .min(1)
  .max(MAX_MARKETS);
export interface ResolvedMarket {
  /** "DE-de" */
  marketId: string;
  country: string;
  language: string;
  locationCode: number;
  isPrimary: boolean;
}
export interface ProjectMarket extends ResolvedMarket {
  /** project_markets.id; prompts.market_id points here. */
  id: string;
}
export interface ProjectMarketsPayload {
  markets: ProjectMarket[];
  limit: number;
  planId: string | null;
  contextVersion: number;
}

/**
 * Validate a market list. Errors: VALIDATION_ERROR (bad shape, 2+ primaries),
 * DUPLICATE_INPUT, MARKET_COMING_SOON (not launch-supported), MARKET_LIMIT (over plan limit).
 * Exactly one primary: the flagged one, else the first.
 */
export async function resolveMarkets(
  env: CloudflareBindings,
  userId: string,
  input: unknown,
): Promise<ResolvedMarket[]> {
  const parsed = marketsInputSchema.safeParse(input);
  if (!parsed.success) throw new Error('VALIDATION_ERROR');
  const items = parsed.data.map((item) => ({
    market: getMarket(marketId(item.country, item.language)),
    id: marketId(item.country, item.language),
    primary: item.primary === true,
  }));
  if (new Set(items.map((i) => i.id)).size !== items.length) throw new Error('DUPLICATE_INPUT');
  if (items.filter((i) => i.primary).length > 1) throw new Error('VALIDATION_ERROR');
  if (items.some((i) => !i.market?.supported)) throw new Error('MARKET_COMING_SOON');
  const plan = await userPlan(env, userId);
  if (items.length > marketLimit(plan?.id)) throw new Error('MARKET_LIMIT');
  const primary = items.find((i) => i.primary) ?? items[0];
  return items.map((i) => {
    const market = i.market;
    if (!market?.locationCode) throw new Error('MARKET_COMING_SOON');
    return {
      marketId: i.id,
      country: market.country,
      language: market.language,
      locationCode: market.locationCode,
      isPrimary: i === primary,
    };
  });
}

/**
 * Statements that save the markets. Existing rows keep their id (prompts point at them);
 * markets left out are switched off, not deleted. `guard` is an optional SQL condition.
 */
export function marketStatements(
  env: CloudflareBindings,
  projectId: string,
  markets: ResolvedMarket[],
  now: number,
  guard = '1=1',
): D1PreparedStatement[] {
  return [
    sql(
      env,
      `UPDATE project_markets SET enabled=0,is_primary=0,updated_at=? WHERE project_id=? AND ${guard}`,
      now,
      projectId,
    ),
    ...markets.map((m) =>
      sql(
        env,
        `INSERT INTO project_markets(id,project_id,country,language,location_code,is_primary,enabled,created_at,updated_at)
        SELECT ?,?,?,?,?,?,1,?,? WHERE EXISTS(SELECT 1 FROM projects WHERE id=?) AND ${guard}
        ON CONFLICT(project_id,country,language) DO UPDATE SET location_code=excluded.location_code,
        is_primary=excluded.is_primary,enabled=1,updated_at=excluded.updated_at`,
        crypto.randomUUID(),
        projectId,
        m.country,
        m.language,
        m.locationCode,
        m.isPrimary ? 1 : 0,
        now,
        now,
        projectId,
      ),
    ),
  ];
}

export async function readProjectMarkets(
  env: CloudflareBindings,
  userId: string,
): Promise<ProjectMarketsPayload> {
  const project = await projectFor(env, userId);
  const rows = (
    await sql(
      env,
      `SELECT id,country,language,location_code,is_primary FROM project_markets
      WHERE project_id=? AND enabled=1 ORDER BY is_primary DESC,country,language`,
      project.id,
    ).all<{
      id: string;
      country: string;
      language: string;
      location_code: number | null;
      is_primary: number;
    }>()
  ).results;
  const plan = await userPlan(env, userId);
  return {
    markets: rows.map((r) => ({
      id: r.id,
      marketId: marketId(r.country, r.language),
      country: r.country,
      language: r.language,
      locationCode:
        r.location_code ?? getMarket(marketId(r.country, r.language))?.locationCode ?? 0,
      isPrimary: r.is_primary === 1,
    })),
    limit: marketLimit(plan?.id),
    planId: plan?.id ?? null,
    contextVersion: project.context_version,
  };
}

export interface ProjectPromptRow {
  text: string;
  /** "DE-de" */
  marketId: string;
  source: 'ai' | 'user' | null;
}

/**
 * The prompts to save at project create. Old body: three `questions` for the primary
 * market. New body: `prompts` tagged with market and source. Same limits for both: at
 * least 3, at most the plan's active prompt limit (3 without a plan), no repeats, and
 * every market must be one of the project's markets.
 */
export function resolveProjectPrompts(
  input: { questions?: string[]; prompts?: ProjectPromptInput[] },
  markets: ResolvedMarket[],
  promptLimit: number,
): ProjectPromptRow[] {
  if ((input.questions === undefined) === (input.prompts === undefined))
    throw new Error('VALIDATION_ERROR');
  const primary = markets.find((m) => m.isPrimary) ?? markets[0];
  const rows: ProjectPromptRow[] = input.prompts
    ? input.prompts.map((p) => {
        const id = marketId(p.country, p.language);
        if (!markets.some((m) => m.marketId === id)) throw new Error('PROMPT_MARKET_INVALID');
        return { text: p.text, marketId: id, source: p.source };
      })
    : (input.questions ?? []).map((text) => ({
        text,
        marketId: primary?.marketId ?? '',
        source: null,
      }));
  if (new Set(rows.map((r) => normalizeText(r.text))).size !== rows.length)
    throw new Error('DUPLICATE_INPUT');
  if (rows.length < 3) throw new Error('PROMPT_COUNT');
  if (rows.length > promptLimit) throw new Error('QUESTION_LIMIT');
  return rows;
}

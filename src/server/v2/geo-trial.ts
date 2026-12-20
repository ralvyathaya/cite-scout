import { geoHash, type GeoRequestContext } from '../../shared/geo';
import {
  geoTrialChecks,
  geoTrialDays,
  geoTrialEngine,
  type GeoTrial,
  type GeoTrialRequest,
} from '../../shared/geo-trial';
import { utcDate } from '../../domain/normalization';
import { getConfig, globalCollectorCallCap, internalTestUserId } from '../config';
import { paidProjectSql } from '../scan-policy';
import { currentContexts, geoRunWrites, projectFor, selectedPrompts } from './geo-store';
import { geoTrialConfigured } from './geo-trial-policy';

const day = 86_400_000;
const sql = (env: CloudflareBindings, query: string, ...params: unknown[]) =>
  env.DB.prepare(query).bind(...params);
const iso = (value: number | null) => (value === null ? null : new Date(value).toISOString());

interface TrialRow {
  id: string;
  project_id: string;
  starts_at: number;
  expires_at: number;
  stopped_at: number | null;
  baseline_run_id: string;
  follow_up_run_id: string;
  follow_up_unavailable: number;
  follow_up_already_started: number;
  baseline_completed_at: number | null;
  baseline_eligible: number;
  checks_used: number;
}

const emptyTrial: GeoTrial = {
  state: 'unavailable',
  engine: geoTrialEngine,
  startsAt: null,
  expiresAt: null,
  baselineRunId: null,
  followUpRunId: null,
  followUpAt: null,
  checksUsed: 0,
  checksLimit: geoTrialChecks,
};

async function identityKey(key: string, scope: string, value: string) {
  const codec = new TextEncoder();
  const hmac = await crypto.subtle.importKey(
    'raw',
    codec.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', hmac, codec.encode(scope + ':' + value));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
}

export function publicGeoTrialAvailable(env: CloudflareBindings, at = new Date()) {
  const config = getConfig(env);
  return (
    config.DEPLOYMENT_ENV !== 'staging' &&
    config.GEO_TRIAL_STARTS_PER_DAY > 0 &&
    geoTrialConfigured(env, at)
  );
}

async function trialIdentity(env: CloudflareBindings, userId: string, at: Date) {
  const config = getConfig(env);
  const ownerRequired = config.DEPLOYMENT_ENV === 'staging';
  if (ownerRequired && userId !== internalTestUserId(env, at)) return 'paused';
  if (!geoTrialConfigured(env, at) || !config.GEO_TRIAL_KEY) return 'paused';
  // A pilot can be reserved before onboarding creates a project.
  const user = await sql(
    env,
    `SELECT email,email_verified,
      (EXISTS(SELECT 1 FROM pilot_enrollments WHERE user_id=u.id)
       OR EXISTS(SELECT 1 FROM geo_trials WHERE user_id=u.id)) AS trial_used
     FROM users u WHERE id=?`,
    userId,
  ).first<{ email: string; email_verified: number; trial_used: number }>();
  if (!user?.email_verified) return 'unverified';
  if (user.trial_used) return 'ineligible';
  const project = await sql(
    env,
    `SELECT id,canonical_domain,
    (${paidProjectSql(env)}) AS ineligible
    FROM projects p WHERE user_id=?`,
    at.getTime(),
    userId,
  ).first<{ id: string; canonical_domain: string; ineligible: number }>();
  if (project?.ineligible) return 'ineligible';
  const [accountKey, domainKey] = await Promise.all([
    identityKey(config.GEO_TRIAL_KEY, 'account', user.email.trim().toLowerCase()),
    project
      ? identityKey(config.GEO_TRIAL_KEY, 'domain', project.canonical_domain)
      : Promise.resolve(null),
  ]);
  if (
    await sql(
      env,
      'SELECT 1 FROM geo_trials WHERE account_key=? OR domain_key=? LIMIT 1',
      accountKey,
      domainKey,
    ).first()
  )
    return 'ineligible';
  return { accountKey, domainKey, email: user.email };
}

async function remainingStarts(env: CloudflareBindings, at: Date) {
  const dayStart = Date.parse(utcDate(at));
  return (
    getConfig(env).GEO_TRIAL_STARTS_PER_DAY -
    Number(
      await sql(
        env,
        'SELECT count(*) FROM geo_trials WHERE starts_at>=? AND starts_at<?',
        dayStart,
        dayStart + day,
      ).first('count(*)'),
    )
  );
}

export async function readGeoTrial(
  env: CloudflareBindings,
  userId: string,
  at = new Date(),
): Promise<GeoTrial> {
  const trial = await sql(
    env,
    `SELECT t.*,
    b.completed_at AS baseline_completed_at,
    EXISTS(SELECT 1 FROM scan_runs f WHERE f.id=t.follow_up_run_id) AS follow_up_already_started,
    EXISTS(SELECT 1 FROM geo_observations o WHERE o.run_id=t.baseline_run_id
      AND json_extract(o.capture_json,'$.quality')='complete') AS baseline_eligible,
    (SELECT count(*) FROM geo_run_items i WHERE i.run_id IN (t.baseline_run_id,t.follow_up_run_id)) AS checks_used
    FROM geo_trials t JOIN projects p ON p.id=t.project_id
    JOIN scan_runs b ON b.id=t.baseline_run_id WHERE p.user_id=?`,
    userId,
  ).first<TrialRow>();
  if (trial) {
    const state =
      trial.stopped_at !== null
        ? 'stopped'
        : trial.expires_at <= at.getTime()
          ? 'expired'
          : 'active';
    const unavailable =
      !trial.follow_up_already_started &&
      (state !== 'active' ||
        trial.follow_up_unavailable ||
        (trial.baseline_completed_at !== null && !trial.baseline_eligible));
    return {
      ...emptyTrial,
      state,
      startsAt: iso(trial.starts_at),
      expiresAt: iso(trial.expires_at),
      baselineRunId: trial.baseline_run_id,
      followUpRunId: trial.follow_up_already_started ? trial.follow_up_run_id : null,
      followUpAt:
        trial.baseline_completed_at !== null && trial.baseline_eligible
          ? iso(trial.baseline_completed_at + 3 * day)
          : null,
      followUpState: unavailable
        ? 'unavailable'
        : trial.follow_up_already_started
          ? 'scheduled'
          : 'waiting',
      checksUsed: trial.checks_used,
      ...(state === 'active' && !geoTrialConfigured(env, at) ? { reason: 'paused' as const } : {}),
    };
  }
  if (getConfig(env).GEO_TRIAL_ENABLED === 'false') return emptyTrial;
  const identity = await trialIdentity(env, userId, at);
  if (typeof identity === 'string') return { ...emptyTrial, reason: identity };
  if ((await remainingStarts(env, at)) <= 0) return { ...emptyTrial, reason: 'capacity' };
  return { ...emptyTrial, state: 'eligible' };
}

export async function startGeoTrial(
  env: CloudflareBindings,
  userId: string,
  input: GeoTrialRequest,
  at = new Date(),
) {
  const status = await readGeoTrial(env, userId, at);
  if (status.baselineRunId) return status;
  if (status.reason === 'capacity') throw new Error('GEO_TRIAL_CAPACITY');
  if (status.state !== 'eligible') throw new Error('GEO_TRIAL_UNAVAILABLE');
  const project = await projectFor(env, userId);
  const prompts = await selectedPrompts(env, project.id);
  if (prompts.length !== 3) throw new Error('GEO_TRIAL_PROMPTS_REQUIRED');
  const keys = await trialIdentity(env, userId, at);
  if (typeof keys === 'string' || !keys.domainKey) {
    const existing = await readGeoTrial(env, userId, at);
    if (existing.baselineRunId) return existing;
    throw new Error('GEO_TRIAL_UNAVAILABLE');
  }
  const config = getConfig(env);
  const { versioned, contexts } = await currentContexts(
    env,
    project,
    {
      ...input,
      device: 'desktop',
      projectId: project.id,
      revision: 0,
      configured: true,
      engines: [geoTrialEngine],
      dailyEnabled: false,
    },
    prompts,
    [geoTrialEngine],
  );
  const snapshotHash = await geoHash(contexts);
  const id = crypto.randomUUID(),
    runId = crypto.randomUUID(),
    followUpId = crypto.randomUUID(),
    now = at.getTime();
  const date = utcDate(at),
    dayStart = Date.parse(date);
  const stage = config.DEPLOYMENT_ENV === 'staging';
  await env.DB.batch([
    sql(
      env,
      `INSERT OR IGNORE INTO geo_trials
      (id,user_id,project_id,account_key,domain_key,starts_at,expires_at,baseline_run_id,follow_up_run_id)
      SELECT ?,p.user_id,p.id,?,?,?,?,?,? FROM projects p JOIN users u ON u.id=p.user_id
      WHERE p.id=? AND p.user_id=? AND p.context_version=? AND p.updated_at=? AND p.canonical_domain=? AND u.email_verified=1 AND u.email=?
      AND NOT (${paidProjectSql(env)} OR EXISTS(SELECT 1 FROM pilot_enrollments WHERE user_id=p.user_id))
      AND (SELECT count(*) FROM prompts q WHERE q.project_id=p.id AND q.enabled=1 AND q.archived_at IS NULL)=3
      AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM prompts q
        WHERE q.id=json_extract(j.value,'$.id') AND q.project_id=p.id AND q.enabled=1 AND q.archived_at IS NULL
        AND q.text=json_extract(j.value,'$.text') AND q.updated_at=json_extract(j.value,'$.updated_at')))
      AND (SELECT count(*) FROM geo_trials WHERE starts_at>=? AND starts_at<?)<?
      AND (SELECT count(*) FROM provider_call_reservations WHERE usage_date=?) + 3 <= ?
      AND (?=0 OR (SELECT count(*) FROM provider_call_reservations) + 3 <= ?)`,
      id,
      keys.accountKey,
      keys.domainKey,
      now,
      now + geoTrialDays * day,
      runId,
      followUpId,
      project.id,
      userId,
      project.context_version,
      project.updated_at,
      project.canonical_domain,
      keys.email,
      now,
      JSON.stringify(prompts),
      dayStart,
      dayStart + day,
      config.GEO_TRIAL_STARTS_PER_DAY,
      date,
      globalCollectorCallCap(env),
      stage ? 1 : 0,
      config.internalTestLimits.observations,
    ),
    sql(
      env,
      `INSERT INTO scan_runs
      (id,project_id,trigger_type,provider,status,observation_date,intent_key,context_version,due_at,created_at,phase)
      SELECT ?,project_id,'manual','geo','pending',?,?,?,?,?,'baseline' FROM geo_trials WHERE id=?`,
      runId,
      date,
      'geo:trial:baseline:' + id,
      project.context_version,
      now,
      now,
      id,
    ),
    ...geoRunWrites(env, {
      runId,
      projectId: project.id,
      userId,
      requestId: runId,
      payloadHash: snapshotHash,
      snapshotHash,
      contexts,
      settingsRevision: 0,
      versioned,
      at,
    }),
  ]);
  const saved = await readGeoTrial(env, userId, at);
  if (!saved.baselineRunId) {
    if (saved.reason === 'capacity' || saved.state === 'eligible')
      throw new Error('GEO_TRIAL_CAPACITY');
    throw new Error('GEO_TRIAL_UNAVAILABLE');
  }
  return saved;
}

export async function stopGeoTrial(env: CloudflareBindings, userId: string, at = new Date()) {
  const now = at.getTime();
  await sql(
    env,
    `UPDATE geo_trials SET stopped_at=? WHERE stopped_at IS NULL AND expires_at>?
    AND project_id=(SELECT id FROM projects WHERE user_id=?)`,
    now,
    now,
    userId,
  ).run();
  return readGeoTrial(env, userId, at);
}

export async function scheduleGeoTrialFollowUps(env: CloudflareBindings, at = new Date()) {
  if (!geoTrialConfigured(env, at)) return;
  const config = getConfig(env);
  const stage = config.DEPLOYMENT_ENV === 'staging';
  const owner = stage ? internalTestUserId(env, at) : '';
  const now = at.getTime(),
    date = utcDate(at);
  const pending = await sql(
    env,
    `SELECT t.id,t.project_id,p.user_id,t.baseline_run_id,b.context_version,p.context_version AS current_version
    FROM geo_trials t JOIN projects p ON p.id=t.project_id JOIN scan_runs b ON b.id=t.baseline_run_id
    WHERE t.stopped_at IS NULL AND t.expires_at>? AND t.follow_up_unavailable=0 AND b.completed_at<=?
    AND (?='' OR p.user_id=?) AND NOT EXISTS(SELECT 1 FROM scan_runs WHERE id=t.follow_up_run_id)
    ORDER BY b.completed_at,t.id LIMIT 2`,
    now,
    now - 3 * day,
    owner,
    owner,
  ).all<{
    id: string;
    project_id: string;
    user_id: string;
    baseline_run_id: string;
    context_version: number;
    current_version: number;
  }>();
  for (const trial of pending.results) {
    const eligible = await sql(
      env,
      `SELECT o.context_json FROM geo_observations o
      JOIN geo_run_items i ON i.id=o.item_id JOIN prompts q ON q.id=i.prompt_id
      WHERE o.run_id=? AND json_extract(o.capture_json,'$.quality')='complete'
      AND q.enabled=1 AND q.archived_at IS NULL AND q.text=json_extract(o.context_json,'$.promptText')
      ORDER BY i.id`,
      trial.baseline_run_id,
    ).all<{ context_json: string }>();
    const contexts = eligible.results.map(
      (row) => JSON.parse(row.context_json) as GeoRequestContext,
    );
    if (!contexts.length || trial.context_version !== trial.current_version) {
      await sql(
        env,
        'UPDATE geo_trials SET follow_up_unavailable=1 WHERE id=? AND NOT EXISTS(SELECT 1 FROM scan_runs WHERE id=follow_up_run_id)',
        trial.id,
      ).run();
      continue;
    }
    const snapshotHash = await geoHash(contexts),
      runId = crypto.randomUUID();
    await env.DB.batch([
      sql(
        env,
        `UPDATE geo_trials SET follow_up_run_id=?
        WHERE id=? AND stopped_at IS NULL AND expires_at>? AND follow_up_unavailable=0
        AND NOT EXISTS(SELECT 1 FROM scan_runs WHERE id=follow_up_run_id)
        AND EXISTS(SELECT 1 FROM projects p WHERE p.id=geo_trials.project_id AND p.context_version=?)
        AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM prompts q
          WHERE q.id=json_extract(j.value,'$.promptId') AND q.project_id=geo_trials.project_id
          AND q.enabled=1 AND q.archived_at IS NULL AND q.text=json_extract(j.value,'$.promptText')))
        AND (SELECT count(*) FROM provider_call_reservations WHERE usage_date=?) + ? <= ?
        AND (?=0 OR (SELECT count(*) FROM provider_call_reservations) + ? <= ?)`,
        runId,
        trial.id,
        now,
        trial.context_version,
        JSON.stringify(contexts),
        date,
        contexts.length,
        globalCollectorCallCap(env),
        stage ? 1 : 0,
        contexts.length,
        config.internalTestLimits.observations,
      ),
      sql(
        env,
        `INSERT INTO scan_runs
        (id,project_id,trigger_type,provider,status,observation_date,intent_key,context_version,due_at,created_at,phase)
        SELECT ?,project_id,'scheduled','geo','pending',?,?,?,?,?,'followup' FROM geo_trials WHERE id=? AND follow_up_run_id=?`,
        runId,
        date,
        'geo:trial:followup:' + trial.id,
        trial.context_version,
        now,
        now,
        trial.id,
        runId,
      ),
      ...geoRunWrites(env, {
        runId,
        projectId: trial.project_id,
        userId: trial.user_id,
        requestId: runId,
        payloadHash: snapshotHash,
        snapshotHash,
        contexts,
        settingsRevision: 0,
        versioned: [],
        at,
      }),
    ]);
  }
}

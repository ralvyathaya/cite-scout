import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { pilotEnrollments, prompts } from '../../db/schema';
import { normalizeDomain, normalizeText } from '../../domain/normalization';
import { createAuth } from '../auth';
import { readJson } from '../http';
import { consumeRateLimit } from '../rate-limit';
import { discoverBrandMark, markSecurityHeaders } from '../../integrations/brand-mark';
import { getConfig } from '../config';
import { eventStatement } from './events';
import { cancelTrial, processDueScans, readRun, startScan } from './scans';
import { geoRoutes } from './geo-routes';
import {
  onboardingErrorResponse,
  onboardingRequest,
  regeneratePrompt,
  regenerateRequest,
  suggestWebsitePrompts,
  suggestWebsiteSetup,
} from './onboarding';
import {
  marketStatements,
  readProjectMarkets,
  resolveMarkets,
  resolveProjectPrompts,
} from './geo-store';
import { marketId, parseMarketId } from '../../shared/markets';
import { projectPromptSchema } from '../../shared/onboarding';
import { planLimitSql } from '../scan-policy';
import {
  ownedProject,
  paidAccess,
  userPlan,
  activePromptLimit,
  projectPayload,
  questionRows,
  questionView,
  observationPayload,
} from './read-model';

export const v2Routes = new Hono<{ Bindings: CloudflareBindings; Variables: { userId: string } }>();
const activeTrial = `EXISTS(SELECT 1 FROM pilot_enrollments e WHERE e.user_id=projects.user_id AND e.trial_state IN ('baseline','waiting','followup') AND e.expires_at>?)`;
const questionText = z.string().trim().min(10).max(500);
const domain = z
  .string()
  .trim()
  .max(253)
  .transform((value, ctx) => {
    try {
      const url = new URL(value.includes('://') ? value : `https://${value}`);
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.hostname === 'localhost' ||
        /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)
      )
        throw new Error();
      const host = normalizeDomain(value);
      if (
        !host.split('.').every((label) => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(label)) ||
        /^\d+$/.test(host.split('.').at(-1) ?? '')
      )
        throw new Error();
      return host;
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Enter a public website domain.' });
      return z.NEVER;
    }
  });
const competitorInput = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1).max(80),
  canonicalDomain: domain
    .nullish()
    .or(z.literal(''))
    .transform((v) => (v === '' ? null : (v ?? null))),
});
const identity = z.object({
  brandName: z.string().trim().min(1).max(80),
  canonicalDomain: domain,
  competitors: z.array(competitorInput).min(1).max(3),
});
function uniqueIdentity(value: z.infer<typeof identity>) {
  const names = [value.brandName, ...value.competitors.map((c) => c.name)].map(normalizeText);
  if (new Set(names).size !== names.length) throw new Error('DUPLICATE_INPUT');
}
function parsed<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new Error('VALIDATION_ERROR');
  return result.data;
}
async function hash(value: unknown) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value))),
    ),
  )
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('');
}
const sql = (env: CloudflareBindings, query: string, ...params: unknown[]) =>
  env.DB.prepare(query).bind(...params);
const errorMessages: Record<string, string> = {
  VALIDATION_ERROR: 'Check the supplied details.',
  DUPLICATE_INPUT: 'Use distinct names and buyer questions.',
  PROJECT_NOT_FOUND: 'Project not found.',
  QUESTION_NOT_FOUND: 'Question not found.',
  PROJECT_LIMIT: 'One project is supported per account.',
  PILOT_ENROLLMENT_REQUIRED: 'The pilot is founder-assisted. Contact support to join.',
  PAID_ACCESS_REQUIRED: 'A paid subscription is required for this change.',
  TRIAL_CONTEXT_LOCKED: 'Stop the trial before changing its frozen questions or competitors.',
  CONFLICT: 'The configuration changed in another tab. Reload and try again.',
  CONFIGURATION_CHANGED:
    'The configuration changed while starting this check. Reload and try again.',
  QUESTION_LIMIT:
    'Your active prompts exceed this plan’s limit. Pause prompts or choose a larger plan.',
  QUESTION_EXISTS: 'This question already exists; resume it instead.',
  REPLACE_REQUIRED: 'This question has evidence. Create a replacement to preserve its history.',
  TRIAL_ALREADY_USED: 'This account has already started its trial.',
  PAID_STARTS_NEXT_UTC_DAY: 'Paid monitoring starts on the next UTC day.',
  INVALID_QUESTION_COUNT: 'Select three questions for a baseline or up to ten for paid monitoring.',
  INVALID_COMPETITOR_COUNT: 'Track one to three competitors.',
  USE_V2_FLOW: 'Finish project setup before scanning.',
  MARKET_COMING_SOON: 'This market is coming soon. Choose a launch market.',
  MARKET_LIMIT: 'Your plan allows fewer markets. Remove a market or choose a larger plan.',
  PROMPT_MARKET_INVALID: 'Every prompt must use one of your selected markets.',
  PROMPT_COUNT: 'Select at least three prompts. Without a plan, select exactly three.',
};
v2Routes.use('*', async (c, next) => {
  const session = await createAuth(c.env).api.getSession({ headers: c.req.raw.headers });
  if (!session)
    return c.json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } }, 401);
  c.set('userId', session.user.id);
  await next();
});
v2Routes.onError((error, c) => {
  const code = error.message;
  if (!errorMessages[code]) throw error;
  return c.json(
    { error: { code, message: errorMessages[code] } },
    code.endsWith('NOT_FOUND')
      ? 404
      : [
            'VALIDATION_ERROR',
            'DUPLICATE_INPUT',
            'MARKET_COMING_SOON',
            'PROMPT_MARKET_INVALID',
            'PROMPT_COUNT',
          ].includes(code)
        ? 422
        : code.includes('REQUIRED') && code !== 'REPLACE_REQUIRED'
          ? 403
          : 409,
  );
});
v2Routes.route('/geo', geoRoutes);
async function onboardingGuard(
  c: Context<{ Bindings: CloudflareBindings; Variables: { userId: string } }>,
) {
  if (await consumeRateLimit(c.env.DB, `setup:${c.get('userId')}`, 6, 60)) return null;
  return c.json(
    {
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many setup requests. Wait a minute or continue manually.',
      },
    },
    429,
  );
}
function onboardingFailure(
  c: Context<{ Bindings: CloudflareBindings; Variables: { userId: string } }>,
  error: unknown,
) {
  const code = error instanceof Error ? error.message : 'SUGGESTION_FAILED';
  const failure = onboardingErrorResponse(code);
  if (!failure) throw error;
  return c.json({ error: { code, message: failure.message } }, failure.status);
}
v2Routes.post('/onboarding/suggestions', async (c) => {
  const limited = await onboardingGuard(c);
  if (limited) return limited;
  const input = parsed(onboardingRequest, await readJson(c.req.raw));
  try {
    c.header('Cache-Control', 'no-store');
    const { markets } = input;
    return c.json({
      data: markets
        ? await suggestWebsitePrompts(c.env, c.get('userId'), { ...input, markets })
        : await suggestWebsiteSetup(c.env, c.get('userId'), input),
    });
  } catch (error) {
    return onboardingFailure(c, error);
  }
});
v2Routes.post('/onboarding/prompts/regenerate', async (c) => {
  const limited = await onboardingGuard(c);
  if (limited) return limited;
  const input = parsed(regenerateRequest, await readJson(c.req.raw));
  try {
    c.header('Cache-Control', 'no-store');
    return c.json({ data: await regeneratePrompt(c.env, c.get('userId'), input) });
  } catch (error) {
    return onboardingFailure(c, error);
  }
});
v2Routes.get('/project', async (c) =>
  c.json({ data: await projectPayload(c.env, c.get('userId')) }),
);
v2Routes.get('/project/marks/:entityId', async (c) => {
  const userId = c.get('userId');
  const entityId = c.req.param('entityId');
  const expectedDomain = c.req.query('domain');
  const headers = { 'Cache-Control': 'private, no-store', ...markSecurityHeaders() };
  const missing = () => new Response(null, { status: 404, headers });
  if (
    entityId.length > 100 ||
    (expectedDomain !== undefined && expectedDomain.length > 253) ||
    getConfig(c.env).EXTERNAL_INTEGRATIONS_ENABLED !== 'true'
  )
    return missing();

  // Authorization and the optional historical-domain check always run before cache access.
  const match = await sql(
    c.env,
    `SELECT p.canonical_domain FROM projects p WHERE p.user_id=? AND p.id=?
    UNION ALL SELECT competitor.canonical_domain FROM competitors competitor
    JOIN projects p ON p.id=competitor.project_id
    WHERE p.user_id=? AND competitor.id=? AND competitor.archived_at IS NULL
    LIMIT 1`,
    userId,
    entityId,
    userId,
    entityId,
  ).first<{ canonical_domain: string | null }>();
  const domain = match?.canonical_domain;
  if (!domain || (expectedDomain !== undefined && expectedDomain !== domain)) return missing();

  const key = new URL('/__brand-mark-cache/v1/' + encodeURIComponent(domain), c.env.APP_URL);
  const cache = await caches.open('citescout-brand-marks-v1').catch(() => null);
  const hit = await cache?.match(key.href).catch(() => undefined);
  const deliver = (mark: Response | null | undefined) =>
    mark?.ok
      ? new Response(mark.body, {
          headers: { ...headers, 'Content-Type': mark.headers.get('content-type') ?? '' },
        })
      : missing();
  if (hit) return deliver(hit);

  if (!(await consumeRateLimit(c.env.DB, 'brand-mark:' + userId, 12, 60))) return missing();
  const mark = await discoverBrandMark(domain);
  if (!cache) return deliver(mark);
  const cached = new Response(mark?.clone().body ?? null, {
    status: mark ? 200 : 404,
    headers: {
      ...(mark ? { 'Content-Type': mark.headers.get('content-type') ?? '' } : {}),
      'Cache-Control': mark ? 'public, max-age=604800' : 'public, max-age=21600',
    },
  });
  const save = cache.put(key.href, cached).catch(() => undefined);
  try {
    c.executionCtx.waitUntil(save);
  } catch {
    await save;
  }
  return deliver(mark);
});
v2Routes.post('/project', async (c) => {
  const userId = c.get('userId');
  const input = parsed(
    identity.extend({
      // Old body: exactly three questions. New body: `prompts` tagged with market and source.
      questions: z.array(questionText).optional(),
      prompts: z.array(projectPromptSchema).max(30).optional(),
      markets: z.unknown().optional(),
      idempotencyKey: z.string().min(8).max(100),
    }),
    await readJson(c.req.raw),
  );
  uniqueIdentity(input);
  // No markets sent (old clients): one primary US/en market, as before.
  const markets = await resolveMarkets(
    c.env,
    userId,
    input.markets ?? [{ country: 'US', language: 'en' }],
  );
  // Same cap as scanning: the plan's active prompt limit across all markets; three without a plan.
  const plan = await userPlan(c.env, userId);
  const rows = resolveProjectPrompts(input, markets, plan?.promptLimit ?? 3);
  if (input.questions && input.questions.length !== 3) throw new Error('VALIDATION_ERROR');
  if (!plan && rows.length !== 3) throw new Error('PROMPT_COUNT');
  const contentHash = await hash({
    brandName: input.brandName,
    canonicalDomain: input.canonicalDomain,
    competitors: input.competitors,
    ...(input.prompts === undefined
      ? { questions: input.questions }
      : { prompts: rows.map((r) => [r.text, r.marketId, r.source]) }),
    ...(input.markets === undefined ? {} : { markets }),
  });
  const existing = await ownedProject(c.env, userId);
  if (existing) {
    if (existing.creationKey === input.idempotencyKey && existing.creationHash === contentHash)
      return c.json({ data: { projectId: existing.id } });
    throw new Error('PROJECT_LIMIT');
  }
  const projectId = crypto.randomUUID();
  const now = Date.now();
  const statements = [
    sql(
      c.env,
      `INSERT OR IGNORE INTO projects
    (id,user_id,name,brand_name,canonical_domain,context_version,v2_enabled_at,creation_key,creation_hash,created_at,updated_at,onboarding_completed_at)
    VALUES(?,?,?,?,?,1,?,?,?,?,?,?)`,
      projectId,
      userId,
      input.brandName,
      input.brandName,
      input.canonicalDomain,
      now,
      input.idempotencyKey,
      contentHash,
      now,
      now,
      now,
    ),
  ];
  statements.push(...marketStatements(c.env, projectId, markets, now));
  const questionIds: string[] = [];
  for (const row of rows) {
    const id = crypto.randomUUID();
    questionIds.push(id);
    statements.push(
      sql(
        c.env,
        `INSERT INTO prompts
    (id,project_id,text,normalized_text,enabled,created_at,updated_at,market_id,source) SELECT ?,?,?,?,1,?,?,(SELECT id FROM project_markets WHERE project_id=? AND country||'-'||language=? AND enabled=1),? WHERE EXISTS(SELECT 1 FROM projects WHERE id=?)`,
        id,
        projectId,
        row.text,
        normalizeText(row.text),
        now,
        now,
        projectId,
        row.marketId,
        row.source,
        projectId,
      ),
    );
  }
  for (const item of input.competitors)
    statements.push(
      sql(
        c.env,
        `INSERT INTO competitors
    (id,project_id,name,normalized_name,canonical_domain,created_at,updated_at) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM projects WHERE id=?)`,
        crypto.randomUUID(),
        projectId,
        item.name,
        normalizeText(item.name),
        item.canonicalDomain,
        now,
        now,
        projectId,
      ),
    );
  // Domain state and enrollment event share the transaction; no claim of an answer yet.
  statements.push(
    sql(
      c.env,
      `INSERT OR IGNORE INTO product_events
    (id,dedupe_key,name,user_id,project_id,received_at,occurred_at,source,properties_json)
    SELECT ?,?,'questions_committed',?,?,?,?,'server','{}' WHERE EXISTS(SELECT 1 FROM projects WHERE id=?)`,
      crypto.randomUUID(),
      `questions_committed:${userId}`,
      userId,
      projectId,
      now,
      now,
      projectId,
    ),
  );
  await c.env.DB.batch(statements);
  const saved = await ownedProject(c.env, userId);
  if (saved?.creationHash !== contentHash || saved.creationKey !== input.idempotencyKey)
    throw new Error('CONFLICT');
  return c.json({ data: { projectId: saved.id, questionIds } }, 201);
});

async function mutation(env: CloudflareBindings, userId: string) {
  const project = await ownedProject(env, userId);
  if (!project) throw new Error('PROJECT_NOT_FOUND');
  const enrollment = await drizzle(env.DB)
    .select()
    .from(pilotEnrollments)
    .where(eq(pilotEnrollments.userId, userId))
    .get();
  if (
    enrollment &&
    ['baseline', 'waiting', 'followup'].includes(enrollment.trialState) &&
    (enrollment.expiresAt?.getTime() ?? 0) > Date.now()
  )
    throw new Error('TRIAL_CONTEXT_LOCKED');
  const key = crypto.randomUUID();
  const now = Math.max(Date.now(), project.updatedAt.getTime() + 1);
  const claim = sql(
    env,
    `UPDATE projects SET mutation_key=?,updated_at=?,v2_enabled_at=COALESCE(v2_enabled_at,?)
    WHERE id=? AND updated_at=? AND NOT ${activeTrial}`,
    key,
    now,
    now,
    project.id,
    project.updatedAt.getTime(),
    now,
  );
  const guard = `EXISTS(SELECT 1 FROM projects WHERE id='${project.id}' AND mutation_key='${key}')`;
  return { project, key, now, claim, guard };
}
async function checkedBatch(
  env: CloudflareBindings,
  claim: D1PreparedStatement,
  rest: D1PreparedStatement[],
) {
  const result = await env.DB.batch([claim, ...rest]);
  if (!result[0]?.meta.changes) throw new Error('CONFLICT');
  return result;
}
v2Routes.patch('/project', async (c) => {
  const input = parsed(
    identity.extend({ expectedContextVersion: z.number().int().positive() }),
    await readJson(c.req.raw),
  );
  uniqueIdentity(input);
  const m = await mutation(c.env, c.get('userId'));
  if (input.expectedContextVersion !== m.project.contextVersion) throw new Error('CONFLICT');
  const current = await sql(
    c.env,
    'SELECT id,name,normalized_name,canonical_domain,archived_at FROM competitors WHERE project_id=?',
    m.project.id,
  ).all<{
    id: string;
    name: string;
    normalized_name: string;
    canonical_domain: string | null;
    archived_at: number | null;
  }>();
  const rows = input.competitors.map((item) => {
    const found = item.id
      ? current.results.find((r) => r.id === item.id)
      : current.results.find((r) => r.normalized_name === normalizeText(item.name));
    if (item.id && !found) throw new Error('CONFLICT');
    return { ...item, id: found?.id ?? crypto.randomUUID() };
  });
  if (new Set(rows.map((r) => r.id)).size !== rows.length) throw new Error('DUPLICATE_INPUT');
  if (
    rows.some((row) =>
      current.results.some(
        (old) => old.id !== row.id && old.normalized_name === normalizeText(row.name),
      ),
    )
  )
    throw new Error('CONFLICT');
  const same =
    m.project.brandName === input.brandName &&
    m.project.canonicalDomain === input.canonicalDomain &&
    current.results.filter((r) => !r.archived_at).length === rows.length &&
    rows.every((r) =>
      current.results.some(
        (old) =>
          old.id === r.id &&
          old.name === r.name &&
          old.canonical_domain === r.canonicalDomain &&
          !old.archived_at,
      ),
    );
  if (same) return c.json({ data: await projectPayload(c.env, c.get('userId')) });
  const changes = [
    sql(
      c.env,
      `UPDATE projects SET brand_name=?,canonical_domain=?,context_version=context_version+1 WHERE id=? AND mutation_key=?`,
      input.brandName,
      input.canonicalDomain,
      m.project.id,
      m.key,
    ),
    sql(
      c.env,
      `UPDATE competitors SET archived_at=?,updated_at=? WHERE project_id=? AND ${m.guard}`,
      m.now,
      m.now,
      m.project.id,
    ),
  ];
  for (const item of rows)
    changes.push(
      sql(
        c.env,
        `INSERT INTO competitors(id,project_id,name,normalized_name,canonical_domain,created_at,updated_at,archived_at)
    SELECT ?,?,?,?,?,?,?,NULL WHERE ${m.guard} ON CONFLICT(id) DO UPDATE SET name=excluded.name,normalized_name=excluded.normalized_name,canonical_domain=excluded.canonical_domain,updated_at=excluded.updated_at,archived_at=NULL`,
        item.id,
        m.project.id,
        item.name,
        normalizeText(item.name),
        item.canonicalDomain,
        m.now,
        m.now,
      ),
    );
  changes.push(
    sql(
      c.env,
      `UPDATE scan_run_items SET status='cancelled',terminal_reason='configuration_changed' WHERE status='pending' AND run_id IN (SELECT id FROM scan_runs WHERE project_id=?) AND ${m.guard}`,
      m.project.id,
    ),
  );
  await checkedBatch(c.env, m.claim, changes);
  return c.json({ data: await projectPayload(c.env, c.get('userId')) });
});
v2Routes.get('/project/markets', async (c) =>
  c.json({ data: await readProjectMarkets(c.env, c.get('userId')) }),
);
v2Routes.patch('/project/markets', async (c) => {
  const input = parsed(
    z.object({ markets: z.unknown(), expectedContextVersion: z.number().int().positive() }),
    await readJson(c.req.raw),
  );
  const markets = await resolveMarkets(c.env, c.get('userId'), input.markets);
  const m = await mutation(c.env, c.get('userId'));
  if (input.expectedContextVersion !== m.project.contextVersion) throw new Error('CONFLICT');
  const before = await readProjectMarkets(c.env, c.get('userId'));
  const same =
    before.markets.length === markets.length &&
    markets.every((x) =>
      before.markets.some((b) => b.marketId === x.marketId && b.isPrimary === x.isPrimary),
    );
  if (same) return c.json({ data: before });
  await checkedBatch(c.env, m.claim, [
    sql(
      c.env,
      `UPDATE projects SET context_version=context_version+1 WHERE id=? AND mutation_key=?`,
      m.project.id,
      m.key,
    ),
    ...marketStatements(c.env, m.project.id, markets, m.now, m.guard),
    sql(
      c.env,
      `UPDATE scan_run_items SET status='cancelled',terminal_reason='configuration_changed' WHERE status='pending' AND run_id IN (SELECT id FROM scan_runs WHERE project_id=?) AND ${m.guard}`,
      m.project.id,
    ),
  ]);
  return c.json({ data: await readProjectMarkets(c.env, c.get('userId')) });
});
v2Routes.get('/questions', async (c) =>
  c.json({ data: await questionRows(c.env, c.get('userId')) }),
);
v2Routes.post('/questions', async (c) => {
  const input = parsed(
    z.object({
      text: questionText,
      marketId: z
        .string()
        .regex(/^[A-Za-z]{2}-[A-Za-z]{2}$/)
        .optional(),
    }),
    await readJson(c.req.raw),
  );
  if (!(await paidAccess(c.env, c.get('userId')))) throw new Error('PAID_ACCESS_REQUIRED');
  const m = await mutation(c.env, c.get('userId'));
  // Optional market ("DE-de"): must be one of the project's active markets.
  const market = parseMarketId(input.marketId ?? '');
  const marketCode = market ? marketId(market.country, market.language) : '';
  if (
    input.marketId &&
    !(await sql(
      c.env,
      `SELECT id FROM project_markets WHERE project_id=? AND country||'-'||language=? AND enabled=1`,
      m.project.id,
      marketCode,
    ).first())
  )
    throw new Error('PROMPT_MARKET_INVALID');
  const limit = await activePromptLimit(c.env, c.get('userId'));
  const existing = await sql(
    c.env,
    'SELECT id FROM prompts WHERE project_id=? AND normalized_text=?',
    m.project.id,
    normalizeText(input.text),
  ).first();
  if (existing)
    return c.json(
      { error: { code: 'QUESTION_EXISTS', message: errorMessages.QUESTION_EXISTS, existing } },
      409,
    );
  const id = crypto.randomUUID();
  const outcome = await c.env.DB.batch([
    m.claim,
    sql(
      c.env,
      `INSERT INTO prompts(id,project_id,text,normalized_text,enabled,created_at,updated_at,market_id,source)
    SELECT ?,?,?,?,1,?,?,(SELECT id FROM project_markets WHERE project_id=? AND country||'-'||language=? AND enabled=1),'user' WHERE ${m.guard} AND (SELECT count(*) FROM prompts WHERE project_id=? AND enabled=1 AND archived_at IS NULL)<min(?,(SELECT ${planLimitSql(c.env, 'promptLimit')} FROM projects p WHERE p.id='${m.project.id}'))`,
      id,
      m.project.id,
      input.text,
      normalizeText(input.text),
      m.now,
      m.now,
      m.project.id,
      marketCode,
      m.project.id,
      limit,
    ),
  ]);
  if (!outcome[0]?.meta.changes) throw new Error('CONFLICT');
  if (!outcome[1]?.meta.changes) throw new Error('QUESTION_LIMIT');
  return c.json({ data: { id } }, 201);
});
v2Routes.patch('/questions/:id', async (c) => {
  const input = parsed(
    z.object({
      action: z.enum(['pause', 'resume', 'archive']).optional(),
      text: questionText.optional(),
      expectedUpdatedAt: z.iso.datetime(),
    }),
    await readJson(c.req.raw),
  );
  const m = await mutation(c.env, c.get('userId'));
  const q = await drizzle(c.env.DB)
    .select()
    .from(prompts)
    .where(and(eq(prompts.id, c.req.param('id')), eq(prompts.projectId, m.project.id)))
    .get();
  if (!q) throw new Error('QUESTION_NOT_FOUND');
  if (q.updatedAt.toISOString() !== input.expectedUpdatedAt) throw new Error('CONFLICT');
  if (input.text && input.action) throw new Error('VALIDATION_ERROR');
  if (!input.text && !input.action) throw new Error('VALIDATION_ERROR');
  if (input.action === 'resume' && !(await paidAccess(c.env, c.get('userId'))))
    throw new Error('PAID_ACCESS_REQUIRED');
  const limit = input.action === 'resume' ? await activePromptLimit(c.env, c.get('userId')) : 0;
  if (
    input.text &&
    (await sql(
      c.env,
      'SELECT id FROM provider_call_reservations WHERE prompt_id=? LIMIT 1',
      q.id,
    ).first())
  )
    throw new Error('REPLACE_REQUIRED');
  if (
    input.text &&
    (await sql(
      c.env,
      'SELECT id FROM prompts WHERE project_id=? AND normalized_text=? AND id<>?',
      m.project.id,
      normalizeText(input.text),
      q.id,
    ).first())
  )
    throw new Error('QUESTION_EXISTS');
  const query = input.text
    ? sql(
        c.env,
        `UPDATE prompts SET text=?,normalized_text=?,updated_at=? WHERE id=? AND ${m.guard} AND NOT EXISTS(SELECT 1 FROM provider_call_reservations WHERE prompt_id=?)`,
        input.text,
        normalizeText(input.text),
        m.now,
        q.id,
        q.id,
      )
    : sql(
        c.env,
        `UPDATE prompts SET enabled=?,archived_at=?,updated_at=? WHERE id=? AND ${m.guard}
      AND (?<>1 OR (SELECT count(*) FROM prompts WHERE project_id=? AND id<>? AND enabled=1 AND archived_at IS NULL)<min(?,(SELECT ${planLimitSql(c.env, 'promptLimit')} FROM projects p WHERE p.id='${m.project.id}')))`,
        Number(input.action === 'resume'),
        input.action === 'archive' ? m.now : null,
        m.now,
        q.id,
        Number(input.action === 'resume'),
        m.project.id,
        q.id,
        limit,
      );
  const result = await c.env.DB.batch([
    m.claim,
    query,
    sql(
      c.env,
      `UPDATE scan_run_items SET status='cancelled',terminal_reason='question_changed' WHERE prompt_id=? AND status='pending' AND ${m.guard} AND EXISTS(SELECT 1 FROM prompts WHERE id=? AND updated_at=?)`,
      q.id,
      q.id,
      m.now,
    ),
  ]);
  if (!result[0]?.meta.changes) throw new Error('CONFLICT');
  if (!result[1]?.meta.changes) throw new Error(input.text ? 'REPLACE_REQUIRED' : 'QUESTION_LIMIT');
  return c.json({ data: { id: q.id } });
});
v2Routes.post('/questions/:id/replacement', async (c) => {
  const input = parsed(z.object({ text: questionText }), await readJson(c.req.raw));
  if (!(await paidAccess(c.env, c.get('userId')))) throw new Error('PAID_ACCESS_REQUIRED');
  const m = await mutation(c.env, c.get('userId'));
  const q = await drizzle(c.env.DB)
    .select()
    .from(prompts)
    .where(and(eq(prompts.id, c.req.param('id')), eq(prompts.projectId, m.project.id)))
    .get();
  if (!q) throw new Error('QUESTION_NOT_FOUND');
  if (q.enabled && !q.archivedAt) {
    const count = await sql(
      c.env,
      'SELECT count(*) AS n FROM prompts WHERE project_id=? AND enabled=1 AND archived_at IS NULL',
      m.project.id,
    ).first<number>('n');
    if (Number(count) > (await activePromptLimit(c.env, c.get('userId'))))
      throw new Error('QUESTION_LIMIT');
  }
  if (
    await sql(
      c.env,
      'SELECT id FROM prompts WHERE project_id=? AND normalized_text=?',
      m.project.id,
      normalizeText(input.text),
    ).first()
  )
    throw new Error('QUESTION_EXISTS');
  const id = crypto.randomUUID();
  // Replacing an inactive question stays inactive, so replacement cannot bypass the active limit.
  const result = await checkedBatch(c.env, m.claim, [
    sql(
      c.env,
      `UPDATE prompts SET enabled=0,archived_at=?,updated_at=? WHERE id=? AND ${m.guard}
      AND (?=0 OR (SELECT count(*) FROM prompts WHERE project_id=? AND enabled=1 AND archived_at IS NULL)<=(SELECT ${planLimitSql(c.env, 'promptLimit')} FROM projects p WHERE p.id='${m.project.id}'))`,
      m.now,
      m.now,
      q.id,
      Number(q.enabled && !q.archivedAt),
      m.project.id,
    ),
    sql(
      c.env,
      `INSERT INTO prompts(id,project_id,text,normalized_text,enabled,created_at,updated_at,replaces_question_id)
      SELECT ?,?,?,?,?,?,?,? WHERE ${m.guard} AND EXISTS(SELECT 1 FROM prompts WHERE id=? AND archived_at=? AND updated_at=?)`,
      id,
      m.project.id,
      input.text,
      normalizeText(input.text),
      Number(q.enabled && !q.archivedAt),
      m.now,
      m.now,
      q.id,
      q.id,
      m.now,
      m.now,
    ),
    sql(
      c.env,
      `UPDATE scan_run_items SET status='cancelled',terminal_reason='question_replaced' WHERE prompt_id=? AND status='pending' AND ${m.guard} AND EXISTS(SELECT 1 FROM prompts WHERE id=? AND archived_at=? AND updated_at=?)`,
      q.id,
      q.id,
      m.now,
      m.now,
    ),
  ]);
  if (!result[2]?.meta.changes) throw new Error('QUESTION_LIMIT');
  return c.json({ data: { id, replacesQuestionId: q.id } }, 201);
});
v2Routes.get('/questions/:id/history', async (c) => {
  const project = await ownedProject(c.env, c.get('userId'));
  if (!project) throw new Error('PROJECT_NOT_FOUND');
  const q = await drizzle(c.env.DB)
    .select()
    .from(prompts)
    .where(and(eq(prompts.id, c.req.param('id')), eq(prompts.projectId, project.id)))
    .get();
  if (!q) throw new Error('QUESTION_NOT_FOUND');
  let at = Number.MAX_SAFE_INTEGER;
  let id = '\uffff';
  const cursor = c.req.query('cursor');
  if (cursor) {
    try {
      const v = parsed(z.tuple([z.number(), z.string().max(100)]), JSON.parse(atob(cursor)));
      [at, id] = v;
    } catch {
      throw new Error('VALIDATION_ERROR');
    }
  }
  const rows = await sql(
    c.env,
    `SELECT * FROM (
    SELECT id,'observation' AS kind,created_at AS at,'succeeded' AS status,evidence_version AS evidenceVersion,NULL AS failureCode FROM scan_results WHERE project_id=? AND prompt_id=?
    UNION ALL SELECT id,'attempt' AS kind,reserved_at AS at,status,NULL AS evidenceVersion,failure_code AS failureCode FROM provider_call_reservations WHERE project_id=? AND prompt_id=? AND status<>'succeeded'
    ) WHERE at<? OR (at=? AND id<?) ORDER BY at DESC,id DESC LIMIT 21`,
    project.id,
    q.id,
    project.id,
    q.id,
    at,
    at,
    id,
  ).all<{
    id: string;
    kind: string;
    at: number;
    status: string;
    evidenceVersion: string | null;
    failureCode: string | null;
  }>();
  const selected = rows.results.slice(0, 20);
  const last = selected.at(-1);
  return c.json({
    data: {
      question: questionView(q),
      entries: selected.map((r) => ({ ...r, at: new Date(r.at).toISOString() })),
      nextCursor:
        rows.results.length > 20 && last ? btoa(JSON.stringify([last.at, last.id])) : null,
    },
  });
});
v2Routes.get('/observations/:id', async (c) => {
  const data = await observationPayload(
    c.env,
    c.get('userId'),
    c.req.param('id'),
    c.req.query('compareTo'),
  );
  return data
    ? c.json({ data })
    : c.json({ error: { code: 'NOT_FOUND', message: 'Observation not found.' } }, 404);
});
v2Routes.get('/observations/:id/raw', async (c) => {
  const data = await observationPayload(c.env, c.get('userId'), c.req.param('id'));
  if (!data?.observation.capture)
    return c.json({ error: { code: 'NOT_FOUND', message: 'Original response unavailable.' } }, 404);
  c.header('Content-Disposition', 'attachment; filename="observation.json"');
  c.header('X-Content-Type-Options', 'nosniff');
  return c.text(JSON.stringify(data.observation.capture.raw, null, 2));
});
v2Routes.post('/scans', async (c) => {
  const input = parsed(
    z.object({ mode: z.enum(['baseline', 'today']) }),
    await readJson(c.req.raw),
  );
  if (
    input.mode === 'today' &&
    (await userPlan(c.env, c.get('userId')))?.id !== 'legacy_perplexity' &&
    (await c.env.DB.prepare(
      'SELECT s.project_id FROM geo_settings s JOIN projects p ON p.id=s.project_id WHERE p.user_id=?',
    )
      .bind(c.get('userId'))
      .first())
  )
    return c.json(
      {
        error: {
          code: 'GEO_RUN_REQUIRED',
          message: 'Use Monitor Prompts in Overview for a fresh check with your selected engines.',
        },
      },
      409,
    );
  const runId = await startScan(c.env, c.get('userId'), input.mode);
  c.executionCtx.waitUntil(
    processDueScans(c.env, 1).catch(() => {
      console.error(JSON.stringify({ event: 'v2_background_scan_failed', runId }));
    }),
  );
  return c.json({ data: { runId, status: 'pending', statusUrl: `/api/v2/scans/${runId}` } }, 202);
});
v2Routes.get('/scans/:id', async (c) => {
  const data = await readRun(c.env, c.get('userId'), c.req.param('id'));
  return data
    ? c.json({ data })
    : c.json({ error: { code: 'NOT_FOUND', message: 'Scan not found.' } }, 404);
});
v2Routes.post('/trial/cancel', async (c) => {
  await cancelTrial(c.env, c.get('userId'));
  return c.json({ data: { cancelled: true } });
});
export const clientEvent = z.object({
  name: z.enum(['answer_inspected', 'source_opened', 'comparison_inspected']),
  observationId: z.uuid(),
  compareToId: z.uuid().optional(),
  sourceKey: z
    .string()
    .regex(/^\d+:\d+$/)
    .max(40)
    .optional(),
  occurredAt: z.iso.datetime().optional(),
});
v2Routes.post('/events', async (c) => {
  const userId = c.get('userId');
  if (!(await consumeRateLimit(c.env.DB, `v2:events:${userId}`, 60, 60)))
    return c.json({ error: { code: 'RATE_LIMITED', message: 'Try later.' } }, 429);
  const input = parsed(
    z.object({ events: z.array(clientEvent).max(20) }),
    await readJson(c.req.raw),
  );
  const now = new Date();
  const statements: D1PreparedStatement[] = [];
  const project = await ownedProject(c.env, userId);
  if (!project) throw new Error('PROJECT_NOT_FOUND');
  for (const event of input.events) {
    const evidence = await observationPayload(
      c.env,
      userId,
      event.observationId,
      event.compareToId,
    );
    if (!evidence?.observation.capture) continue;
    if (
      event.name === 'source_opened' &&
      !evidence.observation.capture.sources.some((s) => s.key === event.sourceKey)
    )
      continue;
    if (event.name === 'comparison_inspected' && (!event.compareToId || !evidence.delta?.eligible))
      continue;
    const date = now.toISOString().slice(0, 10);
    const dedupeKey = [
      event.name,
      userId,
      event.observationId,
      event.name === 'comparison_inspected'
        ? event.compareToId
        : event.name === 'source_opened'
          ? event.sourceKey
          : '',
      date,
    ].join(':');
    statements.push(
      eventStatement(c.env, {
        name: event.name,
        dedupeKey,
        userId,
        projectId: project.id,
        questionId: evidence.observation.questionId,
        observationId: event.observationId,
        compareToId: event.compareToId,
        source: 'client',
        now,
        occurredAt: event.occurredAt ? new Date(event.occurredAt) : now,
        properties: event.name === 'source_opened' ? { sourceKey: event.sourceKey } : {},
      }),
    );
  }
  if (statements.length) await c.env.DB.batch(statements);
  return c.json({ data: { accepted: statements.length } }, 202);
});

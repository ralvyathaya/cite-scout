import {
  sendCompetitorAlertEmail,
  sendWeeklyDigestEmail,
  type RetentionEmailInput,
} from '../../integrations/resend/email';
import { geoSurfaces, geoEngineSchema } from '../../shared/geo';
import { loadObservations, resolveProject, type ObsRow } from '../mcp/read/common';
import { cleanText, rate } from '../mcp/read/sanitize';
import { orderRuns, tally } from '../mcp/read/visibility';
import { newUnsubscribeToken } from '../routes/email-preferences';
import { eventStatement } from './events';

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
/** Digests and alerts together send at most this many emails per cron tick (Resend free tier). */
const PER_TICK = 20;

interface Candidate {
  projectId: string;
  userId: string;
  brandName: string;
  email: string;
}

/** ISO 8601 week of a UTC date, like "2026-W51". */
export function isoWeek(at: Date): string {
  const d = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const year = d.getUTCFullYear();
  const week = Math.ceil(((d.getTime() - Date.UTC(year, 0, 1)) / DAY_MS + 1) / 7);
  return `${String(year)}-W${String(week).padStart(2, '0')}`;
}

/** Same switch as first-report-email.ts: no key, integrations off or staging sends nothing. */
function resendKey(env: CloudflareBindings): string | null {
  const apiKey = (env.RESEND_API_KEY as string | undefined)?.trim();
  if (!apiKey || env.EXTERNAL_INTEGRATIONS_ENABLED !== 'true' || env.DEPLOYMENT_ENV === 'staging')
    return null;
  return apiKey;
}

/** Creates the preferences row (both emails on) on first send and returns its unsubscribe token. */
async function unsubscribeToken(env: CloudflareBindings, userId: string, at: Date) {
  const token = newUnsubscribeToken();
  await env.DB.prepare(
    'INSERT OR IGNORE INTO email_preferences(user_id,unsubscribe_token,updated_at) VALUES(?,?,?)',
  )
    .bind(userId, token, at.getTime())
    .run();
  const row = await env.DB.prepare(
    'SELECT unsubscribe_token AS token FROM email_preferences WHERE user_id=?',
  )
    .bind(userId)
    .first<{ token: string }>();
  return row?.token ?? null;
}

const percent = (value: number) => `${String(Math.round(value * 100))}%`;
const inWindow = (rows: ObsRow[], end: number) =>
  rows.filter((r) => r.capturedAt > end - WEEK_MS && r.capturedAt <= end);
const engineLabel = (engine: string) => {
  const parsed = geoEngineSchema.safeParse(engine);
  return parsed.success ? geoSurfaces[parsed.data].label : engine;
};

/** Share of usable answers that recommend this competitor, as in mcp/read/competitors.ts. */
export function competitorShare(rows: ObsRow[], competitorId: string): number | null {
  const usable = rows.filter((r) => r.usable);
  const recommended = usable.filter((r) =>
    r.competitorStances.some(
      (s) =>
        s.id === competitorId &&
        (s.stance === 'recommended' || s.stance === 'conditional_recommendation'),
    ),
  ).length;
  return rate(recommended, usable.length);
}

async function trackedCompetitors(env: CloudflareBindings, projectId: string) {
  const { results } = await env.DB.prepare(
    'SELECT id,name FROM competitors WHERE project_id=? AND archived_at IS NULL ORDER BY name LIMIT 50',
  )
    .bind(projectId)
    .all<{ id: string; name: string }>();
  return results.map((c) => ({ id: c.id, name: cleanText(c.name, 100) || 'A competitor' }));
}

/** Email lines for one week of saved answers, or null when nothing could be classified. */
export function digestLines(
  brand: string,
  thisWeek: ObsRow[],
  lastWeek: ObsRow[],
  competitors: { id: string; name: string }[],
): string[] | null {
  const now = tally(thisWeek);
  if (now.rate === null) return null;
  const before = tally(lastWeek);
  const lines = [
    `Here is what AI assistants said about ${brand} in the last 7 days, from your saved CiteScout checks.`,
    `Mention rate: ${percent(now.rate)} of ${String(now.samples)} classified answers named ${brand}${
      before.rate === null
        ? '. There is no earlier week to compare with yet.'
        : `, compared with ${percent(before.rate)} the week before.`
    }`,
  ];
  const engines = Array.from(new Set(thisWeek.map((r) => r.engine))).sort();
  const byEngine = engines.flatMap((engine) => {
    const a = tally(thisWeek.filter((r) => r.engine === engine));
    if (a.rate === null) return [];
    const b = tally(lastWeek.filter((r) => r.engine === engine));
    const points = b.rate === null ? null : Math.round((a.rate - b.rate) * 100);
    const change =
      points === null
        ? 'new this week'
        : points === 0
          ? 'no change'
          : `${points > 0 ? 'up' : 'down'} ${String(Math.abs(points))} points`;
    return [`${engineLabel(engine)} ${percent(a.rate)} (${change})`];
  });
  if (byEngine.length) lines.push(`By engine: ${byEngine.join('; ')}.`);
  const top = competitors
    .map((c) => ({ name: c.name, share: competitorShare(thisWeek, c.id) }))
    .filter((c): c is { name: string; share: number } => c.share !== null && c.share > 0)
    .sort((a, b) => b.share - a.share || a.name.localeCompare(b.name))[0];
  if (top)
    lines.push(
      `Competitor recommended most often: ${top.name}, in ${percent(top.share)} of answers.`,
    );
  lines.push(
    'AI answers change between checks, so small moves from week to week are normal. CiteScout reports what it saw; it does not promise rankings or visibility gains.',
  );
  return lines;
}

/**
 * Monday UTC ticks only: one summary per project per ISO week, for projects with an analysis
 * completed in the last 7 days whose owner has not turned the digest off. The claim
 * `weekly-digest:<projectId>:<week>` is taken first, so a race or a failed send never sends twice.
 * Returns how many emails were attempted.
 */
export async function processWeeklyDigests(
  env: CloudflareBindings,
  at = new Date(),
  limit = PER_TICK,
): Promise<number> {
  const apiKey = resendKey(env);
  if (!apiKey || at.getUTCDay() !== 1 || limit <= 0) return 0;
  const week = isoWeek(at);
  const { results } = await env.DB.prepare(
    `SELECT p.id AS projectId, p.user_id AS userId, p.brand_name AS brandName, u.email AS email
    FROM projects p
    JOIN users u ON u.id = p.user_id
    LEFT JOIN email_preferences ep ON ep.user_id = p.user_id
    WHERE (ep.weekly_digest IS NULL OR ep.weekly_digest = 1)
      AND EXISTS (SELECT 1 FROM geo_processing_attempts a WHERE a.project_id = p.id
        AND a.kind = 'analysis' AND a.state = 'completed' AND a.completed_at >= ?)
      AND NOT EXISTS (SELECT 1 FROM product_events e
        WHERE e.dedupe_key = 'weekly-digest:' || p.id || ':' || ?)
    ORDER BY p.id
    LIMIT ?`,
  )
    .bind(at.getTime() - WEEK_MS, week, limit)
    .all<Candidate>();

  let sent = 0;
  for (const row of results) {
    const claim = await eventStatement(env, {
      name: 'weekly_digest_email',
      dedupeKey: `weekly-digest:${row.projectId}:${week}`,
      userId: row.userId,
      projectId: row.projectId,
      now: at,
    }).run();
    if (claim.meta.changes !== 1) continue;
    try {
      const project = await resolveProject(env, row.userId, row.projectId);
      if (!project) continue;
      const { rows } = await loadObservations(env, project, row.userId, 14, at);
      const brand = project.brandName || 'your brand';
      const lines = digestLines(
        brand,
        inWindow(rows, at.getTime()),
        inWindow(rows, at.getTime() - WEEK_MS),
        await trackedCompetitors(env, row.projectId),
      );
      const token = await unsubscribeToken(env, row.userId, at);
      if (!lines || !token) continue;
      sent++;
      await sendWeeklyDigestEmail({
        ...emailBase(env, apiKey, row.email, token),
        projectId: row.projectId,
        week,
        brandName: brand,
        lines,
      });
    } catch {
      console.error(JSON.stringify({ event: 'weekly_digest_failed', project_id: row.projectId }));
    }
  }
  return sent;
}

function emailBase(
  env: CloudflareBindings,
  apiKey: string,
  to: string,
  unsubscribeToken: string,
): RetentionEmailInput {
  return { apiKey, from: env.RESEND_FROM_EMAIL, to, appUrl: env.APP_URL, unsubscribeToken };
}

/**
 * Tracked competitors whose share of answers in the 7 days ending `now` is above the brand's
 * mention rate, while in the 7 days ending at the previous run it was not. Biggest share first.
 */
export function overtakingCompetitors(
  current: ObsRow[],
  previous: ObsRow[],
  competitors: { id: string; name: string }[],
) {
  const brandNow = tally(current).rate;
  const brandBefore = tally(previous).rate;
  if (brandNow === null || brandBefore === null) return [];
  return competitors
    .map((c) => ({
      ...c,
      share: competitorShare(current, c.id),
      before: competitorShare(previous, c.id),
    }))
    .filter(
      (c): c is { id: string; name: string; share: number; before: number | null } =>
        c.share !== null && c.share > brandNow && (c.before ?? 0) <= brandBefore,
    )
    .map((c) => ({ id: c.id, name: c.name, share: c.share, brandRate: brandNow }))
    .sort((a, b) => b.share - a.share || a.name.localeCompare(b.name));
}

/**
 * After a project's newest analysis settles (no queued or running work left), check once whether a
 * tracked competitor moved ahead of the brand. The check is claimed per settled analysis time, so
 * a quiet project is read once per run, not every tick. At most one alert per project per UTC day
 * (`competitor-alert:<projectId>:<date>`). Returns how many emails were attempted.
 */
export async function processCompetitorAlerts(
  env: CloudflareBindings,
  at = new Date(),
  limit = PER_TICK,
): Promise<number> {
  const apiKey = resendKey(env);
  if (!apiKey || limit <= 0) return 0;
  const day = at.toISOString().slice(0, 10);
  const { results } = await env.DB.prepare(
    `WITH latest AS (
      SELECT project_id, MAX(completed_at) AS newest FROM geo_processing_attempts
      WHERE kind = 'analysis' AND state = 'completed' AND completed_at >= ? AND project_id IS NOT NULL
      GROUP BY project_id
    )
    SELECT p.id AS projectId, p.user_id AS userId, p.brand_name AS brandName, u.email AS email,
      l.newest AS newest
    FROM latest l
    JOIN projects p ON p.id = l.project_id
    JOIN users u ON u.id = p.user_id
    LEFT JOIN email_preferences ep ON ep.user_id = p.user_id
    WHERE (ep.competitor_alerts IS NULL OR ep.competitor_alerts = 1)
      AND NOT EXISTS (SELECT 1 FROM geo_processing_attempts q WHERE q.project_id = p.id
        AND q.kind = 'analysis' AND q.state IN ('queued', 'running'))
      AND NOT EXISTS (SELECT 1 FROM geo_run_items i WHERE i.project_id = p.id
        AND i.status IN ('pending', 'submitting', 'submitted'))
      AND NOT EXISTS (SELECT 1 FROM product_events e
        WHERE e.dedupe_key = 'competitor-alert:' || p.id || ':' || ?)
      AND NOT EXISTS (SELECT 1 FROM product_events c
        WHERE c.dedupe_key = 'competitor-alert-check:' || p.id || ':' || l.newest)
    ORDER BY p.id
    LIMIT ?`,
  )
    .bind(at.getTime() - DAY_MS, day, limit)
    .all<Candidate & { newest: number }>();

  let sent = 0;
  for (const row of results) {
    if (sent >= limit) break;
    const check = await eventStatement(env, {
      name: 'competitor_alert_check',
      dedupeKey: `competitor-alert-check:${row.projectId}:${String(row.newest)}`,
      userId: row.userId,
      projectId: row.projectId,
      now: at,
    }).run();
    if (check.meta.changes !== 1) continue;
    try {
      const project = await resolveProject(env, row.userId, row.projectId);
      if (!project) continue;
      const { rows } = await loadObservations(env, project, row.userId, 30, at);
      const [, previousRun] = orderRuns(rows);
      if (!previousRun) continue;
      const [top] = overtakingCompetitors(
        inWindow(rows, at.getTime()),
        inWindow(rows, previousRun.at),
        await trackedCompetitors(env, row.projectId),
      );
      if (!top) continue;
      const claim = await eventStatement(env, {
        name: 'competitor_alert_email',
        dedupeKey: `competitor-alert:${row.projectId}:${day}`,
        userId: row.userId,
        projectId: row.projectId,
        now: at,
      }).run();
      if (claim.meta.changes !== 1) continue;
      const token = await unsubscribeToken(env, row.userId, at);
      if (!token) continue;
      const brand = project.brandName || 'your brand';
      sent++;
      await sendCompetitorAlertEmail({
        ...emailBase(env, apiKey, row.email, token),
        projectId: row.projectId,
        day,
        brandName: brand,
        competitorName: top.name,
        lines: [
          `${top.name} was recommended in ${percent(top.share)} of the AI answers CiteScout saved for ${brand} in the last 7 days. ${brand} was named in ${percent(top.brandRate)}.`,
          `Before your latest check, ${brand} was ahead of ${top.name}.`,
          'This is what CiteScout saw in saved answers, not a ranking. AI answers change between checks, so it can move back.',
        ],
      });
    } catch {
      console.error(
        JSON.stringify({ event: 'competitor_alert_failed', project_id: row.projectId }),
      );
    }
  }
  return sent;
}

/** Cron step: digests first, then alerts, sharing one per-tick send budget. */
export async function processRetentionEmails(env: CloudflareBindings, at = new Date()) {
  // If the digest step fails its send count is unknown, so alerts wait for the next tick.
  const digests = await processWeeklyDigests(env, at, PER_TICK).catch(() => PER_TICK);
  await processCompetitorAlerts(env, at, PER_TICK - digests);
}

import { belongsToDomain } from '../../../domain/geo-classification';
import { cleanText, hostOf } from './sanitize';

export interface ReadOptions {
  /** Look-back window in days. Default 30, max 90. */
  days?: number;
  /** Test hook / clock. */
  at?: Date;
}

export interface ProjectRef {
  id: string;
  brandName: string;
  domain: string;
  contextVersion: number;
  onboardingCompletedAt: number | null;
}

// Every read goes through this. userId comes from the authenticated caller; projectId (optional)
// can only narrow to the caller's own project, never widen. A foreign id returns null.
export async function resolveProject(
  env: CloudflareBindings,
  userId: string,
  projectId?: string,
): Promise<ProjectRef | null> {
  const row = await env.DB.prepare(
    `SELECT id,brand_name,canonical_domain,context_version,onboarding_completed_at
     FROM projects WHERE user_id=? ${projectId ? 'AND id=?' : ''} ORDER BY created_at,id LIMIT 1`,
  )
    .bind(userId, ...(projectId ? [projectId] : []))
    .first<{
      id: string;
      brand_name: string;
      canonical_domain: string;
      context_version: number;
      onboarding_completed_at: number | null;
    }>();
  return row
    ? {
        id: row.id,
        brandName: cleanText(row.brand_name),
        domain: cleanText(row.canonical_domain, 253),
        contextVersion: row.context_version,
        onboardingCompletedAt: row.onboarding_completed_at,
      }
    : null;
}

export const windowDays = (opts: ReadOptions | undefined, fallback = 30) =>
  Math.min(Math.max(Math.trunc(opts?.days ?? fallback), 1), 90);
export const iso = (ms: number | null | undefined) =>
  typeof ms === 'number' ? new Date(ms).toISOString() : null;

export type Presence = 'present' | 'absent' | 'ambiguous' | 'unknown' | null;
export interface ObsRow {
  id: string;
  runId: string;
  engine: string;
  capturedAt: number;
  locationCode: number | null;
  languageCode: string | null;
  quality: string | null;
  sources: { canonicalUrl?: string; title?: string | null; referenceLevel?: string }[];
  competitors: { id: string; name: string; domain: string | null }[];
  brandDomain: string | null;
  presence: Presence;
  /** Analysis says the answer is complete and usable (same rule as measurement.metricValues). */
  usable: boolean;
  competitorStances: { id: string; stance: string }[];
}

const MAX_ROWS = 2000;

// Copied from measurement.ts metricRows / actions.ts readAnalyzedGeoEvidence (user-scoped join through
// projects), trimmed to the JSON fields MCP needs. Raw answer text and raw provider JSON are never selected.
export async function loadObservations(
  env: CloudflareBindings,
  project: ProjectRef,
  userId: string,
  days: number,
  at: Date,
): Promise<{ rows: ObsRow[]; truncated: boolean }> {
  const res = await env.DB.prepare(
    `SELECT o.id,o.run_id,o.engine,o.captured_at,
     json_extract(o.context_json,'$.locationCode') AS loc,
     json_extract(o.context_json,'$.languageCode') AS lang,
     json_extract(o.context_json,'$.brand.domain') AS brand_domain,
     json_extract(o.context_json,'$.competitors') AS competitors,
     json_extract(o.capture_json,'$.quality') AS quality,
     json_extract(o.capture_json,'$.sources') AS sources,
     json_extract(a.result_json,'$.classification.brandPresence') AS presence,
     json_extract(a.result_json,'$.classification.scope') AS scope,
     json_extract(a.result_json,'$.classification.answerQuality') AS answer_quality,
     json_extract(a.result_json,'$.classification.competitors') AS stances
     FROM geo_observations o JOIN projects p ON p.id=o.project_id
     LEFT JOIN geo_processing_attempts a ON a.observation_id=o.id AND a.kind='analysis' AND a.state='completed'
     WHERE p.user_id=? AND p.id=? AND o.captured_at>=? AND o.captured_at<=?
     ORDER BY o.captured_at DESC,o.id,a.created_at,a.id LIMIT ${String(MAX_ROWS + 1)}`,
  )
    .bind(userId, project.id, at.getTime() - days * 86_400_000, at.getTime())
    .all<{
      id: string;
      run_id: string;
      engine: string;
      captured_at: number;
      loc: number | null;
      lang: string | null;
      brand_domain: string | null;
      competitors: string | null;
      quality: string | null;
      sources: string | null;
      presence: Presence;
      scope: string | null;
      answer_quality: string | null;
      stances: string | null;
    }>();
  const parse = <T>(json: string | null): T[] => {
    if (!json) return [];
    try {
      const value: unknown = JSON.parse(json);
      return Array.isArray(value) ? (value.filter((v) => v && typeof v === 'object') as T[]) : [];
    } catch {
      return [];
    }
  };
  const seen = new Set<string>();
  const rows: ObsRow[] = [];
  for (const r of res.results.slice(0, MAX_ROWS)) {
    if (seen.has(r.id)) continue; // first completed analysis per observation
    seen.add(r.id);
    rows.push({
      id: r.id,
      runId: r.run_id,
      engine: r.engine,
      capturedAt: r.captured_at,
      locationCode: r.loc,
      languageCode: r.lang,
      quality: r.quality,
      sources: parse(r.sources),
      competitors: parse(r.competitors),
      brandDomain: r.brand_domain,
      presence: r.presence,
      usable: r.quality === 'complete' && r.scope === 'complete' && r.answer_quality === 'usable',
      competitorStances: parse(r.stances),
    });
  }
  return { rows, truncated: res.results.length > MAX_ROWS };
}

/** Market label like "US-en" from project_markets, falling back to the raw location/language. */
export async function marketLabels(env: CloudflareBindings, projectId: string) {
  const res = await env.DB.prepare(
    'SELECT country,language,location_code FROM project_markets WHERE project_id=?',
  )
    .bind(projectId)
    .all<{ country: string; language: string; location_code: number | null }>();
  const byKey = new Map(
    res.results.map((m) => [
      `${String(m.location_code)}:${m.language.toLowerCase()}`,
      cleanText(`${m.country}-${m.language}`, 20),
    ]),
  );
  return (row: ObsRow) =>
    byKey.get(`${String(row.locationCode)}:${(row.languageCode ?? '').toLowerCase()}`) ??
    cleanText(`loc${String(row.locationCode ?? '?')}-${row.languageCode ?? '?'}`, 30);
}

export function sourceRole(
  url: string,
  row: Pick<ObsRow, 'brandDomain' | 'competitors'>,
): 'owned' | 'competitor_owned' | 'third_party' {
  if (belongsToDomain(url, row.brandDomain)) return 'owned';
  if (row.competitors.some((c) => belongsToDomain(url, c.domain))) return 'competitor_owned';
  return 'third_party';
}

export { hostOf };

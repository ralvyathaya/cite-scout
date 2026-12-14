import { loadObservations, resolveProject, windowDays, type ReadOptions } from './common';
import { capList, cleanText, hostOf, rate } from './sanitize';

export interface CompetitorEntry {
  name: string;
  domain: string;
  tracked: boolean;
  /** Analyzed answers where this competitor was recommended or conditionally recommended. */
  recommendedIn: number;
  /** Analyzed answers where the classifier saw the competitor at all. */
  seenIn: number;
  /** recommendedIn / analyzed answers. */
  shareOfAnswers: number | null;
}
export interface CompetitorsResult {
  hasProject: boolean;
  windowDays: number;
  analyzedAnswers: number;
  competitors: CompetitorEntry[];
}

export async function readCompetitors(
  env: CloudflareBindings,
  userId: string,
  projectId?: string,
  opts?: ReadOptions,
): Promise<CompetitorsResult> {
  const days = windowDays(opts);
  const empty = { hasProject: false, windowDays: days, analyzedAnswers: 0, competitors: [] };
  const project = await resolveProject(env, userId, projectId);
  if (!project) return empty;
  // Tracked competitors: copied from read-model.ts projectPayload (active = not archived).
  const tracked = await env.DB.prepare(
    'SELECT id,name,canonical_domain FROM competitors WHERE project_id=? AND archived_at IS NULL ORDER BY name LIMIT 50',
  )
    .bind(project.id)
    .all<{ id: string; name: string; canonical_domain: string | null }>();
  const stats = new Map<string, CompetitorEntry>(
    tracked.results.map((c) => [
      c.id,
      {
        name: cleanText(c.name, 100),
        domain: cleanText(c.canonical_domain, 253),
        tracked: true,
        recommendedIn: 0,
        seenIn: 0,
        shareOfAnswers: null,
      },
    ]),
  );
  const { rows } = await loadObservations(env, project, userId, days, opts?.at ?? new Date());
  const analyzed = rows.filter((r) => r.usable);
  for (const row of analyzed) {
    for (const s of row.competitorStances) {
      if (typeof s.id !== 'string') continue;
      const known = row.competitors.find((c) => c.id === s.id);
      const entry = stats.get(s.id) ?? {
        name: cleanText(known?.name, 100) || 'unknown',
        domain: hostOf(known?.domain ? `https://${known.domain}` : ''),
        tracked: false,
        recommendedIn: 0,
        seenIn: 0,
        shareOfAnswers: null,
      };
      entry.seenIn++;
      if (s.stance === 'recommended' || s.stance === 'conditional_recommendation')
        entry.recommendedIn++;
      stats.set(s.id, entry);
    }
  }
  const list = Array.from(stats.values()).map((e) => ({
    ...e,
    shareOfAnswers: rate(e.recommendedIn, analyzed.length),
  }));
  list.sort(
    (a, b) =>
      b.recommendedIn - a.recommendedIn || b.seenIn - a.seenIn || a.name.localeCompare(b.name),
  );
  return {
    hasProject: true,
    windowDays: days,
    analyzedAnswers: analyzed.length,
    competitors: capList(list),
  };
}

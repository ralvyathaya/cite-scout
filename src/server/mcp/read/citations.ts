import {
  loadObservations,
  resolveProject,
  sourceRole,
  windowDays,
  type ReadOptions,
} from './common';
import { capList, hostOf } from './sanitize';

export interface CitationEntry {
  domain: string;
  role: 'owned' | 'competitor_owned' | 'third_party';
  /** Number of captured answers that cited or returned this domain. */
  answers: number;
  /** Of those, answers where the page was cited in the answer (not only returned by search). */
  citedInAnswer: number;
  engines: string[];
}
export interface CitationsResult {
  hasProject: boolean;
  windowDays: number;
  answersWithSources: number;
  sources: CitationEntry[];
}

// Domains only: no URLs, titles or snippets leave this function. Role logic copied from
// domain/geo-playbooks.ts sourceOpportunities (owned / competitor_owned / third_party).
export async function readCitations(
  env: CloudflareBindings,
  userId: string,
  projectId?: string,
  opts?: ReadOptions,
): Promise<CitationsResult> {
  const days = windowDays(opts);
  const project = await resolveProject(env, userId, projectId);
  if (!project) return { hasProject: false, windowDays: days, answersWithSources: 0, sources: [] };
  const { rows } = await loadObservations(env, project, userId, days, opts?.at ?? new Date());
  const byDomain = new Map<string, CitationEntry>();
  let answersWithSources = 0;
  for (const row of rows) {
    if (row.quality !== 'complete') continue;
    const seen = new Set<string>(),
      cited = new Set<string>();
    for (const source of row.sources) {
      if (typeof source.canonicalUrl !== 'string') continue;
      const domain = hostOf(source.canonicalUrl);
      if (!domain) continue;
      seen.add(domain);
      if (source.referenceLevel !== 'retrieved') cited.add(domain);
      if (!byDomain.has(domain))
        byDomain.set(domain, {
          domain,
          role: sourceRole(source.canonicalUrl, row),
          answers: 0,
          citedInAnswer: 0,
          engines: [],
        });
      const entry = byDomain.get(domain);
      if (entry && !entry.engines.includes(row.engine)) entry.engines.push(row.engine);
    }
    if (seen.size) answersWithSources++;
    for (const d of seen) {
      const entry = byDomain.get(d);
      if (!entry) continue;
      entry.answers++;
      if (cited.has(d)) entry.citedInAnswer++;
    }
  }
  const list = Array.from(byDomain.values()).sort(
    (a, b) =>
      b.citedInAnswer - a.citedInAnswer ||
      b.answers - a.answers ||
      a.domain.localeCompare(b.domain),
  );
  return {
    hasProject: true,
    windowDays: days,
    answersWithSources,
    sources: capList(list).map((e) => ({ ...e, engines: capList(e.engines.sort(), 6) })),
  };
}

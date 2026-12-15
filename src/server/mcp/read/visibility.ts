import {
  loadObservations,
  marketLabels,
  resolveProject,
  windowDays,
  iso,
  type ObsRow,
  type ReadOptions,
} from './common';
import { capList, cleanText, rate } from './sanitize';

export interface Tally {
  samples: number;
  mentions: number;
  rate: number | null;
}
export interface VisibilityGroup {
  key: string;
  latest: Tally;
  previous: Tally | null;
  /** latest.rate - previous.rate, null when either side has no classified answers. */
  delta: number | null;
}
export interface VisibilityResult {
  hasProject: boolean;
  windowDays: number;
  truncated: boolean;
  latestRun: { id: string; at: string } | null;
  previousRun: { id: string; at: string } | null;
  overall: VisibilityGroup | null;
  byMarket: VisibilityGroup[];
  byEngine: VisibilityGroup[];
  note: string;
}

// Same rule as domain/geo-measurement.ts metricValues(): a "mention" sample needs a complete capture,
// a complete+usable analysis and a present/absent verdict. Everything else is excluded, not counted as 0.
export function tally(rows: ObsRow[]): Tally {
  let samples = 0,
    mentions = 0;
  for (const row of rows) {
    if (!row.usable || (row.presence !== 'present' && row.presence !== 'absent')) continue;
    samples++;
    if (row.presence === 'present') mentions++;
  }
  return { samples, mentions, rate: rate(mentions, samples) };
}

/** Runs ordered newest first, by their latest capture time. */
export function orderRuns(rows: ObsRow[]) {
  const runs = new Map<string, { id: string; at: number; rows: ObsRow[] }>();
  for (const row of rows) {
    const run = runs.get(row.runId) ?? { id: row.runId, at: 0, rows: [] };
    run.at = Math.max(run.at, row.capturedAt);
    run.rows.push(row);
    runs.set(row.runId, run);
  }
  return Array.from(runs.values()).sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
}

const NOTE =
  'Mention rate = answers that name the brand / classified answers. Unclassified or failed answers are excluded. AI answers vary between runs; small samples are noisy.';

export async function readVisibility(
  env: CloudflareBindings,
  userId: string,
  projectId?: string,
  opts?: ReadOptions,
): Promise<VisibilityResult> {
  const days = windowDays(opts);
  const empty: VisibilityResult = {
    hasProject: false,
    windowDays: days,
    truncated: false,
    latestRun: null,
    previousRun: null,
    overall: null,
    byMarket: [],
    byEngine: [],
    note: NOTE,
  };
  const project = await resolveProject(env, userId, projectId);
  if (!project) return empty;
  const { rows, truncated } = await loadObservations(
    env,
    project,
    userId,
    days,
    opts?.at ?? new Date(),
  );
  const [latest, previous] = orderRuns(rows);
  if (!latest) return { ...empty, hasProject: true };
  const label = await marketLabels(env, project.id);
  const group = (key: string, pick: (row: ObsRow) => string | null): VisibilityGroup[] => {
    const keys = new Set(latest.rows.map((r) => pick(r) ?? ''));
    return Array.from(keys)
      .sort()
      .map((k) => {
        const l = tally(latest.rows.filter((r) => (pick(r) ?? '') === k));
        const p = previous ? tally(previous.rows.filter((r) => (pick(r) ?? '') === k)) : null;
        return {
          key: cleanText(k || key, 60),
          latest: l,
          previous: p,
          delta:
            l.rate !== null && p?.rate != null ? Math.round((l.rate - p.rate) * 1000) / 1000 : null,
        };
      });
  };
  const overallLatest = tally(latest.rows),
    overallPrev = previous ? tally(previous.rows) : null;
  return {
    hasProject: true,
    windowDays: days,
    truncated,
    latestRun: { id: latest.id, at: iso(latest.at) ?? '' },
    previousRun: previous ? { id: previous.id, at: iso(previous.at) ?? '' } : null,
    overall: {
      key: 'all',
      latest: overallLatest,
      previous: overallPrev,
      delta:
        overallLatest.rate !== null && overallPrev?.rate != null
          ? Math.round((overallLatest.rate - overallPrev.rate) * 1000) / 1000
          : null,
    },
    byMarket: capList(group('unknown', label)),
    byEngine: capList(group('unknown', (r) => r.engine)),
    note: NOTE,
  };
}

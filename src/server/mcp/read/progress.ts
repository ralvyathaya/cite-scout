import { iso, loadObservations, resolveProject, windowDays, type ReadOptions } from './common';
import { capList, cleanText } from './sanitize';
import { orderRuns, tally, type Tally } from './visibility';

export interface ProgressResult {
  hasProject: boolean;
  windowDays: number;
  truncated: boolean;
  /** Oldest first, at most 20 most recent runs. */
  runs: ({ id: string; at: string } & Tally)[];
  /** latest run rate - first run rate in the list, null with fewer than 2 classified runs. */
  change: number | null;
  fixesByStatus: Record<string, number>;
  completedFixes: { id: string; title: string; completedAt: string | null }[];
  note: string;
}

const NOTE =
  'Visibility is noisy and AI answers change slowly. Treat a change as a hint, not proof that a fix worked.';

// Trend is computed from stored captures per run (read only). geo-routes' /trends endpoint is not used
// because measurement.ts readGeoTrends freezes samples (it writes); an MCP read must not write.
export async function readProgress(
  env: CloudflareBindings,
  userId: string,
  projectId?: string,
  opts?: ReadOptions,
): Promise<ProgressResult> {
  const days = windowDays(opts, 90);
  const project = await resolveProject(env, userId, projectId);
  if (!project)
    return {
      hasProject: false,
      windowDays: days,
      truncated: false,
      runs: [],
      change: null,
      fixesByStatus: {},
      completedFixes: [],
      note: NOTE,
    };
  const { rows, truncated } = await loadObservations(
    env,
    project,
    userId,
    days,
    opts?.at ?? new Date(),
  );
  const runs = orderRuns(rows)
    .slice(0, 20)
    .reverse()
    .map((run) => ({ id: run.id, at: iso(run.at) ?? '', ...tally(run.rows) }));
  const rated = runs.filter((r) => r.rate !== null);
  const first = rated[0],
    last = rated.at(-1);
  const counts = await env.DB.prepare(
    `SELECT a.status,count(*) AS n FROM geo_actions a JOIN projects p ON p.id=a.project_id
     WHERE p.user_id=? AND p.id=? GROUP BY a.status`,
  )
    .bind(userId, project.id)
    .all<{ status: string; n: number }>();
  const done = await env.DB.prepare(
    `SELECT a.id,json_extract(a.candidate_json,'$.title') AS title,
     (SELECT max(e.recorded_at) FROM geo_action_events e WHERE e.action_id=a.id AND e.kind='completed') AS completed_at
     FROM geo_actions a JOIN projects p ON p.id=a.project_id
     WHERE p.user_id=? AND p.id=? AND a.status='completed' ORDER BY completed_at DESC LIMIT 20`,
  )
    .bind(userId, project.id)
    .all<{ id: string; title: string | null; completed_at: number | null }>();
  return {
    hasProject: true,
    windowDays: days,
    truncated,
    runs,
    change:
      first && last && first !== last && first.rate !== null && last.rate !== null
        ? Math.round((last.rate - first.rate) * 1000) / 1000
        : null,
    fixesByStatus: Object.fromEntries(counts.results.map((c) => [c.status, c.n])),
    completedFixes: capList(
      done.results.map((d) => ({
        id: cleanText(d.id, 100),
        title: cleanText(d.title),
        completedAt: iso(d.completed_at),
      })),
    ),
    note: NOTE,
  };
}

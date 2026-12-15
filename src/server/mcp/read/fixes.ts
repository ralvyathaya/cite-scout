import { iso, resolveProject } from './common';
import { capList, cleanText, hostOf } from './sanitize';

export interface FixEntry {
  id: string;
  title: string;
  /** 'owned' = change on your site, 'earned' = third-party source. */
  type: string;
  template: string;
  priority: number;
  status: string;
  effort: string;
  targetDomain: string;
  updatedAt: string | null;
}
export interface FixesResult {
  hasProject: boolean;
  total: number;
  fixes: FixEntry[];
}

interface Row {
  id: string;
  status: string;
  updated_at: number;
  title: string | null;
  category: string | null;
  template: string | null;
  priority: number | null;
  effort: string | null;
  target_domain: string | null;
}

// Ordering and scoping copied from actions.ts readGeoActions. Only short structured fields are selected:
// issue, reason, checklist, notes and evidence stay out (they can carry third-party text).
export async function readFixes(
  env: CloudflareBindings,
  userId: string,
  projectId?: string,
): Promise<FixesResult> {
  const project = await resolveProject(env, userId, projectId);
  if (!project) return { hasProject: false, total: 0, fixes: [] };
  const res = await env.DB.prepare(
    `SELECT a.id,a.status,a.updated_at,
     json_extract(a.candidate_json,'$.title') AS title,
     json_extract(a.candidate_json,'$.category') AS category,
     json_extract(a.candidate_json,'$.templateId') AS template,
     CAST(json_extract(a.candidate_json,'$.priority') AS INTEGER) AS priority,
     json_extract(a.candidate_json,'$.effort') AS effort,
     json_extract(a.candidate_json,'$.targetDomain') AS target_domain
     FROM geo_actions a JOIN projects p ON p.id=a.project_id
     WHERE p.user_id=? AND p.id=?
     ORDER BY CASE WHEN a.status IN ('completed','dismissed') THEN 1 ELSE 0 END,
     CAST(json_extract(a.candidate_json,'$.priority') AS INTEGER),a.updated_at DESC,a.id LIMIT 100`,
  )
    .bind(userId, project.id)
    .all<Row>();
  const fixes = res.results.map((r) => ({
    id: cleanText(r.id, 100),
    title: cleanText(r.title),
    type: cleanText(r.category, 20),
    template: cleanText(r.template, 60),
    priority: r.priority ?? 3,
    status: r.status,
    effort: cleanText(r.effort, 60),
    targetDomain: hostOf(r.target_domain ? `https://${r.target_domain}` : ''),
    updatedAt: iso(r.updated_at),
  }));
  return { hasProject: true, total: fixes.length, fixes: capList(fixes) };
}

import { mcpEntitlement } from '../entitlement';
import { iso, resolveProject } from './common';
import { capList, cleanText } from './sanitize';

export interface WhoamiResult {
  /** Masked, e.g. "a***@example.com". */
  email: string;
  plan: { id: string; name: string } | null;
  paid: boolean;
  allowed: boolean;
  reasons: string[];
  hasProject: boolean;
  projectId: string | null;
}

export const maskEmail = (email: string) => {
  const [name = '', domain = ''] = email.split('@');
  return cleanText(`${name.slice(0, 1)}***@${domain}`, 100);
};

export async function readWhoami(env: CloudflareBindings, userId: string): Promise<WhoamiResult> {
  const user = await env.DB.prepare('SELECT email FROM users WHERE id=?')
    .bind(userId)
    .first<{ email: string }>();
  const [entitlement, project] = await Promise.all([
    mcpEntitlement(env, userId),
    resolveProject(env, userId),
  ]);
  return {
    email: maskEmail(user?.email ?? ''),
    ...entitlement,
    hasProject: Boolean(project),
    projectId: project?.id ?? null,
  };
}

export interface BrandStatusResult {
  hasProject: boolean;
  project: { id: string; brandName: string; domain: string } | null;
  onboarding: { completed: boolean; completedAt: string | null };
  plan: { id: string; name: string } | null;
  markets: { market: string; primary: boolean }[];
  promptCount: number;
  competitorCount: number;
  lastScan: { at: string | null; status: string | null };
}

// Copied from read-model.ts projectPayload (project, active competitors, prompts), geo-store.ts
// readProjectMarkets (enabled markets) and readGeoRunHistory (latest run).
export async function readBrandStatus(
  env: CloudflareBindings,
  userId: string,
  projectId?: string,
): Promise<BrandStatusResult> {
  const project = await resolveProject(env, userId, projectId);
  const entitlement = await mcpEntitlement(env, userId);
  if (!project)
    return {
      hasProject: false,
      project: null,
      onboarding: { completed: false, completedAt: null },
      plan: entitlement.plan,
      markets: [],
      promptCount: 0,
      competitorCount: 0,
      lastScan: { at: null, status: null },
    };
  const [markets, prompts, competitors, run, obs] = await Promise.all([
    env.DB.prepare(
      'SELECT country,language,is_primary FROM project_markets WHERE project_id=? AND enabled=1 ORDER BY is_primary DESC,country,language',
    )
      .bind(project.id)
      .all<{ country: string; language: string; is_primary: number }>(),
    env.DB.prepare(
      'SELECT count(*) AS n FROM prompts WHERE project_id=? AND enabled=1 AND archived_at IS NULL',
    )
      .bind(project.id)
      .first<{ n: number }>(),
    env.DB.prepare(
      'SELECT count(*) AS n FROM competitors WHERE project_id=? AND archived_at IS NULL',
    )
      .bind(project.id)
      .first<{ n: number }>(),
    env.DB.prepare(
      `SELECT r.status FROM scan_runs r JOIN geo_run_snapshots g ON g.run_id=r.id
       WHERE r.project_id=? ORDER BY r.created_at DESC,r.id DESC LIMIT 1`,
    )
      .bind(project.id)
      .first<{ status: string }>(),
    env.DB.prepare('SELECT max(captured_at) AS at FROM geo_observations WHERE project_id=?')
      .bind(project.id)
      .first<{ at: number | null }>(),
  ]);
  return {
    hasProject: true,
    project: { id: project.id, brandName: project.brandName, domain: project.domain },
    onboarding: {
      completed: project.onboardingCompletedAt !== null,
      completedAt: iso(project.onboardingCompletedAt),
    },
    plan: entitlement.plan,
    markets: capList(
      markets.results.map((m) => ({
        market: cleanText(`${m.country}-${m.language}`, 20),
        primary: m.is_primary === 1,
      })),
    ),
    promptCount: prompts?.n ?? 0,
    competitorCount: competitors?.n ?? 0,
    lastScan: { at: iso(obs?.at), status: run?.status ?? null },
  };
}

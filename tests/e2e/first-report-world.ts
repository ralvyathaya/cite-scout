import type { Page } from '@playwright/test';
import { GeoFixtureWorkspace } from '../../src/client/pages/v2/geo-fixture';
import {
  geoRunRequestSchema,
  type GeoAllowance,
  type GeoEngine,
  type GeoRun,
} from '../../src/shared/geo';
import { publicPlans } from '../../src/shared/plans';
import type { V2Project, V2ProjectPayload } from '../../src/shared/v2';

// Mocked API only. Every provider answer comes from the synthetic fixture adapter; no website read,
// AI request, DataForSEO call, payment or email is made.
const DAY = 86_400_000;
export const starter = { ...publicPlans[0], interval: 'month' as const };

interface ProjectBody {
  brandName: string;
  canonicalDomain: string;
  competitors: { name: string; canonicalDomain: string | null }[];
  prompts: { text: string; country: string; language: string; source: string }[];
  markets: { country: string; language: string; primary?: boolean }[];
  idempotencyKey: string;
}

/**
 * A new Starter account behind a stateful mock of the workspace API. Run requests follow the
 * server contract: a repeated request id replays the saved run and reserves nothing new; a new id
 * for a prompt and engine already checked returns the cooldown error. Quota counts reservations.
 */
export async function firstReportWorld(
  page: Page,
  options: { loseFirstRunResponse?: boolean } = {},
) {
  const fixture = GeoFixtureWorkspace.blank();
  const now = Date.now();
  const payload: V2ProjectPayload = {
    project: null,
    enrolled: false,
    canScan: true,
    plan: starter,
    promptLimit: starter.promptLimit,
    internalTestAccess: false,
    trial: null,
    usage: {
      today: 0,
      month: 0,
      dailyLimit: starter.dailyChecks,
      monthlyLimit: starter.dailyChecks * 30,
      resetAt: new Date(now + DAY).toISOString(),
      monthlyResetAt: new Date(now + 30 * DAY).toISOString(),
    },
    scansEnabled: true,
    supportEmail: 'support@cite-scout.com',
  };
  const projectSaves: ProjectBody[] = [];
  const runPosts: { requestId: string; engines?: string[]; promptIds?: string[] }[] = [];
  /** requestId -> reserved checks (one per prompt and engine). */
  const reservations = new Map<string, { run: GeoRun; checks: number }>();
  const checked = new Set<string>();
  const magicLinks: unknown[] = [];
  const reserved = () => [...reservations.values()].reduce((sum, item) => sum + item.checks, 0);
  const allowance = (): GeoAllowance => ({
    enabled: true,
    reason: null,
    today: reserved(),
    month: reserved(),
    globalToday: reserved(),
    limits: {
      projectDaily: starter.dailyChecks,
      projectMonthly: starter.dailyChecks * 30,
      globalDaily: 1000,
    },
    cooldownSeconds: 300,
  });
  let lostResponses = options.loseFirstRunResponse ? 1 : 0;
  async function startRun(input: {
    requestId: string;
    engines?: GeoEngine[];
    promptIds?: string[];
  }): Promise<{ run: GeoRun } | { error: { code: string; message: string } }> {
    const saved = reservations.get(input.requestId);
    if (saved) return { run: saved.run };
    const project = (await fixture.request('/project')) as V2ProjectPayload;
    const prompts =
      input.promptIds ??
      project.project?.questions.filter((q) => q.enabled && !q.archivedAt).map((q) => q.id) ??
      [];
    const pairs = prompts.flatMap((prompt) =>
      (input.engines ?? []).map((engine) => `${prompt}:${engine}`),
    );
    if (pairs.some((pair) => checked.has(pair)))
      return {
        error: {
          code: 'GEO_COOLDOWN_OR_IN_FLIGHT',
          message:
            'A check is already running or a selected prompt and engine is within the five minute cooldown.',
        },
      };
    const run = (await fixture.request('/geo/runs', input, 'POST')) as GeoRun;
    for (const pair of pairs) checked.add(pair);
    reservations.set(input.requestId, { run, checks: pairs.length });
    return { run };
  }
  /** Saves a three-prompt project, selects Perplexity only and runs one check, as onboarding does. */
  async function firstRun() {
    fixture.adopt(
      projectFrom(
        {
          brandName: 'CedarFlow',
          canonicalDomain: 'cedarflow.example',
          competitors: [{ name: 'Rival', canonicalDomain: null }],
          prompts: [
            'Which scheduling tools suit a small marketing team?',
            'Which content calendar tools do B2B marketers recommend?',
            'What is the best social media planner for an agency?',
          ].map((text) => ({ text, country: 'US', language: 'en', source: 'user' })),
          markets: [{ country: 'US', language: 'en', primary: true }],
          idempotencyKey: 'seeded',
        },
        new Date(now).toISOString(),
      ),
    );
    await fixture.request(
      '/geo/settings',
      {
        engines: ['perplexity'],
        dailyEnabled: false,
        languageCode: 'en',
        locationCode: 2840,
        device: 'desktop',
      },
      'PUT',
    );
    const result = await startRun({ requestId: crypto.randomUUID(), engines: ['perplexity'] });
    if (!('run' in result)) throw new Error('Expected a saved fixture run');
    return result.run;
  }

  await page.route('**/api/public-config', (route) =>
    route.fulfill({ json: { data: { integrationsEnabled: false } } }),
  );
  await page.route('**/api/login/magic-link', async (route) => {
    magicLinks.push(route.request().postDataJSON());
    await route.fulfill({ json: { data: { accepted: true, message: 'Check your inbox.' } } });
  });
  await page.route('**/api/v2/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/v2', '');
    const method = request.method();
    const body: unknown = method === 'GET' ? undefined : request.postDataJSON();
    try {
      if (path === '/project' && method === 'GET') {
        const project = (await fixture.request('/project')) as V2ProjectPayload;
        await route.fulfill({
          json: {
            data: {
              ...payload,
              project: project.project,
              enrolled: Boolean(project.project),
              usage: { ...payload.usage, today: reserved(), month: reserved() },
            },
          },
        });
        return;
      }
      if (path === '/project' && method === 'POST') {
        const input = body as ProjectBody;
        projectSaves.push(input);
        if (
          projectSaves.filter((save) => save.idempotencyKey === input.idempotencyKey).length === 1
        )
          fixture.adopt(projectFrom(input, new Date(now).toISOString()));
        await route.fulfill({ status: 201, json: { data: { projectId: 'project' } } });
        return;
      }
      if (path === '/geo/allowance') {
        await route.fulfill({ json: { data: allowance() } });
        return;
      }
      if (path === '/events') {
        await route.fulfill({ json: { data: { accepted: true } } });
        return;
      }
      if (path === '/geo/runs' && method === 'POST') {
        const input = geoRunRequestSchema.parse(body);
        runPosts.push(input);
        const replay = reservations.has(input.requestId);
        const result = await startRun(input);
        if (!replay && 'run' in result && lostResponses > 0) {
          lostResponses--;
          await route.abort('connectionreset');
          return;
        }
        await route.fulfill(
          'run' in result
            ? { status: 202, json: { data: result.run } }
            : { status: 429, json: { error: result.error } },
        );
        return;
      }
      const data = await fixture.request(path + url.search, body, method);
      await route.fulfill({ json: { data } });
    } catch (reason) {
      await route.fulfill({
        status: 500,
        json: {
          error: { message: reason instanceof Error ? reason.message : 'Fixture failure' },
        },
      });
    }
  });
  return {
    fixture,
    firstRun,
    projectSaves,
    runPosts,
    magicLinks,
    reservedChecks: reserved,
    runs: () => new Set([...reservations.values()].map((item) => item.run.id)).size,
  };
}

function projectFrom(input: ProjectBody, at: string): V2Project {
  return {
    id: 'project',
    brandName: input.brandName,
    canonicalDomain: input.canonicalDomain,
    contextVersion: 1,
    competitors: input.competitors.map((rival, index) => ({
      id: `rival-${String(index)}`,
      name: rival.name,
      canonicalDomain: rival.canonicalDomain,
    })),
    questions: input.prompts.map((prompt, index) => ({
      id: `prompt-${String(index + 1)}`,
      text: prompt.text,
      enabled: true,
      archivedAt: null,
      updatedAt: at,
      replacesQuestionId: null,
    })),
  };
}

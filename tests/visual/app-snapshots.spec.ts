import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test, type Page } from '@playwright/test';
import { GeoFixtureWorkspace } from '../../src/client/pages/v2/geo-fixture';
import type { V2ProjectPayload } from '../../src/shared/v2';
import type { GeoObservationPage } from '../../src/shared/geo';
import type { GeoTrial } from '../../src/shared/geo-trial';

// Design-review screenshots of the signed-in app, landing and onboarding.
// Every /api request is answered in the browser from the synthetic GeoFixtureWorkspace (as the
// e2e specs do): no worker data, AI, data-provider or payment call is made.
// Run: npm run build && npm run snap:app   (SNAP_OUT=<dir> to choose the output folder)

const out = process.env.SNAP_OUT ?? join('test-results', 'app-snapshots');
// SNAP_WIDTHS=320,1440 picks other widths.
const widths = process.env.SNAP_WIDTHS?.split(',').map(Number) ?? [375, 768, 1440];
const now = new Date('2026-12-01T10:00:00Z');
const DAY = 86_400_000;

type Scenario =
  | 'seeded'
  | 'empty'
  | 'new-account'
  | 'trial-eligible'
  | 'trial-active'
  | 'loading-shell'
  | 'loading-data'
  | 'error-shell'
  | 'error-data'
  | 'public';

const trialBase: GeoTrial = {
  state: 'eligible',
  engine: 'chatgpt_search',
  startsAt: null,
  expiresAt: null,
  baselineRunId: null,
  followUpRunId: null,
  followUpAt: null,
  checksUsed: 0,
  checksLimit: 6,
};

function emptied(fixture: GeoFixtureWorkspace) {
  // shortcut: clears the fixture's private stores so every endpoint keeps its real shape but has
  // no captures; upgrade to a constructor option if GeoFixtureWorkspace ever gets one.
  const store = fixture as unknown as Record<string, unknown>;
  for (const key of ['observations', 'analyses', 'actions', 'events', 'runs']) store[key] = [];
  (store.samples as Map<string, unknown>).clear();
  return fixture;
}

async function mockApi(page: Page, scenario: Scenario, fixture: GeoFixtureWorkspace) {
  const project = (await fixture.request('/project')) as V2ProjectPayload;
  const never = new Promise<never>(() => undefined);
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const { pathname, search } = new URL(request.url());
    const v2 = pathname.startsWith('/api/v2/') ? pathname.slice('/api/v2'.length) : null;
    const isProject = v2 === '/project';
    if (scenario === 'loading-shell' && isProject) return never;
    if (scenario === 'loading-data' && v2 && !isProject) return never;
    if (
      (scenario === 'error-shell' && isProject) ||
      (scenario === 'error-data' && v2?.startsWith('/geo/'))
    )
      return route.fulfill({
        status: 500,
        json: { error: { code: 'INTERNAL', message: 'Something went wrong. Try again.' } },
      });
    let data: unknown = {};
    if (pathname === '/api/public-config')
      data = {
        geoTrialAvailable: scenario.startsWith('trial') || scenario === 'new-account',
        mcpAvailable: false,
        onboardingSuggestionsAvailable: false,
      };
    else if (pathname === '/api/me')
      data = { user: { id: 'snap-owner', email: 'owner@cedarflow.example' } };
    else if (pathname === '/api/health') data = { ok: true };
    else if (pathname === '/api/billing/status')
      data = await fixture.request('/api/billing/status');
    else if (isProject && request.method() === 'GET') {
      if (scenario === 'new-account')
        data = { ...project, project: null, enrolled: false, canScan: false };
      else if (scenario.startsWith('trial')) data = { ...project, canScan: false, plan: null };
      else data = project;
    } else if (v2 === '/geo/trial' && scenario.startsWith('trial'))
      data =
        scenario === 'trial-active'
          ? {
              ...trialBase,
              state: 'active',
              startsAt: new Date(now.getTime() - 2 * DAY).toISOString(),
              expiresAt: new Date(now.getTime() + 5 * DAY).toISOString(),
              checksUsed: 3,
              baselineRunId: 'trial-baseline',
            }
          : trialBase;
    else if (v2 && request.method() === 'GET') {
      try {
        data = await fixture.request(v2 + search);
      } catch (error) {
        return route.fulfill({
          status: 404,
          json: { error: { message: error instanceof Error ? error.message : 'Not found' } },
        });
      }
    } else if (request.method() !== 'GET') {
      // Snapshots never write: refuse any mutation instead of faking success.
      return route.fulfill({
        status: 403,
        json: { error: { message: 'Snapshot run is read-only.' } },
      });
    }
    return route.fulfill({ json: { data } });
  });
}

async function firstObservation(fixture: GeoFixtureWorkspace) {
  const page = (await fixture.request('/geo/observations?days=30')) as GeoObservationPage;
  return page.observations[0]?.id ?? 'missing';
}
async function firstAction(fixture: GeoFixtureWorkspace) {
  const actions = (await fixture.request('/geo/actions')) as { id: string }[];
  return actions[0]?.id ?? 'missing';
}

interface Shot {
  name: string;
  scenario: Scenario;
  path: string | ((fixture: GeoFixtureWorkspace) => Promise<string>);
  steps?: (page: Page) => Promise<void>;
}

const appRoutes: [string, Shot['path']][] = [
  ['overview', '/app/overview'],
  ['prompts', '/app/questions'],
  ['prompt-detail', '/app/questions/fixture-prompt-0'],
  ['report', '/app/report'],
  ['answers', '/app/observations'],
  ['answer-detail', async (f) => `/app/observations/${await firstObservation(f)}`],
  ['trends', '/app/trends'],
  ['diagnoses', '/app/diagnoses'],
  ['playbook', '/app/playbook'],
  ['playbook-action', async (f) => `/app/playbook/${await firstAction(f)}`],
  ['sources', '/app/sources'],
  ['competitors', '/app/competitors'],
  ['billing', '/app/billing'],
  ['settings', '/app/settings'],
];
const emptyRoutes = new Set([
  'overview',
  'prompts',
  'report',
  'answers',
  'trends',
  'diagnoses',
  'playbook',
  'sources',
  'competitors',
  'billing',
  'settings',
]);
const stateRoutes = new Set(['overview', 'answers', 'sources']);

// The app frame is sized in dvh and scrolls inside, so a full-page shot alone stops at the
// viewport. Grow the viewport until no box hides or spills content, without touching app CSS.
// Landing and onboarding size panels by svh and would grow without end, so they are left alone.
async function growToContent(page: Page) {
  if ((await page.locator('.workspace-shell').count()) === 0) return;
  // A hash link scrolls the page; measure from the top so the shot starts there too.
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    for (const el of document.querySelectorAll('body *')) el.scrollTop = 0;
  });
  for (let round = 0; round < 4; round++) {
    const hidden = await page.evaluate(() => {
      // Only <main> and its ancestors: the frame that clips the page. Lists with their own
      // intended scroll (for example the markets picker) stay as users see them.
      const frame: HTMLElement[] = [];
      for (let el = document.querySelector('main'); el; el = el.parentElement) frame.push(el);
      return Math.max(
        0,
        ...frame.map((el) => el.scrollHeight - el.clientHeight),
        // A dvh-sized frame behind normal page flow would end mid-page in a stitched shot.
        document.documentElement.scrollHeight - window.innerHeight,
      );
    });
    const size = page.viewportSize();
    if (hidden < 2 || !size) return;
    await page.setViewportSize({ width: size.width, height: size.height + hidden });
    await page.waitForTimeout(200);
  }
}

async function click(page: Page, name: string) {
  await page.getByRole('button', { name, exact: true }).click();
  await page.waitForTimeout(200);
}

const shots: Shot[] = [
  { name: 'landing', scenario: 'public', path: '/' },
  { name: 'login', scenario: 'public', path: '/login' },
  { name: 'onboarding-1-website', scenario: 'new-account', path: '/app/onboarding' },
  {
    name: 'onboarding-2-brand',
    scenario: 'new-account',
    path: '/app/onboarding',
    steps: async (page) => {
      await page.getByLabel('Website address', { exact: true }).fill('cedarflow.example');
      await click(page, 'Set up without AI');
      await page.getByLabel('Brand name', { exact: true }).fill('CedarFlow');
      await page.getByLabel('Competitor 1', { exact: true }).fill('Rival');
    },
  },
  {
    name: 'onboarding-3-markets',
    scenario: 'new-account',
    path: '/app/onboarding',
    steps: async (page) => {
      await page.getByLabel('Website address', { exact: true }).fill('cedarflow.example');
      await click(page, 'Set up without AI');
      await page.getByLabel('Brand name', { exact: true }).fill('CedarFlow');
      await page.getByLabel('Competitor 1', { exact: true }).fill('Rival');
      await click(page, 'Looks right');
    },
  },
  {
    name: 'onboarding-4-prompts',
    scenario: 'new-account',
    path: '/app/onboarding',
    steps: async (page) => {
      await page.getByLabel('Website address', { exact: true }).fill('cedarflow.example');
      await click(page, 'Set up without AI');
      await page.getByLabel('Brand name', { exact: true }).fill('CedarFlow');
      await page.getByLabel('Competitor 1', { exact: true }).fill('Rival');
      await click(page, 'Looks right');
      await click(page, 'Write my prompts');
      for (const index of [1, 2, 3]) {
        await page
          .getByLabel('Add your own prompt', { exact: true })
          .fill(`What do buyers compare when selecting tool ${String(index)}?`);
        await click(page, 'Add');
      }
    },
  },
  {
    name: 'onboarding-5-review',
    scenario: 'new-account',
    path: '/app/onboarding',
    steps: async (page) => {
      await page.getByLabel('Website address', { exact: true }).fill('cedarflow.example');
      await click(page, 'Set up without AI');
      await page.getByLabel('Brand name', { exact: true }).fill('CedarFlow');
      await page.getByLabel('Competitor 1', { exact: true }).fill('Rival');
      await click(page, 'Looks right');
      await click(page, 'Write my prompts');
      for (const index of [1, 2, 3]) {
        await page
          .getByLabel('Add your own prompt', { exact: true })
          .fill(`What do buyers compare when selecting tool ${String(index)}?`);
        await click(page, 'Add');
      }
      await click(page, 'Review and finish');
    },
  },
  ...appRoutes.map(([name, path]): Shot => ({ name, scenario: 'seeded', path })),
  {
    // The drawer only exists below 1024px; wider shots show the sidebar instead.
    name: 'nav-drawer',
    scenario: 'seeded',
    path: '/app/observations',
    steps: async (page) => {
      if ((page.viewportSize()?.width ?? 1440) < 1024) await click(page, 'Open navigation');
    },
  },
  {
    name: 'settings-monitoring',
    scenario: 'seeded',
    path: '/app/settings#monitoring',
  },
  ...appRoutes
    .filter(([name]) => emptyRoutes.has(name))
    .map(([name, path]): Shot => ({ name, scenario: 'empty', path })),
  { name: 'overview', scenario: 'trial-eligible', path: '/app/overview' },
  { name: 'overview', scenario: 'trial-active', path: '/app/overview' },
  { name: 'billing', scenario: 'trial-active', path: '/app/billing' },
  { name: 'overview', scenario: 'loading-shell', path: '/app/overview' },
  { name: 'overview', scenario: 'error-shell', path: '/app/overview' },
  ...appRoutes
    .filter(([name]) => stateRoutes.has(name))
    .flatMap(([name, path]): Shot[] => [
      { name, scenario: 'loading-data', path },
      { name, scenario: 'error-data', path },
    ]),
];

for (const width of widths) {
  test.describe(`${String(width)}px`, () => {
    test.use({ viewport: { width, height: width < 768 ? 812 : width < 1440 ? 1024 : 900 } });
    for (const shot of shots) {
      test(`${shot.name} ${shot.scenario}`, async ({ page }) => {
        const fixture = new GeoFixtureWorkspace(new Date(now));
        if (shot.scenario === 'empty') emptied(fixture);
        // The landing page hangs under a frozen clock, and it shows no dates, so it keeps real time.
        if (shot.scenario !== 'public') await page.clock.setFixedTime(now);
        await page.addInitScript(() => {
          sessionStorage.clear();
        });
        await mockApi(page, shot.scenario, fixture);
        const path = typeof shot.path === 'string' ? shot.path : await shot.path(fixture);
        await page.goto(path);
        if (shot.scenario.startsWith('loading')) await page.waitForTimeout(800);
        else await page.waitForLoadState('networkidle');
        if (shot.steps) await shot.steps(page);
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(300);
        await growToContent(page);
        mkdirSync(out, { recursive: true });
        await page.screenshot({
          path: join(out, `${shot.name}__${shot.scenario}__${String(width)}.png`),
          fullPage: true,
          animations: 'disabled',
          caret: 'hide',
        });
        await page.unrouteAll({ behavior: 'ignoreErrors' });
      });
    }
  });
}

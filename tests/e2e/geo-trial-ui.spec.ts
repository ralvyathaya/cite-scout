import { expect, test, type Page } from '@playwright/test';
import { GeoFixtureWorkspace } from '../../src/client/pages/v2/geo-fixture';
import type { V2ProjectPayload } from '../../src/shared/v2';
import type { GeoTrial } from '../../src/shared/geo-trial';

const trial: GeoTrial = {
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

async function mockTrial(page: Page, existingProject = false) {
  const fixture = new GeoFixtureWorkspace();
  const workspace = (await fixture.request('/project')) as V2ProjectPayload;
  let saved = existingProject;
  let status = trial;
  const writes: string[] = [];

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const { pathname, search } = new URL(request.url());
    let data: unknown;
    if (pathname === '/api/public-config') {
      data = {
        geoTrialAvailable: true,
        onboardingSuggestionsAvailable: false,
        integrationsEnabled: false,
      };
    } else if (pathname === '/api/me') {
      data = { user: { id: 'trial-owner', email: 'owner@cedarflow.example' } };
    } else if (pathname === '/api/v2/project' && request.method() === 'POST') {
      writes.push('project');
      saved = true;
      data = { projectId: workspace.project?.id };
    } else if (pathname === '/api/v2/project') {
      data = {
        ...workspace,
        project: saved ? workspace.project : null,
        plan: null,
        canScan: false,
        trial: null,
      };
    } else if (pathname === '/api/v2/geo/trial') {
      data = status;
    } else if (pathname === '/api/v2/geo/trial/start') {
      writes.push('start');
      expect(saved).toBe(true);
      expect(request.postDataJSON()).toEqual({});
      status = {
        ...trial,
        state: 'active',
        startsAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        checksUsed: 3,
        baselineRunId: 'trial-baseline',
      };
      data = status;
    } else if (pathname === '/api/v2/geo/trial/stop') {
      writes.push('stop');
      status = { ...status, state: 'stopped' };
      data = status;
    } else if (pathname.startsWith('/api/v2/geo/runs/trial-baseline')) {
      return route.fulfill({
        status: 404,
        json: { error: { message: 'No captured answers yet.' } },
      });
    } else if (pathname.startsWith('/api/v2/')) {
      data = await fixture.request(pathname.slice('/api/v2'.length) + search);
    } else if (pathname === '/api/billing/status') {
      data = {
        plansEnabled: false,
        checkoutAvailable: false,
        checkoutOptions: [],
        portalAvailable: false,
        subscription: null,
      };
    }
    await route.fulfill({ json: { data } });
  });
  return writes;
}

async function fillSetup(page: Page) {
  await page.getByLabel('Website address', { exact: true }).fill('cedarflow.example');
  await page.getByRole('button', { name: 'Set up without AI', exact: true }).click();
  await page.getByLabel('Brand name', { exact: true }).fill('CedarFlow');
  await page.getByLabel('Competitor 1', { exact: true }).fill('Rival');
  await page.getByRole('button', { name: 'Looks right', exact: true }).click();
  await page.getByRole('button', { name: 'Write my prompts', exact: true }).click();
  for (const index of [1, 2, 3]) {
    await page
      .getByLabel('Add your own prompt', { exact: true })
      .fill(`What do buyers compare when selecting tool ${String(index)}?`);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Review and finish', exact: true }).click();
}

test('a public trial CTA opens signup with the no-card terms and runs nothing', async ({
  page,
}) => {
  const writes = await mockTrial(page);
  await page.goto('/');
  const actions = page.locator('.landing-hero .landing-actions');
  await expect(actions.getByRole('link').first()).toHaveText('Start free trial');
  await expect(actions.getByRole('link')).toHaveCount(1);
  await actions.getByRole('link', { name: 'Start free trial' }).click();
  await expect(page).toHaveURL('/login?mode=signup&trial=1');
  await expect(
    page.getByText('Create a workspace to try ChatGPT Search for 7 days. No card required.'),
  ).toBeVisible();
  expect(writes).toEqual([]);
});

test('setup restores a draft on refresh and only starts the trial after consent', async ({
  page,
}) => {
  const writes = await mockTrial(page);
  await page.goto('/app/onboarding');
  await fillSetup(page);
  await expect(page.getByRole('heading', { name: 'Ready to start' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Ready to start' })).toBeVisible();
  await expect(page.getByText('3 selected', { exact: true })).toBeVisible();
  await expect(page.getByText(/One free trial per account/)).toBeVisible();
  expect(writes).toEqual([]);
  await page.getByRole('button', { name: 'Create workspace & start trial' }).click();
  await expect(page).toHaveURL('/app/overview?geoRun=trial-baseline');
  expect(writes).toEqual(['project', 'start']);
  expect(await page.evaluate(() => sessionStorage.getItem('citescout:onboarding:v1'))).toBeNull();
});

test('saving a project for later leaves trial initiation available from Overview', async ({
  page,
}) => {
  const writes = await mockTrial(page);
  await page.goto('/app/onboarding');
  await fillSetup(page);
  await page.getByRole('button', { name: 'Save for later' }).click();
  await expect(page).toHaveURL('/app/overview');
  expect(writes).toEqual(['project']);
  const offer = page.getByRole('region', { name: 'Start your 7-day trial' });
  await expect(offer).toContainText('One free trial per account.');
  await offer.getByRole('button', { name: 'Start free trial' }).click();
  await expect(page).toHaveURL('/app/overview?geoRun=trial-baseline');
  await expect(page.getByRole('region', { name: 'Your ChatGPT Search trial' })).toContainText(
    '3 of 6',
  );
  expect(writes).toEqual(['project', 'start']);
});

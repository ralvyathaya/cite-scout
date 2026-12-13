import { expect, test, type Page } from '@playwright/test';
import { GeoFixtureWorkspace } from '../../src/client/pages/v2/geo-fixture';

async function newProject(page: Page) {
  const fixture = new GeoFixtureWorkspace();
  const writes: string[] = [];
  let configured = false;
  let captured = false;
  await page.route('**/api/billing/status', (route) =>
    route.fulfill({ json: { data: { plansEnabled: false, checkoutOptions: [] } } }),
  );
  await page.route('**/api/v2/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.slice('/api/v2'.length);
    if (request.method() !== 'GET') {
      writes.push(path);
      if (path === '/geo/settings') configured = true;
      else return route.abort();
    }
    let data = await fixture.request(path + url.search);
    if (path === '/geo/settings') data = { ...(data as object), configured };
    if (!captured) {
      if (path === '/geo/runs') data = { runs: [], dailyOutcomes: [] };
      if (path === '/geo/observations') data = { observations: [], nextCursor: null };
      if (path === '/geo/trends')
        data = {
          ...(data as object),
          captures: 0,
          classifiedCaptures: 0,
          samples: [],
          engineMentions: [],
        };
      if (path === '/geo/actions' || path === '/geo/analyses') data = [];
      if (path === '/geo/allowance')
        data = { ...(data as object), enabled: false, reason: 'PAID_ACCESS_REQUIRED' };
    }
    await route.fulfill({ json: { data } });
  });
  return {
    writes,
    addResult() {
      captured = true;
    },
  };
}

test('the first check guide follows saved milestones without starting a check', async ({
  page,
}) => {
  const project = await newProject(page);
  await page.goto('/app/overview');
  const launcher = page.getByRole('button', { name: /Getting started/ });
  await expect(launcher).toBeInViewport();
  await expect(page.getByRole('region', { name: 'Visibility over time' })).toHaveCount(0);
  await expect(page.getByRole('table', { name: 'Priority work' })).toHaveCount(0);
  await launcher.click();
  const guide = page
    .locator('.workspace-guide-panel, .workspace-guide-dialog')
    .filter({ visible: true });
  await expect(guide.getByText('1 of 4 complete')).toBeVisible();
  await guide.getByRole('link', { name: 'Review your monitoring options' }).click();
  await page.getByRole('link', { name: 'Review monitoring settings' }).click();
  await expect(page).toHaveURL(/\/app\/settings#monitoring$/);
  await page.getByRole('button', { name: 'Save monitoring settings' }).click();
  await page.getByRole('link', { name: 'Continue to Overview' }).click();
  await expect(page.getByText(/New subscriptions are paused/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Explore demo' })).toHaveAttribute('href', '/demo');
  await expect(page.getByRole('button', { name: 'Monitor Prompts' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: /Getting started.*2\/4/ })).toBeInViewport();
  project.addResult();
  await page.reload();
  await expect(page.getByRole('button', { name: /Getting started.*3\/4/ })).toBeInViewport();
  await page.locator('.workspace-answer-link').click();
  await expect(page.getByRole('heading', { name: 'Answer details' })).toBeVisible();
  await expect(guide).toHaveCount(0);
  await page.goto('/app/overview');
  await expect(page.getByRole('region', { name: 'Visibility over time' })).toBeVisible();
  await expect(launcher).toHaveCount(0);
  expect(project.writes).toEqual(['/geo/settings']);
});

test('an empty filter leaves analytics accessible without restarting setup', async ({ page }) => {
  const project = await newProject(page);
  await page.goto('/app/overview?engine=perplexity');
  await expect(page.getByRole('region', { name: 'Visibility over time' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Getting started/ })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Get started with monitoring' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove Perplexity filter' }).click();
  await expect(page.getByRole('button', { name: /Getting started/ })).toBeVisible();
  expect(project.writes).toEqual([]);
});

test('the optional tips support keyboard, dismissal and replay from help', async ({ page }) => {
  const project = await newProject(page);
  await page.goto('/app/overview');
  const guide = page
    .locator('.workspace-guide-panel, .workspace-guide-dialog')
    .filter({ visible: true });
  const launcher = page.getByRole('button', { name: /Getting started/ });
  await launcher.click();
  await guide.getByRole('button', { name: /Show me around/ }).click();
  await expect(guide.getByText('Tip 1 of 3')).toBeVisible();
  await guide.getByRole('button', { name: 'Next' }).click();
  await expect(guide.getByRole('link', { name: 'Sources' })).toHaveAttribute(
    'href',
    '/app/sources',
  );
  await guide.getByRole('button', { name: 'Back' }).click();
  await guide.getByRole('button', { name: 'Skip tips' }).click();
  await guide.getByRole('button', { name: 'Minimize guide' }).focus();
  await page.keyboard.press('Escape');
  await expect(launcher).toBeFocused();
  await launcher.click();
  await guide.getByRole('button', { name: 'Dismiss guide' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Get started with monitoring' })).toBeVisible();
  await expect(guide).toHaveCount(0);
  await page.getByRole('button', { name: 'Help & feedback' }).click();
  await page.getByRole('button', { name: 'Open getting started guide' }).click();
  await guide.getByRole('button', { name: /Show me around/ }).click();
  await guide.getByRole('button', { name: 'Next' }).click();
  await guide.getByRole('button', { name: 'Next' }).click();
  await expect(guide.getByRole('link', { name: 'Action Playbook' })).toHaveAttribute(
    'href',
    '/app/playbook',
  );
  await guide.getByRole('button', { name: 'Done' }).click();
  await expect(guide.getByText('1 of 4 complete')).toBeVisible();
  expect(project.writes).toEqual([]);
});

test('the desktop guide has its own column and can be maximized without hiding the workspace', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'The guide is a bottom sheet on touch layouts');
  await page.setViewportSize({ width: 1280, height: 720 });
  await newProject(page);
  await page.goto('/app/overview');
  const launcher = page.getByRole('button', { name: /Getting started/ });
  await launcher.click();
  const guide = page.getByRole('complementary', { name: 'Getting started' });
  await expect(guide).toBeVisible();
  const panel = await guide.boundingBox();
  const main = await page.getByRole('main').boundingBox();
  expect(panel).not.toBeNull();
  expect(main).not.toBeNull();
  if (!panel || !main) throw new Error('Expected guide and content bounds');
  expect(panel.x).toBeGreaterThanOrEqual(main.x + main.width - 1);
  await guide.getByRole('button', { name: 'Maximize guide' }).click();
  const dialog = page.getByRole('dialog', { name: 'Getting started' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Minimize guide' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(launcher).toBeFocused();
});

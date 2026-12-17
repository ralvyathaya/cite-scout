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
  const launcher = page.getByRole('button', { name: /Setup progress/ });
  await expect(launcher).toBeInViewport();
  await expect(page.getByRole('region', { name: 'Visibility over time' })).toHaveCount(0);
  await expect(page.getByRole('table', { name: 'Priority work' })).toHaveCount(0);
  await launcher.click();
  const guide = page.getByRole('dialog', { name: 'Setup progress' });
  await expect(guide.getByText('1 of 5 complete')).toBeVisible();
  await guide.getByRole('link', { name: 'Review monitoring options' }).click();
  await page.getByRole('link', { name: 'Review monitoring settings' }).click();
  await expect(page).toHaveURL(/\/app\/settings#monitoring$/);
  await page.getByRole('button', { name: 'Save monitoring settings' }).click();
  await page.getByRole('link', { name: 'Continue to Overview' }).click();
  await expect(page.getByText(/New subscriptions are paused/)).toBeVisible();
  await expect(page.getByText(/support@cite-scout\.com to get early access/)).toBeVisible();
  await expect(page.getByRole('main').locator('a[href="/demo"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Monitor Prompts' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: /Setup progress.*2\/5/ })).toBeInViewport();
  project.addResult();
  await page.reload();
  await expect(page.getByRole('button', { name: /Setup progress.*3\/5/ })).toBeInViewport();
  await page.locator('.workspace-answer-link').click();
  await expect(page.getByRole('heading', { name: 'Answer details' })).toBeVisible();
  await expect(guide).toHaveCount(0);
  await page.goto('/app/overview');
  await expect(page.getByRole('region', { name: 'Visibility over time' })).toBeVisible();
  await expect(launcher).toHaveAccessibleName('Setup progress 4/5');
  await launcher.click();
  await guide.getByRole('link', { name: 'Open your first report' }).click();
  await expect(page).toHaveURL(/\/app\/report$/u);
  await expect(page.getByRole('heading', { name: 'AI visibility report' })).toBeVisible();
  await expect(launcher).toHaveAccessibleName('Setup progress 5/5');
  expect(project.writes).toEqual(['/geo/settings']);
});

test('an empty filter leaves analytics accessible without restarting setup', async ({ page }) => {
  const project = await newProject(page);
  await page.goto('/app/overview?engine=perplexity');
  await expect(page.getByRole('region', { name: 'Visibility over time' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Setup progress/ })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Get started with monitoring' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove Perplexity filter' }).click();
  await expect(page.getByRole('button', { name: /Setup progress/ })).toBeVisible();
  expect(project.writes).toEqual([]);
});

test('the optional tips support keyboard, dismissal and replay from help', async ({ page }) => {
  const project = await newProject(page);
  await page.goto('/app/overview');
  const guide = page.getByRole('dialog', { name: 'Setup progress' });
  const launcher = page.getByRole('button', { name: /Setup progress/ });
  await launcher.click();
  await guide.getByRole('button', { name: 'Take a quick tour' }).click();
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
  await guide.getByRole('button', { name: 'Take a quick tour' }).click();
  await guide.getByRole('button', { name: 'Next' }).click();
  await guide.getByRole('button', { name: 'Next' }).click();
  await expect(guide.getByRole('link', { name: 'Action Playbook' })).toHaveAttribute(
    'href',
    '/app/playbook',
  );
  await guide.getByRole('button', { name: 'Done' }).click();
  await expect(guide.getByText('1 of 5 complete')).toBeVisible();
  expect(project.writes).toEqual([]);
});

test('a migrated checklist stays incomplete when its report has no saved answers', async ({
  page,
}) => {
  await newProject(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      'citescout:guide:v1:fixture-project',
      JSON.stringify({ completed: 4, display: 'minimized' }),
    );
  });
  await page.goto('/app/report');
  await expect(page.getByText('No saved answers yet', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Setup progress 4/5' })).toBeVisible();
  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          JSON.parse(
            localStorage.getItem('citescout:guide:v2:fixture-project') ?? 'null',
          ) as unknown,
      ),
    )
    .toEqual({ completed: 4, display: 'minimized', reportOpened: false });
});

test('the desktop guide anchors below its trigger and can be maximized without reflow', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'The guide is a bottom sheet on touch layouts');
  await page.setViewportSize({ width: 1280, height: 720 });
  await newProject(page);
  await page.goto('/app/overview');
  const launcher = page.getByRole('button', { name: /Setup progress/ });
  const start = await launcher.boundingBox();
  const main = page.getByRole('main');
  const before = await main.boundingBox();
  await launcher.click();
  const guide = page.getByRole('dialog', { name: 'Setup progress' });
  await expect(guide).toBeVisible();
  const panel = await guide.boundingBox();
  expect(await main.boundingBox()).toEqual(before);
  if (!panel || !start) throw new Error('Expected guide and trigger bounds');
  expect(panel.y).toBeGreaterThanOrEqual(start.y + start.height);
  expect(Math.abs(panel.x + panel.width - start.x - start.width)).toBeLessThan(16);
  await guide.getByRole('button', { name: 'Maximize guide' }).click();
  const dialog = page.getByRole('dialog', { name: 'Setup progress' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Minimize guide' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(launcher).toBeFocused();
});

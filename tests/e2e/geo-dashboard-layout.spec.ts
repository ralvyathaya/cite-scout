import { expect, test } from '@playwright/test';
import { GeoFixtureWorkspace } from '../../src/client/pages/v2/geo-fixture';
import type { V2ProjectPayload } from '../../src/shared/v2';
import type { GeoObservationPage } from '../../src/shared/geo';

test('selecting older evidence does not change the latest capture summary', async ({ page }) => {
  const fixture = new GeoFixtureWorkspace();
  const latestAt = new Date(Date.now() - 3600_000).toISOString();
  await page.route('**/api/v2/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v2', '') + url.search;
    const data = await fixture.request(path);
    if (url.pathname.endsWith('/geo/observations')) {
      const first = (data as GeoObservationPage).observations[0];
      if (!first) throw new Error('Fixture observation missing');
      first.capturedAt = latestAt;
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto('/app/overview');
  const freshness = page.locator('time');
  await expect(freshness).toHaveAttribute('datetime', latestAt);
  await page
    .getByRole('button', { pressed: false })
    .filter({ hasText: 'complete' })
    .first()
    .click();
  await expect(freshness).toHaveAttribute('datetime', latestAt);
  await expect(freshness).toHaveAttribute('title', /\d{4}/);
});

test('dashboard keeps monitoring and all four summaries above the desktop fold', async ({
  page,
}) => {
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 720 });
    await page.goto('/app/overview?fixture=1');
    await expect(page.getByRole('button', { name: 'Monitor Prompts' })).toBeInViewport();
    for (const label of [
      'Brand mentions',
      'Recommendations',
      'Website references',
      'Opportunities',
    ]) {
      await expect(page.getByRole('main').getByText(label, { exact: true })).toBeInViewport();
    }
    await expect(page.getByRole('heading', { name: 'Performance by engine' })).toBeVisible();
    const chart = await page.getByRole('region', { name: 'Visibility over time' }).boundingBox();
    const engines = await page.getByRole('region', { name: 'Performance by engine' }).boundingBox();
    expect(chart).not.toBeNull();
    expect(engines).not.toBeNull();
    expect(chart?.height).toBe(engines?.height);
    const table = page.getByRole('table', { name: 'Priority work' });
    await expect(table.getByRole('columnheader', { name: 'Evidence' })).toBeVisible();
    await expect(table.getByRole('link', { name: 'View task' }).first()).toHaveAttribute(
      'href',
      /\/app\/playbook\/[^/]+$/u,
    );
    await expect(page.getByText('1. Choose answer engines')).not.toBeVisible();
  }
});

test('header search and notifications open saved workspace items', async ({ page }) => {
  await page.goto('/app/overview?fixture=1');
  const search = page.getByRole('button', { name: 'Search workspace' });
  await search.click();
  const dialog = page.getByRole('dialog', { name: 'Search workspace' });
  const query = dialog.getByRole('searchbox');
  await expect(query).toBeFocused();
  await query.fill('rival.example');
  await dialog.getByRole('link', { name: /^Rival/ }).click();
  await expect(page).toHaveURL(/\/app\/competitors\?q=Rival$/);

  const bell = page.getByRole('button', { name: 'Notifications' });
  await bell.click();
  const notifications = page.getByRole('dialog', { name: 'Notifications' });
  await notifications
    .getByRole('link', { name: /Monitoring completed/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/app\/overview\?geoRun=/);
  await expect(notifications).toBeHidden();
});

test('search opens on tips and recent items and lists pages with icons only once typed', async ({
  page,
  isMobile,
}) => {
  await page.goto('/app/overview?fixture=1');
  const trigger = page.getByRole('button', { name: 'Search workspace' });
  await expect(trigger).toBeVisible();
  const chip = trigger.locator('kbd');
  if (isMobile) await expect(chip).toBeHidden();
  else await expect(chip).toHaveText(/^(Ctrl K|⌘ K)$/u);
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: 'Search workspace' });
  const query = dialog.getByRole('searchbox');
  await expect(query).toBeFocused();
  await expect(dialog.getByText('Search tips', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Pages' })).toHaveCount(0);
  await expect(dialog.getByRole('link')).toHaveCount(0);
  await expect(dialog.getByText('No results found.')).toHaveCount(0);

  await query.fill('zzzz-no-match');
  await expect(dialog.getByText('No results found.')).toBeVisible();

  await query.fill('sett');
  const settings = dialog.getByRole('link', { name: 'Settings', exact: true });
  await expect(settings.locator('svg.lucide-settings')).toHaveCount(1);
  await query.press('Enter');
  await expect(page).toHaveURL(/\/app\/settings$/);
  await expect(dialog).toBeHidden();

  await page.getByRole('button', { name: 'Search workspace' }).click();
  await expect(dialog.getByRole('heading', { name: 'Recent' })).toBeVisible();
  const recent = dialog.getByRole('link', { name: 'Settings', exact: true });
  await expect(recent.locator('svg.lucide-settings')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(recent).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('sources and settings tabs are underline tabs with the blue active state', async ({
  page,
}) => {
  const blue = 'rgb(22, 98, 249)';
  for (const [path, name] of [
    ['/app/sources?fixture=1', 'Sources views'],
    ['/app/settings?fixture=1', 'Settings sections'],
  ] as const) {
    await page.goto(path);
    const tabs = page.getByRole('navigation', { name });
    const active = tabs.locator('a[aria-current]').first();
    await expect(active).toHaveCSS('color', blue);
    await expect(active).toHaveCSS('border-bottom-color', blue);
    await expect(active).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    const other = tabs.locator('a:not([aria-current])').first();
    await expect(other).toHaveCSS('border-bottom-color', 'rgba(0, 0, 0, 0)');
    // Keyboard: the next tab is reachable and Enter makes it the active one.
    const label = await other.innerText();
    await other.focus();
    await page.keyboard.press('Enter');
    await expect(tabs.getByRole('link', { name: label, exact: true })).toHaveAttribute(
      'aria-current',
      /page|location/u,
    );
    await expect(tabs.getByRole('link', { name: label, exact: true })).toHaveCSS('color', blue);
  }
});

test('a workspace without a paid plan shows one billing action and keeps usage in details', async ({
  page,
}) => {
  const fixture = new GeoFixtureWorkspace();
  await page.route('**/api/v2/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v2', '') + url.search;
    let data = await fixture.request(path);
    if (path === '/geo/allowance')
      data = { ...(data as object), enabled: false, reason: 'PAID_ACCESS_REQUIRED' };
    await route.fulfill({ json: { data } });
  });
  await page.goto('/app/overview');
  const reason = page.getByText('Paid plan required for new checks', { exact: true });
  await expect(reason).toHaveCount(1);
  const plans = page.getByRole('link', { name: 'View plans', exact: true });
  await expect(plans).toHaveAttribute('href', '/app/billing');
  await expect(plans).toHaveAttribute('data-variant', 'default');
  await expect(page.getByRole('button', { name: 'Monitor Prompts', exact: true })).toHaveCount(0);
  await expect(page.getByText('Checks used', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Monitoring details', exact: true }).click();
  const details = page.getByRole('dialog', { name: 'Monitoring details', exact: true });
  await expect(details.getByText('Checks used', { exact: true })).toBeVisible();
});

test('overview filters do not silently change the scope of a new monitoring check', async ({
  page,
}) => {
  const fixture = new GeoFixtureWorkspace();
  const submitted: unknown[] = [];
  await page.route('**/api/v2/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/v2', '') + url.search;
    if (request.method() !== 'GET') {
      submitted.push(request.postDataJSON());
      await route.fulfill({
        status: 503,
        json: { error: { message: 'Synthetic check intercepted' } },
      });
      return;
    }
    await route.fulfill({ json: { data: await fixture.request(path) } });
  });
  await page.goto('/app/overview?days=14&engine=perplexity&promptId=fixture-prompt-0');
  await expect(page.getByRole('button', { name: 'Remove Perplexity filter' })).toBeVisible();
  expect(submitted).toEqual([]);
  await page.getByRole('button', { name: 'Monitor Prompts', exact: true }).click();
  await expect(page.getByText('Synthetic check intercepted')).toBeInViewport();
  expect(submitted).toHaveLength(1);
  expect(submitted[0]).toMatchObject({
    engines: ['perplexity', 'google_aio', 'chatgpt_search', 'bing_copilot'],
  });
  expect(submitted[0]).not.toHaveProperty('promptIds');
});

for (const state of ['new owner', 'quota reached', 'inactive prompts'] as const) {
  test(`${state} keeps the monitoring reason, next step and saved evidence accessible`, async ({
    page,
  }, testInfo) => {
    const fixture = new GeoFixtureWorkspace();
    let paidCalls = 0;
    await page.route('**/api/v2/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname.replace('/api/v2', '') + url.search;
      if (request.method() !== 'GET') paidCalls++;
      let data = await fixture.request(path);
      if (path === '/project') {
        const project = data as V2ProjectPayload;
        project.internalTestAccess = state !== 'new owner';
        project.canScan = false;
        if (state === 'inactive prompts' && project.project) {
          project.project.brandName = 'CedarFlow'.repeat(12);
          project.project.canonicalDomain = `${'long-domain-'.repeat(4)}.example`;
          project.project.questions = project.project.questions.map((question) => ({
            ...question,
            enabled: false,
          }));
        }
      }
      if (state === 'new owner') {
        if (path === '/geo/settings') data = { ...(data as object), configured: false };
        if (url.pathname.endsWith('/geo/observations'))
          data = { observations: [], nextCursor: null };
        if (url.pathname.endsWith('/geo/trends'))
          data = { ...(data as object), captures: 0, classifiedCaptures: 0, samples: [] };
        if (path === '/geo/actions' || path === '/geo/analyses') data = [];
        if (path === '/geo/runs') data = { runs: [], dailyOutcomes: [] };
      } else if (state === 'quota reached' && path === '/geo/allowance') {
        data = { ...(data as object), enabled: false, reason: 'GEO_QUOTA_EXCEEDED' };
      }
      await route.fulfill({ json: { data } });
    });
    await page.goto('/app/overview');
    if (state === 'new owner')
      await expect(page.getByRole('button', { name: 'Monitor Prompts' })).toHaveCount(0);
    else await expect(page.getByRole('button', { name: 'Monitor Prompts' })).toBeDisabled();
    if ((page.viewportSize()?.width ?? 1440) < 1024) {
      await page.getByRole('button', { name: 'Open navigation' }).click();
      const drawer = page.getByRole('dialog', { name: 'Workspace navigation' });
      await expect(drawer.getByText('Owner preview', { exact: true })).toHaveCount(0);
      await page.keyboard.press('Escape');
    } else {
      await expect(page.getByText('Owner preview', { exact: true })).toHaveCount(0);
    }
    await expect(page.getByText('Perplexity subscription active', { exact: true })).toHaveCount(0);
    await expect(
      page.getByRole('link', {
        name:
          state === 'new owner'
            ? 'Review monitoring settings'
            : state === 'quota reached'
              ? 'Review monitoring usage'
              : 'Review prompts',
      }),
    ).toBeVisible();
    await expect(page.locator('#geo-monitor-status')).toContainText(
      state === 'new owner'
        ? 'Save monitoring engines'
        : state === 'quota reached'
          ? 'Monitoring allowance reached'
          : 'Add an active prompt',
    );
    await page.getByRole('button', { name: 'Refresh saved evidence' }).click();
    if (state === 'new owner') {
      await expect(
        page.getByRole('heading', { name: 'Get started with monitoring' }),
      ).toBeVisible();
    } else {
      const list = page.getByRole('region', { name: 'Inspect a saved answer' });
      await list.getByRole('button').first().click();
      await expect(
        page.getByRole('dialog', { name: 'Answer evidence' }).getByText('Prompt sent to provider'),
      ).toBeVisible();
      await page.keyboard.press('Escape');
    }
    expect(paidCalls).toBe(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`${state.replaceAll(' ', '-')}.png`),
      fullPage: true,
    });
  });
}

test('initial monitoring defaults can be saved without editing or launching a check', async ({
  page,
}) => {
  const fixture = new GeoFixtureWorkspace();
  let configured = false;
  const writes: string[] = [];
  await page.route('**/api/v2/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.slice('/api/v2'.length);
    if (request.method() !== 'GET') {
      writes.push(path);
      if (path === '/geo/settings') configured = true;
    }
    const data = await fixture.request(path, request.postDataJSON() ?? undefined, request.method());
    await route.fulfill({
      json: {
        data:
          path === '/geo/settings'
            ? {
                ...(data as object),
                configured,
                engines: ['perplexity'],
                dailyEnabled: false,
              }
            : data,
      },
    });
  });
  await page.goto('/app/settings#monitoring');
  const save = page.getByRole('button', { name: 'Save monitoring settings', exact: true });
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByText('Monitoring settings saved', { exact: true })).toBeInViewport();
  await expect(save).toBeDisabled();
  expect(writes).toEqual(['/geo/settings']);
});

test('the outer workspace header aligns with the brand and sidebar selection stays subdued', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'The brand and sidebar control share the desktop shell');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/app/overview?fixture=1');
  const topbar = page.locator('.workspace-topbar');
  const logo = topbar.getByRole('link', { name: 'CiteScout home' });
  const search = topbar.getByRole('button', { name: 'Search workspace' });
  const collapse = topbar.getByRole('button', { name: 'Collapse sidebar' });
  const sidebar = page.getByRole('complementary', { name: 'Workspace sidebar' });
  const panel = await page.locator('.workspace-panel').boundingBox();
  const brand = await logo.boundingBox();
  const control = await search.boundingBox();
  expect(panel).not.toBeNull();
  expect(brand).not.toBeNull();
  expect(control).not.toBeNull();
  if (!panel || !brand || !control) throw new Error('Expected shell bounds');
  expect(brand.y + brand.height / 2).toBeCloseTo(control.y + control.height / 2, 0);
  expect(panel.y).toBeGreaterThan(control.y + control.height);
  const current = sidebar.getByRole('link', { name: 'Overview' });
  await expect(current).toHaveCSS('background-color', 'rgb(233, 235, 239)');
  await expect(current).toHaveCSS('color', 'rgb(17, 24, 39)');
  await expect(current).toHaveCSS('box-shadow', 'none');
  // The brand row and the top bar end on one line, and the sidebar border continues above it.
  const brandRow = await page.locator('.workspace-topbar-brand').boundingBox();
  const tools = await page.locator('.workspace-topbar-tools').boundingBox();
  const aside = await sidebar.boundingBox();
  if (!brandRow || !tools || !aside) throw new Error('Expected top bar bounds');
  expect(brandRow.y + brandRow.height).toBeCloseTo(tools.y + tools.height, 0);
  expect(brandRow.width).toBeCloseTo(aside.width, 0);
  const collapseIcon = await collapse.locator('svg').getAttribute('class');
  await collapse.click();
  const expand = topbar.getByRole('button', { name: 'Expand sidebar' });
  await expect(expand).toBeFocused();
  await expect(sidebar.getByRole('button', { name: 'Expand sidebar' })).toHaveCount(0);
  // Collapsed, the toggle sits in the top bar just before the breadcrumb, with its own icon.
  const crumb = await topbar.getByRole('navigation', { name: 'Breadcrumb' }).boundingBox();
  const toggle = await expand.boundingBox();
  if (!crumb || !toggle) throw new Error('Expected toggle and breadcrumb bounds');
  expect(toggle.x + toggle.width).toBeLessThanOrEqual(crumb.x);
  expect(toggle.x).toBeGreaterThanOrEqual(
    (await page.locator('.workspace-topbar-tools').boundingBox())?.x ?? 0,
  );
  expect(await expand.locator('svg').getAttribute('class')).not.toBe(collapseIcon);
  const compactBrand = await page.locator('.workspace-topbar-brand').boundingBox();
  const compactTools = await page.locator('.workspace-topbar-tools').boundingBox();
  if (!compactBrand || !compactTools) throw new Error('Expected compact top bar bounds');
  expect(compactBrand.y + compactBrand.height).toBeCloseTo(compactTools.y + compactTools.height, 0);
  await page.reload();
  await expect(expand).toBeVisible();
  await expand.click();
  await expect(collapse).toBeFocused();
});

test('saving a recognized .ai competitor displays its official mark', async ({ page }) => {
  const fixture = new GeoFixtureWorkspace();
  const project = (await fixture.request('/project')) as V2ProjectPayload;
  const competitor = project.project?.competitors[0];
  if (!competitor) throw new Error('Expected a saved competitor');
  await page.route('**/api/v2/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v2', '');
    if (path === '/project') {
      if (request.method() === 'PATCH') {
        const draft = request.postDataJSON() as {
          competitors: { name: string; canonicalDomain: string }[];
        };
        const edited = draft.competitors[0];
        if (!edited) throw new Error('Expected a competitor edit');
        Object.assign(competitor, edited);
        await route.fulfill({ json: { data: { saved: true } } });
      } else await route.fulfill({ json: { data: project } });
      return;
    }
    const url = new URL(request.url());
    await route.fulfill({ json: { data: await fixture.request(path + url.search) } });
  });
  await page.goto('/app/settings');
  const identity = page.getByRole('region', { name: 'Workspace identity' });
  const open = identity.getByRole('button', { name: 'Edit brand and competitors' });
  for (const [name, domain, asset] of [
    ['Peec AI', 'peec.ai', 'peec.svg'],
    ['OtterlyAI', 'otterly.ai', 'otterly.png'],
  ] as const) {
    await open.click();
    const editor = page.getByRole('dialog', { name: 'Edit brand and competitors' });
    await editor.getByRole('textbox', { name: 'Competitor 1 name' }).fill(name);
    await editor.getByRole('textbox', { name: 'Competitor 1 domain' }).fill(domain);
    await editor.getByRole('button', { name: 'Save configuration' }).click();
    await expect(editor).toBeHidden();
    const row = identity.getByRole('listitem').filter({ hasText: name });
    const mark = row.locator('img[src="/brand/marks/' + asset + '"]');
    await expect(mark).toBeVisible();
    await expect
      .poll(() => mark.evaluate((img) => (img as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    await expect(open).toBeFocused();
  }
});

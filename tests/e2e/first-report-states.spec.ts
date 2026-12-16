import { expect, test, type Page } from '@playwright/test';
import type { GeoObservation, GeoObservationPage, GeoRun } from '../../src/shared/geo';
import { firstReportWorld } from './first-report-world';

// Simulated provider outcomes on top of the first-report world. Mocked API only: no live scan,
// AI request, DataForSEO call, payment or email.
const DAY = 86_400_000;
type World = Awaited<ReturnType<typeof firstReportWorld>>;

async function configured(page: Page) {
  const world = await firstReportWorld(page);
  const run = await world.firstRun();
  const saved = (await world.fixture.request('/geo/observations')) as GeoObservationPage;
  return { world, run, observations: saved.observations };
}
/** Replaces GET responses whose path starts with `prefix`; later routes win in Playwright. */
async function serve(page: Page, prefix: string, data: (url: URL) => unknown) {
  await page.route(
    (url) => url.pathname.startsWith('/api/v2' + prefix),
    async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      await route.fulfill({ json: { data: data(new URL(route.request().url())) } });
    },
  );
}
const history = (run: GeoRun) => ({
  runs: [
    {
      ...run,
      items: undefined,
      successfulCount: run.items.filter((item) => item.status === 'succeeded').length,
      totalCount: run.items.length,
    },
  ],
  dailyOutcomes: [],
});
const runResponse = (url: URL, run: GeoRun) =>
  url.pathname.endsWith('/geo/runs') ? history(run) : url.pathname.endsWith('/attempts') ? [] : run;
const emptyTrends = () => ({
  version: 'geo-measurement-1',
  asOf: new Date().toISOString(),
  samples: [],
  captures: 0,
  classifiedCaptures: 0,
  method: 'Synthetic fixture data.',
});
async function noEvidence(page: Page) {
  await serve(page, '/geo/observations', () => ({ observations: [], nextCursor: null }));
  await serve(page, '/geo/trends', emptyTrends);
  for (const path of ['/geo/sources', '/geo/actions', '/geo/analyses'])
    await serve(page, path, () => []);
}
const runPosts = (world: World) => world.runPosts.length;

test('a slow provider shows progress, and a second click while it runs starts nothing', async ({
  page,
}) => {
  const { world, run } = await configured(page);
  let slow = true;
  const pending: GeoRun = {
    ...run,
    status: 'running',
    completedAt: null,
    items: run.items.map((item) => ({ ...item, status: 'submitted' })),
  };
  await serve(page, '/geo/runs', (url) => runResponse(url, slow ? pending : run));
  await page.goto(`/app/overview?geoRun=${run.id}`);
  await expect(page.getByText('0 of 3 observations saved · running')).toBeVisible();
  await page.getByRole('button', { name: 'Monitor Prompts' }).click();
  await expect(page.getByText(/A check is already running/u)).toBeVisible();
  expect(world.runs()).toBe(1);
  expect(world.reservedChecks()).toBe(3);
  slow = false;
  // The run page polls every five seconds while the run is pending.
  await expect(page.getByText('3 of 3 observations saved · completed')).toBeVisible({
    timeout: 12_000,
  });
  expect(world.runs()).toBe(1);
  expect(world.reservedChecks()).toBe(3);
});

test('a failed provider saves no answers, explains the next step and never retries by itself', async ({
  page,
}) => {
  const { world, run } = await configured(page);
  const failed: GeoRun = {
    ...run,
    status: 'failed',
    items: run.items.map((item) => ({
      ...item,
      status: 'failed',
      terminalReason: 'The AI engine did not return a result.',
    })),
  };
  await serve(page, '/geo/runs', (url) => runResponse(url, failed));
  await noEvidence(page);
  const before = runPosts(world);
  await page.goto('/app/overview');
  await expect(page.getByText('0 of 3 observations saved · failed')).toBeVisible();
  await expect(
    page.getByText(/No answers were saved in this check\. .*Nothing retries automatically/u),
  ).toBeVisible();
  await page.getByText('Check details', { exact: true }).click();
  await expect(page.getByText('The AI engine did not return a result.')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Monitor Prompts' })).toBeEnabled();
  await page.goto('/app/report');
  const report = page.getByRole('article', { name: 'Executive report' });
  await expect(report.getByText('No saved answers yet', { exact: true })).toBeVisible();
  await expect(report.getByRole('link', { name: 'Review monitoring' })).toBeVisible();
  await expect(report.getByRole('button', { name: 'Export CSV' })).toBeDisabled();
  await expect(report.getByRole('button', { name: 'Print / Save PDF' })).toBeDisabled();
  await page.waitForTimeout(6_000);
  expect(runPosts(world)).toBe(before);
});

test('empty answers and partial analysis are not reported as zero brand mentions', async ({
  page,
}) => {
  const { observations } = await configured(page);
  const empty = observations.map((row): GeoObservation => ({
    ...row,
    capture: { ...row.capture, quality: 'no_feature', answerText: '', sources: [] },
  }));
  await serve(page, '/geo/observations', () => ({ observations: empty, nextCursor: null }));
  await serve(page, '/geo/trends', () => ({
    ...emptyTrends(),
    captures: 3,
    classifiedCaptures: 0,
  }));
  await page.goto('/app/observations');
  const answers = page.getByRole('table', { name: 'Saved answers in the selected scope' });
  await expect(answers.getByText('No AI answer was returned.', { exact: true })).toHaveCount(3);
  await page.goto('/app/report');
  const report = page.getByRole('article', { name: 'Executive report' });
  await expect(
    report.getByText(/There are no eligible daily samples for brand mentions in this scope yet/u),
  ).toBeVisible();
  await expect(report.getByText(/^3 saved answers · 0 usable classifications\./u)).toBeVisible();
  await expect(report.getByText(/mentioned in 0 of/u)).toHaveCount(0);
  await expect(report.getByRole('button', { name: 'Export CSV' })).toBeDisabled();
  await page.goto('/app/overview');
  const summary = page.getByLabel('Monitoring summary');
  await expect(summary.getByText('No eligible samples').first()).toBeVisible();
});

test('partial analysis counts only the classified answers', async ({ page }) => {
  const { world } = await configured(page);
  const full = (await world.fixture.request('/geo/trends?days=7')) as {
    samples: { observationId: string }[];
  };
  const first = full.samples[0]?.observationId;
  await serve(page, '/geo/trends', () => ({
    ...full,
    samples: full.samples.filter((sample) => sample.observationId === first),
    classifiedCaptures: 1,
  }));
  await page.goto('/app/report');
  const report = page.getByRole('article', { name: 'Executive report' });
  await expect(report.getByText(/^3 saved answers · 1 usable classifications\./u)).toBeVisible();
  await expect(report.locator('.report-summary-lead')).toHaveText(
    'Your brand was mentioned in 0 of 1 eligible daily samples.',
  );
});

test('paused monitoring keeps saved answers readable and offers no check', async ({ page }) => {
  const { world } = await configured(page);
  await serve(page, '/geo/allowance', () => ({
    enabled: false,
    reason: 'GEO_SCANS_DISABLED',
    today: 3,
    month: 3,
    globalToday: 3,
    limits: { projectDaily: 15, projectMonthly: 450, globalDaily: 1000 },
    cooldownSeconds: 300,
  }));
  const before = runPosts(world);
  await page.goto('/app/overview');
  await expect(
    page.getByText('New monitoring checks are paused. Saved answers remain readable.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Monitor Prompts' })).toBeDisabled();
  await page.goto('/app/observations');
  await expect(
    page.getByRole('table', { name: 'Saved answers in the selected scope' }).locator('tbody tr'),
  ).toHaveCount(3);
  await page.goto('/app/report');
  await expect(
    page.getByRole('article', { name: 'Executive report' }).getByRole('button', {
      name: 'Export CSV',
    }),
  ).toBeEnabled();
  expect(runPosts(world)).toBe(before);
});

for (const age of [45, 20]) {
  test(`answers only ${String(age)} days old explain the period limit without counting them`, async ({
    page,
  }, testInfo) => {
    const { world, observations } = await configured(page);
    const old = observations.map((row) => ({
      ...row,
      capturedAt: new Date(Date.parse(row.capturedAt) - age * DAY).toISOString(),
    }));
    // Period views find nothing; the unbounded list (no `days`) returns the older answers.
    await noEvidence(page);
    await serve(page, '/geo/observations', (url) => ({
      observations: url.searchParams.has('days') ? [] : old,
      nextCursor: null,
    }));
    const before = runPosts(world);
    const date = new Intl.DateTimeFormat('en', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'UTC',
    }).format(Date.parse(old[0]?.capturedAt ?? ''));
    await page.goto('/app/report');
    const report = page.getByRole('article', { name: 'Executive report' });
    await expect(
      report.getByText('No saved answers in the last 7 days', { exact: true }),
    ).toBeVisible();
    await expect(
      report.getByText(
        `The latest saved answer for this scope is from ${date} UTC. Views cover at most the last 30 days. Older answers are not counted in this period.`,
      ),
    ).toBeVisible();
    await expect(report.getByRole('button', { name: 'Export CSV' })).toBeDisabled();
    await expect(report.getByRole('button', { name: 'Print / Save PDF' })).toBeDisabled();
    await expect(report.locator('.report-summary-lead')).toHaveCount(0);
    if (age > 30) {
      await expect(
        report.getByRole('link', { name: 'Open the latest saved answer' }),
      ).toHaveAttribute('href', `/app/observations/${old[0]?.id ?? ''}`);
      await expect(report.getByRole('link', { name: 'Show the last 30 days' })).toHaveCount(0);
    } else {
      await expect(report.getByRole('link', { name: 'Show the last 30 days' })).toHaveAttribute(
        'href',
        '/app/report?days=30',
      );
    }
    await page.screenshot({
      path: testInfo.outputPath(`old-data-${String(age)}.png`),
      fullPage: true,
    });
    await page.goto('/app/observations?days=14');
    await expect(
      page.getByText('No saved answers in the last 14 days', { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(`from ${date} UTC`, { exact: false })).toBeVisible();
    expect(runPosts(world)).toBe(before);
  });
}

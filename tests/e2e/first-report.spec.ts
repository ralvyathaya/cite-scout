import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { firstReportWorld } from './first-report-world';

// Simulated end to end: a mocked API and the synthetic fixture adapter. No live scan, AI request,
// DataForSEO call, payment or email. One engine, as the live test procedure uses.
const prompts = [
  'Which scheduling tools suit a small marketing team?',
  'Which content calendar tools do B2B marketers recommend?',
  'What is the best social media planner for an agency?',
];
const next = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

async function signUpAndOnboard(page: Page) {
  await page.goto('/login?mode=signup');
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await page.getByLabel('Work email').fill('marketing@cedarflow.example');
  await page.getByRole('button', { name: 'Email my secure link' }).click();
  await expect(page.getByRole('status')).toHaveText('Check your inbox.');
  // The emailed link signs the visitor in and opens onboarding; the mocked session starts there.
  await page.goto('/app/onboarding');
  await expect(page.getByRole('heading', { name: 'Which website should we check?' })).toBeVisible();
  await page.getByLabel('Website address', { exact: true }).fill('cedarflow.example');
  await page.getByRole('button', { name: 'Set up without AI', exact: true }).first().click();
  await page.getByLabel('Brand name', { exact: true }).fill('CedarFlow');
  await page.getByLabel('Competitor 1', { exact: true }).fill('Rival');
  await next(page, 'Looks right');
  await expect(page.getByRole('heading', { name: 'Where do you want to be found?' })).toBeVisible();
  await next(page, 'Write my prompts');
  await expect(page.getByRole('heading', { name: 'Review your prompts' })).toBeVisible();
  for (const text of prompts) {
    await page.getByLabel('Add your own prompt', { exact: true }).fill(text);
    await next(page, 'Add');
  }
  await next(page, 'Review and finish');
  await expect(page.getByRole('heading', { name: 'Ready to start' })).toBeVisible();
  await expect(page.getByText('3 selected', { exact: true })).toBeVisible();
  await next(page, 'Create my project');
}

async function chooseOneEngine(page: Page) {
  await expect(page).toHaveURL(/\/app\/settings#monitoring$/);
  const form = page.getByRole('form', { name: 'Monitoring configuration' });
  for (const engine of ['OpenAI Web Search API', 'Google AI Overview'])
    await form.getByRole('checkbox', { name: engine, exact: true }).uncheck();
  await expect(form.getByRole('checkbox', { name: 'Perplexity', exact: true })).toBeChecked();
  await expect(form.getByText('1 of 4 engine slots selected.')).toBeVisible();
  await expect(
    form.getByText(
      'Daily round: 3 active prompts × 1 engines = 3 checks. Your plan allows 15 per day; manual and scheduled checks share it.',
    ),
  ).toBeVisible();
  await form.getByRole('button', { name: 'Save monitoring settings' }).click();
  await form.getByRole('link', { name: 'Continue to Overview' }).click();
  await expect(page).toHaveURL(/\/app\/overview$/);
}

async function csvRows(page: Page, run: () => Promise<void>) {
  const downloaded = page.waitForEvent('download');
  await run();
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe('citescout-visibility-report.csv');
  const path = await download.path();
  const text = (await readFile(path, 'utf8')).replace(/^\uFEFF/u, '');
  return text
    .trim()
    .split(/\r?\n/u)
    .map((line) => line.split(',').map((cell) => cell.replace(/^"|"$/gu, '')));
}

test('a new account reaches its first report with one engine, and a retried check runs once', async ({
  page,
}, testInfo) => {
  await page.addInitScript(() => {
    const target = window as unknown as { printed: number };
    target.printed = 0;
    window.print = () => {
      target.printed++;
    };
  });
  const world = await firstReportWorld(page, { loseFirstRunResponse: true });
  await signUpAndOnboard(page);
  expect(world.magicLinks).toEqual([
    expect.objectContaining({ email: 'marketing@cedarflow.example' }),
  ]);
  expect(world.projectSaves).toHaveLength(1);
  expect(world.projectSaves[0]?.markets).toEqual([
    { country: 'US', language: 'en', primary: true },
  ]);
  expect(world.projectSaves[0]?.prompts.map((p) => p.text)).toEqual(prompts);
  expect(world.runPosts).toEqual([]);

  await chooseOneEngine(page);
  const start = page.getByRole('region', { name: 'Get started with monitoring' });
  await expect(start.getByLabel('First check cost')).toHaveText(
    'Perplexity · This check uses 3 prompts × 1 engine = 3 checks · 15 of 15 left today',
  );
  expect(world.runPosts).toEqual([]);

  // The first response is lost after the check was saved. The retry sends the same request id,
  // so the saved run is replayed: one run and three checks, not two runs and six.
  await start.getByRole('button', { name: 'Monitor Prompts' }).click();
  await expect(page.getByText('Could not start monitoring')).toBeVisible();
  await start.getByRole('button', { name: 'Monitor Prompts' }).click();
  await expect(page).toHaveURL(/geoRun=/u);
  await expect(page.getByText('3 of 3 observations saved · completed')).toBeVisible();
  expect(world.runPosts).toHaveLength(2);
  expect(world.runPosts[1]).toEqual(world.runPosts[0]);
  expect(world.runPosts[0]).toMatchObject({ engines: ['perplexity'] });
  expect(world.runs()).toBe(1);
  expect(world.reservedChecks()).toBe(3);

  await page.getByRole('button', { name: 'Monitoring details' }).click();
  const details = page.getByRole('dialog', { name: 'Monitoring details' });
  await expect(details.getByText('3 / 15 today · 3 / 450 this month')).toBeVisible();
  await expect(details.getByText(/3 prompts × 1 engine = 3 checks · 12 left today/u)).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto('/app/observations');
  const answers = page.getByRole('table', { name: 'Saved answers in the selected scope' });
  await expect(answers.locator('tbody tr')).toHaveCount(3);
  for (const text of prompts) await expect(answers.getByText(text, { exact: true })).toBeVisible();
  await expect(answers.getByText('Perplexity', { exact: true })).toHaveCount(3);
  await expect(page.getByText('3 answers on this page')).toBeVisible();
  const answerIds = await answers
    .getByRole('link', { name: /View answer/u })
    .evaluateAll((links) =>
      links.map((link) => link.getAttribute('href')?.split('?')[0]?.split('/').at(-1) ?? ''),
    );

  await page.goto('/app/report');
  const report = page.getByRole('article', { name: 'Executive report' });
  await expect(report.getByText('Last 7 days', { exact: true })).toBeVisible();
  await expect(report.getByText('All captured engines', { exact: true })).toBeVisible();
  await expect(report.getByText(/^3 saved answers · 3 usable classifications\./u)).toBeVisible();
  const lead = await report.locator('.report-summary-lead').innerText();
  const [, mentioned, eligible] = /mentioned in (\d+) of (\d+)/u.exec(lead) ?? [];
  // The fixture answers recommend the competitor: zero mentions, which is data, not "no data".
  expect(mentioned).toBe('0');
  expect(Number(eligible)).toBeGreaterThan(0);
  await expect(report.getByText('Rival', { exact: true })).toBeVisible();

  const rows = await csvRows(page, () =>
    report.getByRole('button', { name: 'Export CSV' }).click(),
  );
  const [header, ...samples] = rows;
  expect(header).toContain('Sample date (UTC)');
  const mentions = samples.filter((row) => row[8] === 'Brand mentions');
  expect(String(mentions.length)).toBe(eligible);
  expect(String(mentions.filter((row) => row[9] === 'Yes').length)).toBe(mentioned);
  for (const row of samples) {
    expect(row[0]).toBe('CedarFlow');
    expect(row[1]).toBe('Saved workspace evidence');
    expect(row[2]).toBe('7');
    expect(row[7]).toBe('Perplexity');
    expect(Date.parse(row[6] ?? '')).toBeGreaterThanOrEqual(Date.parse(row[3] ?? ''));
    expect(answerIds).toContain(row[11]?.split('/').at(-1));
  }

  await report.getByRole('button', { name: 'Print / Save PDF' }).click();
  expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
  await page.emulateMedia({ media: 'print' });
  await expect(report.getByRole('button', { name: 'Print / Save PDF' })).toBeHidden();
  await expect(report.getByRole('heading', { name: 'Executive summary' })).toBeVisible();
  await expect(report.getByRole('heading', { name: 'Method and limitations' })).toBeVisible();
  await page.emulateMedia({ media: 'screen' });
  await page.screenshot({ path: testInfo.outputPath('first-report.png'), fullPage: true });

  // Reopening shows the same answers, period, sample count and quota, and starts nothing.
  await page.reload();
  await expect(report.locator('.report-summary-lead')).toHaveText(lead);
  await expect(report.getByText(/^3 saved answers · 3 usable classifications\./u)).toBeVisible();
  await page.goto('/app/observations');
  await expect(answers.locator('tbody tr')).toHaveCount(3);
  await page.goto('/app/overview');
  await page.getByRole('button', { name: 'Monitoring details' }).click();
  await expect(details.getByText('3 / 15 today · 3 / 450 this month')).toBeVisible();
  expect(world.runPosts).toHaveLength(2);
  expect(world.reservedChecks()).toBe(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
});

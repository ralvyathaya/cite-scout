import { expect, test, type Page } from '@playwright/test';
import { legacyPlan } from '../../src/shared/plans';
import type { V2ProjectPayload } from '../../src/shared/v2';
import {
  onboardingSuggestionVersion2,
  promptIntents,
  type OnboardingPromptsSuggestion,
} from '../../src/shared/onboarding';
import { syntheticOnboardingSuggestion } from '../../src/shared/onboarding-fixture';
import { legacyGeoFixture } from './geo-legacy-fixtures';

// Mocked API only: no website read, AI request or provider check is made.
const date = '2026-10-08T12:00:00Z';
const question = {
  id: 'question',
  text: 'Which onboarding tools work for small B2B SaaS teams?',
  enabled: true,
  archivedAt: null,
  updatedAt: date,
  replacesQuestionId: null,
};
const project: V2ProjectPayload = {
  project: {
    id: 'project',
    brandName: 'CedarFlow',
    canonicalDomain: 'cedarflow.example',
    contextVersion: 1,
    competitors: [{ id: 'rival', name: 'Rival', canonicalDomain: null }],
    questions: [question],
  },
  enrolled: true,
  canScan: true,
  internalTestAccess: false,
  trial: null,
  usage: {
    today: 1,
    month: 10,
    dailyLimit: 10,
    monthlyLimit: 350,
    resetAt: date,
    monthlyResetAt: '2026-11-01T00:00:00Z',
  },
  scansEnabled: true,
  supportEmail: 'support@cite-scout.com',
};
const newAccount: V2ProjectPayload = {
  ...project,
  project: null,
  plan: null,
  enrolled: false,
  canScan: false,
  trial: null,
};
const aiPrompt = (i: number) => `Which onboarding tools suit a small team, case ${String(i + 1)}?`;
const suggestion: OnboardingPromptsSuggestion = {
  version: onboardingSuggestionVersion2,
  profile: {
    brandName: 'CedarFlow',
    brandEvidence: syntheticOnboardingSuggestion.draft.brandEvidence,
    category: 'Customer onboarding software',
    audience: 'Small B2B SaaS teams',
    offers: ['Onboarding checklists'],
    siteLanguage: 'en',
    tone: 'plain',
    competitors: [{ name: 'Rival', reason: 'Illustrative alternative.' }],
  },
  source: syntheticOnboardingSuggestion.source,
  markets: [
    {
      marketId: 'US-en',
      country: 'US',
      language: 'en',
      rejected: 0,
      prompts: Array.from({ length: 10 }, (_, i) => ({
        text: aiPrompt(i),
        intent: promptIntents[i % promptIntents.length] ?? 'discovery',
      })),
    },
  ],
  generatedAt: date,
  model: 'synthetic-fixture',
  synthetic: true,
  cached: false,
};

interface ProjectBody {
  brandName: string;
  competitors: { name: string }[];
  prompts: { text: string; country: string; language: string; source: string }[];
  markets: { country: string; language: string; primary?: boolean }[];
  idempotencyKey: string;
}

/**
 * Mocks the workspace API. `POST /project` saves (or fails once with `failFirstSave`);
 * `GET /project` then returns the saved project. Records every non-GET API path.
 */
async function mockWorkspace(page: Page, initial: V2ProjectPayload, failFirstSave = false) {
  const saves: ProjectBody[] = [];
  const mutations: string[] = [];
  let saved = false;
  page.on('request', (request) => {
    if (request.url().includes('/api/') && request.method() !== 'GET')
      mutations.push(new URL(request.url()).pathname);
  });
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    let body: unknown = { data: {} };
    if (url.pathname === '/api/v2/project' && request.method() === 'POST') {
      saves.push(request.postDataJSON() as ProjectBody);
      if (failFirstSave && saves.length === 1) {
        await route.fulfill({
          status: 503,
          json: { error: { message: 'Could not save project. Try again.' } },
        });
        return;
      }
      saved = true;
      await route.fulfill({ status: 201, json: { data: { projectId: 'project' } } });
      return;
    }
    if (url.pathname === '/api/v2/project')
      body = { data: { ...initial, project: saved ? project.project : initial.project } };
    else if (url.pathname.startsWith('/api/v2/geo/'))
      body = { data: legacyGeoFixture(url.pathname, 'project') };
    else if (url.pathname === '/api/billing/status')
      body = {
        data: {
          subscription: null,
          checkoutAvailable: true,
          portalAvailable: false,
          availabilityMessage: null,
        },
      };
    await route.fulfill({ json: body });
  });
  return { saves, mutations };
}

const next = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

async function manualSetup(page: Page, website = 'cedarflow.example') {
  await page.getByLabel('Website address', { exact: true }).fill(website);
  await page.getByRole('button', { name: 'Set up without AI', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Is this your business?' })).toBeVisible();
  await page.getByLabel('Brand name', { exact: true }).fill('CedarFlow');
  await page.getByLabel('Competitor 1', { exact: true }).fill('Rival');
  await next(page, 'Looks right');
  await expect(page.getByRole('heading', { name: 'Where do you want to be found?' })).toBeVisible();
  await next(page, 'Write my prompts');
  await expect(page.getByRole('heading', { name: 'Review your prompts' })).toBeVisible();
  for (const i of [1, 2, 3]) {
    await page
      .getByLabel('Add your own prompt', { exact: true })
      .fill(`Which scheduling tools suit marketing team ${String(i)}?`);
    await next(page, 'Add');
  }
  await next(page, 'Review and finish');
  await expect(page.getByRole('heading', { name: 'Ready to start' })).toBeVisible();
}

test('a new account sets up by hand, retries a failed save with the same request, and lands on Overview', async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === 'mobile') await page.setViewportSize({ width: 320, height: 720 });
  const { saves, mutations } = await mockWorkspace(page, newAccount, true);
  await page.goto('/app/onboarding');
  await expect(page.getByRole('heading', { name: 'Which website should we check?' })).toBeVisible();
  await page.getByLabel('Website address', { exact: true }).fill('not-a-website');
  await page.getByRole('button', { name: 'Set up without AI', exact: true }).first().click();
  await expect(page.getByRole('alert')).toContainText('Enter a valid domain.');
  await manualSetup(page, 'https://www.cedarflow.example/features');
  await expect(page.getByText('cedarflow.example', { exact: true })).toBeVisible();
  await next(page, 'Create my project');
  await expect(page.getByRole('alert')).toContainText('Could not save project. Try again.');
  await next(page, 'Create my project');
  await expect(page).toHaveURL(/\/app\/overview$/);
  expect(saves).toHaveLength(2);
  expect(saves[0]).toEqual(saves[1]);
  expect(saves[0]).toMatchObject({
    brandName: 'CedarFlow',
    canonicalDomain: 'cedarflow.example',
    competitors: [{ name: 'Rival', canonicalDomain: null }],
    markets: [{ country: 'US', language: 'en', primary: true }],
  });
  expect(saves[0]?.prompts).toHaveLength(3);
  expect(saves[0]?.prompts.every((p) => p.source === 'user' && p.country === 'US')).toBe(true);
  expect(mutations.filter((path) => /\/(scans|geo\/runs|onboarding)/.test(path))).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
});

test('the AI stage shimmer is static under reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockWorkspace(page, newAccount);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v2/onboarding/suggestions', async (route) => {
    await pending;
    await route.fulfill({ json: { data: suggestion } });
  });
  await page.goto('/app/onboarding');
  await page.getByLabel('Website address', { exact: true }).fill('cedarflow.example');
  await next(page, 'Read my website');
  const shimmer = page.locator('.onb-progress .onb-shimmer');
  await expect(shimmer).toHaveText('Reading your homepage');
  expect(await shimmer.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
  release();
  await expect(page.getByRole('heading', { name: 'Is this your business?' })).toBeVisible();
});

test('AI setup shows progress, fills an editable draft, and saves the edited prompts with their market', async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === 'mobile') await page.setViewportSize({ width: 320, height: 720 });
  const { saves, mutations } = await mockWorkspace(page, newAccount);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const inputs: unknown[] = [];
  await page.route('**/api/v2/onboarding/suggestions', async (route) => {
    inputs.push(route.request().postDataJSON());
    await pending;
    await route.fulfill({ json: { data: suggestion } });
  });
  await page.goto('/app/onboarding');
  await page.getByLabel('Website address', { exact: true }).fill('cedarflow.example');
  await next(page, 'Read my website');
  const progress = page.getByRole('status').filter({ hasText: 'Reading your homepage' });
  await expect(progress).toBeVisible();
  await expect(progress).toContainText('Finding competitors');
  await expect(progress).toContainText('Writing prompts for United States (English)');
  // Only the active stage shimmers.
  await expect(progress.locator('.onb-shimmer')).toHaveCount(1);
  await expect(progress.locator('.onb-shimmer')).toHaveText('Reading your homepage');
  await expect(page.getByLabel('Website address', { exact: true })).toBeDisabled();
  expect(saves).toEqual([]);
  release();
  await expect(page.getByRole('heading', { name: 'Is this your business?' })).toBeVisible();
  await expect(page.getByText('Example result. No website or AI request was made.')).toBeVisible();
  await expect(page.getByLabel('Brand name', { exact: true })).toHaveValue('CedarFlow');
  await expect(page.getByLabel('Competitor 1', { exact: true })).toHaveValue('Rival');
  // The AI's reason comes with the same response; it is hidden once the name is edited.
  const reason = page.getByText('Why: Illustrative alternative.', { exact: true });
  await expect(reason).toBeVisible();
  await expect(page.getByLabel('Competitor 1', { exact: true })).toHaveAccessibleDescription(
    'Why: Illustrative alternative.',
  );
  // Each competitor has a logo slot: a globe for unknown names, a bundled mark when one matches.
  const firstRow = page
    .locator('.onb-add-row')
    .filter({ has: page.getByLabel('Competitor 1', { exact: true }) });
  await expect(firstRow.locator('[data-brand-slot] svg')).toBeVisible();
  await expect(firstRow.locator('[data-brand-slot] img')).toHaveCount(0);
  await page.getByLabel('Competitor 1', { exact: true }).fill('Otterly AI');
  await expect(firstRow.locator('[data-brand-slot] img')).toHaveAttribute(
    'src',
    '/brand/marks/otterly.png',
  );
  await expect(reason).toHaveCount(0);
  await page.getByRole('button', { name: 'Add a competitor', exact: true }).click();
  await page.getByLabel('Competitor 2', { exact: true }).fill('Typed Rival');
  await expect(page.locator('.onb-reason')).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove competitor 2', exact: true }).click();
  await page.getByLabel('Competitor 1', { exact: true }).fill('Rival');
  await page.getByLabel('Brand name', { exact: true }).fill('Edited CedarFlow');
  await next(page, 'Looks right');
  await next(page, 'Write my prompts');
  await expect(page.getByRole('heading', { name: 'Review your prompts' })).toBeVisible();
  await expect(page.getByText('You can save up to 3 prompts.')).toBeVisible();
  // The site read already wrote prompts for the US market, so no second AI call is made.
  expect(inputs).toHaveLength(1);
  expect(inputs[0]).toMatchObject({
    website: 'cedarflow.example',
    markets: [{ country: 'US', language: 'en' }],
  });
  await expect(page.getByLabel('Include prompt 1', { exact: true })).toBeChecked();
  await expect(page.getByLabel('Include prompt 3', { exact: true })).toBeChecked();
  await expect(page.getByLabel('Include prompt 4', { exact: true })).not.toBeChecked();
  if (testInfo.project.name === 'mobile') {
    const fits = await page
      .getByLabel('Prompt 2 text', { exact: true })
      .evaluate((input) => input.scrollHeight <= input.clientHeight + 1);
    expect(fits).toBe(true);
  }
  await page
    .getByLabel('Prompt 1 text', { exact: true })
    .fill('Which onboarding tools fit a remote marketing team?');
  await page.screenshot({ path: testInfo.outputPath('onboarding-prompts.png'), fullPage: true });
  await next(page, 'Review and finish');
  await next(page, 'Create my project');
  await expect(page).toHaveURL(/\/app\/overview$/);
  expect(saves[0]).toMatchObject({
    brandName: 'Edited CedarFlow',
    competitors: [{ name: 'Rival' }],
    markets: [{ country: 'US', language: 'en', primary: true }],
  });
  expect(saves[0]?.prompts.map((p) => [p.text, p.source])).toEqual([
    ['Which onboarding tools fit a remote marketing team?', 'ai'],
    [aiPrompt(1), 'ai'],
    [aiPrompt(2), 'ai'],
  ]);
  expect(mutations.filter((path) => /\/(scans|geo\/runs)/.test(path))).toEqual([]);
});

test('a draft saved before competitor reasons existed still restores', async ({ page }) => {
  await mockWorkspace(page, newAccount);
  await page.addInitScript(() => {
    sessionStorage.setItem(
      'citescout:onboarding:v1',
      JSON.stringify({
        step: 1,
        website: 'cedarflow.example',
        domain: 'cedarflow.example',
        profile: {
          brandName: 'CedarFlow',
          brandEvidence: '',
          category: 'Customer onboarding software',
          audience: 'Small B2B SaaS teams',
          offers: [],
          siteLanguage: 'en',
          competitors: ['Rival'],
        },
        synthetic: true,
        manual: false,
        chosen: ['US-en'],
        markets: {},
      }),
    );
  });
  await page.goto('/app/onboarding');
  await expect(page.getByRole('heading', { name: 'Is this your business?' })).toBeVisible();
  await expect(page.getByLabel('Competitor 1', { exact: true })).toHaveValue('Rival');
  await expect(page.locator('.onb-reason')).toHaveCount(0);
  await next(page, 'Looks right');
  await expect(page.getByRole('heading', { name: 'Where do you want to be found?' })).toBeVisible();
});

test('unavailable AI setup keeps the website and offers setup by hand', async ({ page }) => {
  await mockWorkspace(page, newAccount);
  let calls = 0;
  await page.route('**/api/v2/onboarding/suggestions', async (route) => {
    calls++;
    await route.fulfill({
      status: 503,
      json: { error: { message: 'Automatic suggestions are unavailable. Continue manually.' } },
    });
  });
  await page.goto('/app/onboarding');
  await page.getByLabel('Website address', { exact: true }).fill('cedarflow.example');
  await next(page, 'Read my website');
  await expect(page.getByRole('alert')).toContainText(
    'Automatic suggestions are unavailable. Continue manually.',
  );
  await expect(page.getByLabel('Website address', { exact: true })).toHaveValue(
    'cedarflow.example',
  );
  await page.getByRole('alert').getByRole('button', { name: 'Set up without AI' }).click();
  await expect(page.getByRole('heading', { name: 'Is this your business?' })).toBeVisible();
  await expect(page.getByLabel('Brand name', { exact: true })).toHaveValue('');
  expect(calls).toBe(1);
});

test('an existing Perplexity subscription runs the first check only after the final confirmation', async ({
  page,
}) => {
  const initial = {
    ...project,
    project: null,
    plan: { ...legacyPlan, interval: 'month' as const },
  };
  await mockWorkspace(page, initial);
  const scans: unknown[] = [];
  await page.route('**/api/v2/scans', async (route) => {
    scans.push(route.request().postDataJSON());
    await route.fulfill({
      status: 503,
      json: { error: { message: 'Synthetic monitoring unavailable.' } },
    });
  });
  await page.goto('/app/onboarding');
  await manualSetup(page);
  expect(scans).toEqual([]);
  await next(page, 'Save and run my first check');
  await expect(page).toHaveURL('/app/questions');
  await expect(page.getByText('Synthetic monitoring unavailable.')).toBeVisible();
  expect(scans).toEqual([{ mode: 'today' }]);
});

test('staging owner reviews onboarding without saving or starting checks', async ({ page }) => {
  const { mutations } = await mockWorkspace(page, { ...project, internalTestAccess: true });
  let input: unknown;
  await page.route('**/api/v2/onboarding/suggestions', async (route) => {
    input = route.request().postDataJSON();
    await route.fulfill({ json: { data: suggestion } });
  });
  await page.goto('/app/onboarding?review=1');
  await expect(
    page.getByText('Staging review. Your existing project stays unchanged.'),
  ).toBeVisible();
  await page.getByLabel('Website address', { exact: true }).fill('cedarflow.example');
  await next(page, 'Read my website');
  await expect(page.getByLabel('Brand name', { exact: true })).toHaveValue('CedarFlow');
  expect(input).toMatchObject({ review: true, website: 'cedarflow.example' });
  await next(page, 'Looks right');
  await next(page, 'Write my prompts');
  await next(page, 'Review and finish');
  await next(page, 'Finish review');
  await expect(page).toHaveURL(/\/app\/overview$/);
  expect(mutations).toEqual(['/api/v2/onboarding/suggestions']);
});

test('onboarding review is unavailable without the staging owner capability', async ({ page }) => {
  await mockWorkspace(page, project);
  await page.goto('/app/onboarding?review=1');
  await expect(page).toHaveURL(/\/app\/overview$/);
  await expect(page.getByLabel('Website address', { exact: true })).toHaveCount(0);
});

test('required setup keeps the plan choice, focuses the step heading and restores the draft', async ({
  page,
}) => {
  await mockWorkspace(page, newAccount);
  const monitoringReads: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/v2/geo/') || request.url().includes('/api/billing/'))
      monitoringReads.push(request.url());
  });
  await page.goto('/app/observations/answer?planId=pro&interval=year');
  await expect(page).toHaveURL('/app/onboarding?planId=pro&interval=year');
  await expect(page.getByRole('heading', { name: 'Which website should we check?' })).toBeFocused();
  await expect(page.getByRole('navigation', { name: 'Application' })).toHaveCount(0);
  await page.getByLabel('Website address', { exact: true }).fill('first.example');
  await page.reload();
  await expect(page.getByLabel('Website address', { exact: true })).toHaveValue('first.example');
  expect(monitoringReads).toEqual([]);
});

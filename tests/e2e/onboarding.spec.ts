import { expect, test, type Page } from '@playwright/test';
import { legacyPlan, publicPlans } from '../../src/shared/plans';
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

async function manualSetup(
  page: Page,
  website = 'cedarflow.example',
  atPrompts?: () => Promise<void>,
) {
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
  await atPrompts?.();
  await next(page, 'Review and finish');
  await expect(page.getByRole('heading', { name: 'Ready to start' })).toBeVisible();
}

const starter = { ...publicPlans[0], interval: 'month' as const };
const paidAccount: V2ProjectPayload = { ...project, project: null, plan: starter };
const engine = (page: Page, name: string | RegExp) => page.getByRole('checkbox', { name });

/** Synthetic engine availability; returns the capability reads. Claude follows `claude`. */
async function mockCapabilities(page: Page, claude: boolean) {
  const reads: string[] = [];
  const ready = { available: true, reason: null };
  await page.route('**/api/v2/geo/capabilities', async (route) => {
    reads.push(route.request().url());
    await route.fulfill({
      json: {
        data: {
          engines: {
            perplexity: ready,
            openai_web_search: ready,
            google_aio: ready,
            claude_web_search: claude ? ready : { available: false, reason: 'Off' },
          },
          classifier: { available: false, model: 'clef-flash', reason: null, needsReview: true },
          pageChecks: { available: false, reason: null },
        },
      },
    });
  });
  return reads;
}

/** Records settings writes; GET returns the unconfigured defaults. */
async function mockSettings(page: Page, failWrite = false) {
  const writes: unknown[] = [];
  await page.route('**/api/v2/geo/settings', async (route) => {
    const request = route.request();
    if (request.method() === 'PUT') {
      writes.push(request.postDataJSON());
      if (failWrite) {
        await route.fulfill({
          status: 409,
          json: {
            error: {
              code: 'ENGINE_NOT_IN_PLAN',
              message: 'Choose an engine included in your current plan.',
            },
          },
        });
        return;
      }
    }
    await route.fulfill({ json: { data: legacyGeoFixture('/settings', 'project') } });
  });
  return writes;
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

test('the guided pilot explains the single trial before starting a Perplexity baseline', async ({
  page,
}) => {
  const { mutations } = await mockWorkspace(page, {
    ...newAccount,
    enrolled: true,
    trial: { state: 'eligible', startedAt: null, expiresAt: null, followupDueAt: null },
  });
  const scans: unknown[] = [];
  await page.route('**/api/v2/scans', async (route) => {
    scans.push(route.request().postDataJSON());
    await route.fulfill({ status: 503, json: { error: { message: 'Pilot check paused.' } } });
  });
  await page.goto('/app/onboarding');
  await manualSetup(page, undefined, async () => {
    await expect(engine(page, 'Perplexity')).toBeChecked();
    await expect(engine(page, 'Perplexity')).toBeDisabled();
  });
  await expect(page.getByText(/14-day Perplexity pilot starts/)).toContainText('one free trial');
  expect(mutations).toEqual([]);
  await next(page, 'Save and run my first check');
  await expect(page.getByText('Pilot check paused.')).toBeVisible();
  expect(scans).toEqual([{ mode: 'baseline' }]);
  expect(mutations).toEqual(['/api/v2/project', '/api/v2/scans']);
});

test('an existing Perplexity subscription runs the first check only after the final confirmation', async ({
  page,
}) => {
  const initial = {
    ...project,
    project: null,
    plan: { ...legacyPlan, interval: 'month' as const },
  };
  const { mutations } = await mockWorkspace(page, initial);
  const reads = await mockCapabilities(page, true);
  const scans: unknown[] = [];
  await page.route('**/api/v2/scans', async (route) => {
    scans.push(route.request().postDataJSON());
    await route.fulfill({
      status: 503,
      json: { error: { message: 'Synthetic monitoring unavailable.' } },
    });
  });
  await page.goto('/app/onboarding');
  await manualSetup(page, undefined, async () => {
    // The baseline engine is shown locked and is never saved.
    await expect(engine(page, 'Perplexity')).toBeChecked();
    await expect(engine(page, 'Perplexity')).toBeDisabled();
    await expect(page.getByRole('checkbox')).toHaveCount(4);
    await expect(page.getByText('Your plan checks your prompts on Perplexity.')).toBeVisible();
  });
  expect(scans).toEqual([]);
  await next(page, 'Save and run my first check');
  await expect(page).toHaveURL('/app/questions');
  await expect(page.getByText('Synthetic monitoring unavailable.')).toBeVisible();
  expect(scans).toEqual([{ mode: 'today' }]);
  expect(mutations).toEqual(['/api/v2/project', '/api/v2/scans']);
  expect(reads).toEqual([]);
});

test('a paid plan keeps the default engines and sends no settings write', async ({ page }) => {
  const { mutations } = await mockWorkspace(page, paidAccount);
  const reads = await mockCapabilities(page, false);
  const writes = await mockSettings(page);
  await page.goto('/app/onboarding');
  await manualSetup(page, undefined, async () => {
    // Read once, on this step only.
    await expect.poll(() => reads.length).toBe(1);
    for (const name of ['Perplexity', 'OpenAI Web Search API', 'Google AI Overview'])
      await expect(engine(page, name)).toBeChecked();
    // Claude is off in capabilities, so it is not offered.
    await expect(engine(page, /Claude/)).toHaveCount(0);
  });
  await next(page, 'Create my project');
  await expect(page).toHaveURL('/app/settings#monitoring');
  expect(writes).toEqual([]);
  expect(mutations).toEqual(['/api/v2/project']);
});

test('a paid plan can opt into Claude, sees the round warning and saves the choice', async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === 'mobile') await page.setViewportSize({ width: 320, height: 720 });
  const { mutations } = await mockWorkspace(page, paidAccount);
  await mockCapabilities(page, true);
  const writes = await mockSettings(page);
  let suggestions = 0;
  await page.route('**/api/v2/onboarding/suggestions', async (route) => {
    suggestions++;
    await route.fulfill({ json: { data: suggestion } });
  });
  await page.goto('/app/onboarding');
  await page.getByLabel('Website address', { exact: true }).fill('cedarflow.example');
  await next(page, 'Read my website');
  await next(page, 'Looks right');
  await next(page, 'Write my prompts');
  await expect(page.getByText('5 of 5 prompts selected')).toBeVisible();
  const claude = engine(page, /^Claude$/);
  await expect(claude).not.toBeChecked();
  const warning = page.getByText('With Claude, one round is 20 checks.', { exact: false });
  await expect(warning).toHaveCount(0);
  await claude.check();
  await expect(warning).toContainText('Your plan allows 15 per day');
  await page.screenshot({ path: testInfo.outputPath('onboarding-engines.png'), fullPage: true });
  await next(page, 'Review and finish');
  await next(page, 'Create my project');
  await expect(page).toHaveURL('/app/settings#monitoring');
  expect(writes).toEqual([
    {
      engines: ['perplexity', 'openai_web_search', 'google_aio', 'claude_web_search'],
      dailyEnabled: false,
      languageCode: 'en',
      locationCode: 2840,
      device: 'desktop',
    },
  ]);
  expect(mutations).toEqual([
    '/api/v2/onboarding/suggestions',
    '/api/v2/project',
    '/api/v2/geo/settings',
  ]);
  expect(suggestions).toBe(1);
});

test('a failed engine save still opens Settings, and no engine at all is refused', async ({
  page,
}) => {
  await mockWorkspace(page, paidAccount);
  await mockCapabilities(page, false);
  const writes = await mockSettings(page, true);
  await page.goto('/app/onboarding');
  await manualSetup(page, undefined, async () => {
    for (const name of ['Perplexity', 'OpenAI Web Search API', 'Google AI Overview'])
      await engine(page, name).uncheck();
    await next(page, 'Review and finish');
    await expect(page.getByRole('alert')).toContainText('Pick at least one AI engine.');
    await engine(page, 'Perplexity').check();
  });
  await next(page, 'Create my project');
  await expect(page).toHaveURL('/app/settings#monitoring');
  await expect(page.getByText('Project saved. Your engine choice was not saved.')).toBeVisible();
  expect(writes).toEqual([expect.objectContaining({ engines: ['perplexity'] })]);
});

test('a trial shows its one engine locked and adds no request', async ({ page }) => {
  const { mutations } = await mockWorkspace(page, newAccount);
  const reads = await mockCapabilities(page, true);
  await page.route('**/api/v2/geo/trial', async (route) => {
    await route.fulfill({
      json: {
        data: {
          state: 'eligible',
          engine: 'chatgpt_search',
          startsAt: null,
          expiresAt: null,
          baselineRunId: null,
          followUpRunId: null,
          followUpAt: null,
          checksUsed: 0,
          checksLimit: 6,
        },
      },
    });
  });
  await page.goto('/app/onboarding');
  await manualSetup(page, undefined, async () => {
    await expect(engine(page, 'ChatGPT Search')).toBeChecked();
    await expect(engine(page, 'ChatGPT Search')).toBeDisabled();
    await expect(
      page.getByText('Your trial uses ChatGPT Search. Pick more engines after you choose a plan.'),
    ).toBeVisible();
  });
  await page.getByRole('button', { name: 'Save for later', exact: true }).click();
  await expect(page).toHaveURL('/app/overview');
  expect(mutations).toEqual(['/api/v2/project']);
  expect(reads).toEqual([]);
});

test('a plan picked on /pricing shows its default engines read-only before checkout', async ({
  page,
}) => {
  const { mutations } = await mockWorkspace(page, newAccount);
  const reads = await mockCapabilities(page, true);
  await page.goto('/app/onboarding?planId=starter&interval=month');
  await manualSetup(page, undefined, async () => {
    for (const name of ['Perplexity', 'OpenAI Web Search API', 'Google AI Overview']) {
      await expect(engine(page, name)).toBeChecked();
      await expect(engine(page, name)).toBeDisabled();
    }
    await expect(engine(page, /Claude/)).toHaveCount(0);
    await expect(page.getByText('Starter checks these engines once you subscribe.')).toBeVisible();
  });
  await next(page, 'Create my project');
  await expect(page).toHaveURL(/\/app\/billing\?planId=starter&interval=month$/);
  expect(mutations).toEqual(['/api/v2/project']);
  expect(reads).toEqual([]);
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

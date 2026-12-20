import { expect, test, type Page } from '@playwright/test';
import { GeoFixtureWorkspace } from '../../src/client/pages/v2/geo-fixture';
import { legacyPlan, marketLimits, publicPlans } from '../../src/shared/plans';
import type { V2ProjectPayload } from '../../src/shared/v2';

async function billingWorkspace(page: Page, status: Record<string, unknown>) {
  const fixture = new GeoFixtureWorkspace();
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/api/billing/status') {
      await route.fulfill({
        json: {
          data: {
            subscription: null,
            plan: null,
            plansEnabled: false,
            checkoutOptions: [],
            allowance: null,
            checkoutAvailable: false,
            portalAvailable: false,
            availabilityMessage: null,
            ...status,
          },
        },
      });
      return;
    }
    if (url.pathname.startsWith('/api/v2/')) {
      const data = await fixture.request(`${url.pathname.slice('/api/v2'.length)}${url.search}`);
      await route.fulfill({ json: { data } });
      return;
    }
    await route.fulfill({
      status: 503,
      json: { error: { message: 'Test checkout unavailable.' } },
    });
  });
}

for (const interval of ['month', 'year'] as const) {
  for (const plan of publicPlans) {
    test(`billing sends explicit ${plan.id} ${interval} selection only after checkout click`, async ({
      page,
    }) => {
      await billingWorkspace(page, {
        plansEnabled: true,
        checkoutOptions: publicPlans.flatMap((item) =>
          (['month', 'year'] as const).map((cadence) => ({
            planId: item.id,
            interval: cadence,
            available: true,
          })),
        ),
      });
      const mutations: string[] = [];
      page.on('request', (request) => {
        if (request.method() !== 'GET' && request.url().includes('/api/'))
          mutations.push(request.url());
      });
      await page.goto(`/app/billing?planId=${plan.id}&interval=${interval}`);
      await expect(page.getByRole('article', { name: `${plan.name} plan` })).toBeVisible();
      expect(mutations).toEqual([]);
      const request = page.waitForRequest('**/api/billing/checkout');
      await page.getByRole('button', { name: `Choose ${plan.name}`, exact: true }).click();
      expect((await request).postDataJSON()).toEqual({ planId: plan.id, interval });
      const toast = page.getByText('Checkout unavailable', { exact: true });
      await expect(toast).toBeInViewport();
      await expect(page.locator('main').getByText('Checkout unavailable')).toHaveCount(0);
      await expect(page.getByText('Your selection', { exact: true })).toBeVisible();
      expect(mutations).toHaveLength(1);
    });
  }
}

test('billing shows a verified legacy subscription without advertising it to new buyers', async ({
  page,
}) => {
  await billingWorkspace(page, {
    subscription: { status: 'active', testMode: true, endsAt: null },
    plan: { ...legacyPlan, interval: 'month' },
  });
  await page.goto('/app/billing');
  await expect(
    page.getByText('Perplexity monitoring · $19 / month · 10 active prompts', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('article', { name: 'Starter plan' })).toHaveCount(0);
  await expect(page.getByText('Test-mode billing', { exact: true })).toBeVisible();
});

test('a subscriber can open the billing portal before project setup without monitoring reads', async ({
  page,
}) => {
  if ((page.viewportSize()?.width ?? 1280) < 1024)
    await page.setViewportSize({ width: 320, height: 720 });
  await billingWorkspace(page, {
    subscription: { status: 'active', testMode: true, endsAt: null },
    plan: { ...publicPlans[0], interval: 'month' },
    portalAvailable: true,
  });
  const payload = (await new GeoFixtureWorkspace().request('/project')) as V2ProjectPayload;
  await page.route('**/api/v2/project', (route) =>
    route.fulfill({
      json: { data: { ...payload, project: null, plan: { ...publicPlans[0], interval: 'month' } } },
    }),
  );
  const apiCalls: { path: string; method: string }[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/'))
      apiCalls.push({ path: new URL(request.url()).pathname, method: request.method() });
  });
  await page.route('**/api/billing/portal', (route) =>
    route.fulfill({ json: { data: { url: 'https://billing.example.test/portal' } } }),
  );
  await page.route('https://billing.example.test/portal', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Synthetic billing portal</h1>' }),
  );
  await page.goto('/app/billing');
  await expect(page.getByText('Starter · $29 / month · 5 active prompts')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
  expect(apiCalls.some((call) => call.method !== 'GET')).toBe(false);
  await page
    .getByRole('button', { name: 'Manage subscription', exact: true })
    .or(page.getByRole('link', { name: 'Manage subscription', exact: true }))
    .click();
  await expect(page.getByRole('heading', { name: 'Synthetic billing portal' })).toBeVisible();
  expect(apiCalls.filter((call) => call.method !== 'GET')).toEqual([
    { path: '/api/billing/portal', method: 'POST' },
  ]);
  expect(apiCalls.some((call) => call.path.includes('/geo/allowance'))).toBe(false);
});

test('unknown plan is unavailable rather than invented and closed sales cannot checkout', async ({
  page,
}) => {
  await billingWorkspace(page, {
    subscription: { status: 'active', testMode: false, endsAt: null },
  });
  await page.goto('/app/billing');
  await expect(
    page.getByText('Plan details unavailable. Your subscription has not been changed.', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByText(/\$19|\$29/)).toHaveCount(0);
  await billingWorkspace(page, {});
  await page.goto('/app/billing');
  for (const plan of publicPlans)
    await expect(
      page.getByRole('button', { name: `Choose ${plan.name}`, exact: true }),
    ).toBeDisabled();
});

test('pricing remains readable at 320px and shows total annual charge', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/pricing');
  await page.getByRole('button', { name: 'Annual', exact: true }).click();
  await expect(
    page.getByText('Billed $1,490 annually · equivalent to $124.17/month', { exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('pricing-320-annual.png'), fullPage: true });
});

test('public pricing compares plans from the plan data and filters shared rows', async ({
  page,
}, testInfo) => {
  await page.goto('/pricing');
  const table = page.getByRole('table', { name: 'Plan comparison' });
  await expect(table.getByRole('columnheader')).toHaveCount(publicPlans.length + 1);
  const row = (name: string) =>
    table.getByRole('row').filter({ has: page.getByRole('rowheader', { name }) });
  for (const [index, plan] of publicPlans.entries()) {
    await expect(row('Monthly price').getByRole('cell').nth(index)).toHaveText(
      `${plan.name}: $${String(plan.monthlyPriceUsd)} / month`,
    );
    await expect(row('Annual price').getByRole('cell').nth(index)).toHaveText(
      `${plan.name}: $${plan.annualPriceUsd.toLocaleString('en-US')} / year`,
    );
    await expect(row('Active buyer prompts').getByRole('cell').nth(index)).toHaveText(
      `${plan.name}: ${String(plan.promptLimit)}`,
    );
    await expect(row('Checks per day').getByRole('cell').nth(index)).toHaveText(
      `${plan.name}: ${String(plan.dailyChecks)}`,
    );
    await expect(row('Markets').getByRole('cell').nth(index)).toHaveText(
      `${plan.name}: ${String(marketLimits[plan.id])}`,
    );
  }
  expect(publicPlans.map((plan) => [plan.monthlyPriceUsd, plan.annualPriceUsd])).toEqual([
    [29, 290],
    [79, 790],
    [149, 1490],
  ]);
  await expect(table.getByRole('rowheader')).toHaveCount(10);

  const differences = page.getByRole('switch', { name: 'Show differences only' });
  await expect(differences).toHaveAttribute('aria-checked', 'false');
  await differences.focus();
  await page.keyboard.press('Space');
  await expect(differences).toHaveAttribute('aria-checked', 'true');
  // Engines, workspaces, competitors and evidence tools are the same on every plan.
  await expect(table.getByRole('rowheader')).toHaveCount(5);
  await expect(row('AI search engines')).toHaveCount(0);
  await expect(row('Markets')).toHaveCount(1);
  await page.screenshot({
    path: testInfo.outputPath('pricing-differences-only.png'),
    fullPage: true,
  });
  await page.keyboard.press('Enter');
  await expect(differences).toHaveAttribute('aria-checked', 'false');
  await expect(table.getByRole('rowheader')).toHaveCount(10);
});

test('a downgrade keeps prompts readable and asks which remain active', async ({ page }) => {
  await billingWorkspace(page, {});
  const fixture = new GeoFixtureWorkspace();
  const payload = (await fixture.request('/project')) as V2ProjectPayload;
  const sample = payload.project?.questions[0];
  if (!payload.project || !sample) throw new Error('Missing fixture project');
  payload.project.questions = Array.from({ length: 6 }, (_, index) => ({
    ...sample,
    id: `prompt-${String(index)}`,
    text: `Which tool fits buyer scenario ${String(index)}?`,
  }));
  payload.plan = { ...publicPlans[0], interval: 'month' };
  payload.promptLimit = 5;
  await page.route('**/api/v2/project', (route) => route.fulfill({ json: { data: payload } }));
  await page.goto('/app/questions');
  await expect(page.getByRole('alert')).toContainText(
    'Pause prompts to choose which remain active',
  );
  await expect(
    page.getByRole('rowheader', { name: 'Which tool fits buyer scenario 5?', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add prompt', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Monitor Prompts', exact: true })).toBeDisabled();
  await page
    .getByRole('button', { name: 'Manage prompt: Which tool fits buyer scenario 5?' })
    .click();
  await expect(page.getByRole('menuitem', { name: 'Pause', exact: true })).toBeEnabled();
});

test('monitoring shows checks per round and tells a full schedule from used checks', async ({
  page,
}) => {
  await billingWorkspace(page, {});
  const fixture = new GeoFixtureWorkspace();
  const payload = (await fixture.request('/project')) as V2ProjectPayload;
  const sample = payload.project?.questions[0];
  if (!payload.project || !sample) throw new Error('Missing fixture project');
  payload.project.questions = Array.from({ length: 5 }, (_, index) => ({
    ...sample,
    id: `prompt-${String(index)}`,
    text: `Which tool fits buyer scenario ${String(index)}?`,
  }));
  payload.plan = { ...publicPlans[0], interval: 'month' };
  payload.promptLimit = 5;
  const settings = {
    ...((await fixture.request('/geo/settings')) as object),
    engines: ['perplexity', 'openai_web_search', 'google_aio'],
    dailyEnabled: true,
    configured: true,
  };
  let allowance: Record<string, unknown> = {};
  const quota = (today: number, schedule: Record<string, unknown>) => ({
    enabled: true,
    reason: null,
    today,
    month: today,
    globalToday: today,
    limits: { projectDaily: 15, projectMonthly: 465, globalDaily: 1000 },
    cooldownSeconds: 300,
    schedule: {
      activePrompts: 5,
      engines: settings.engines,
      remainingToday: 15 - today,
      ...schedule,
    },
  });
  await page.route('**/api/v2/project', (route) => route.fulfill({ json: { data: payload } }));
  await page.route('**/api/v2/geo/settings', (route) =>
    route.fulfill({ json: { data: settings } }),
  );
  await page.route('**/api/v2/geo/allowance', (route) =>
    route.fulfill({ json: { data: allowance } }),
  );

  allowance = quota(1, { checksPerRound: 15, pendingToday: 15, fit: 'over_remaining_today' });
  await page.goto('/app/questions');
  const status = page.locator('#geo-monitor-status');
  await expect(status).toContainText(
    'This check needs 5 prompts × 3 engines = 15 checks. 14 of 15 are left today.',
  );
  await expect(page.getByRole('button', { name: 'Monitor Prompts', exact: true })).toBeDisabled();
  await expect(page.getByRole('link', { name: 'Pause prompts' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Remove engines' })).toBeVisible();
  await expect(page.getByText(/Today’s scheduled round still needs 15 checks/)).toBeVisible();

  // Synthetic: the server says the saved daily round is bigger than the plan allows.
  allowance = quota(0, {
    engines: [...settings.engines, 'claude_web_search'],
    checksPerRound: 20,
    pendingToday: 20,
    fit: 'over_daily_limit',
  });
  await page.reload();
  await expect(page.getByRole('button', { name: 'Monitor Prompts', exact: true })).toBeEnabled();
  await expect(page.getByText(/Daily schedule needs 20 checks per round/)).toBeVisible();
  await expect(page.getByText(/Daily schedule needs/)).not.toContainText(/optional|internal/i);
  await expect(page.getByText(/your plan allows 15 per day/)).toBeVisible();
});

test('opting into Claude shows the round impact and needs a confirmation before saving', async ({
  page,
}) => {
  await billingWorkspace(page, {});
  const fixture = new GeoFixtureWorkspace();
  const payload = (await fixture.request('/project')) as V2ProjectPayload;
  const sample = payload.project?.questions[0];
  if (!payload.project || !sample) throw new Error('Missing fixture project');
  payload.project.questions = Array.from({ length: 5 }, (_, index) => ({
    ...sample,
    id: `prompt-${String(index)}`,
    text: `Which tool fits buyer scenario ${String(index)}?`,
  }));
  payload.plan = { ...publicPlans[0], interval: 'month' };
  payload.promptLimit = 5;
  const settings = {
    ...((await fixture.request('/geo/settings')) as object),
    engines: ['perplexity', 'openai_web_search', 'google_aio'],
    dailyEnabled: true,
    configured: true,
  };
  const capabilities = (await fixture.request('/geo/capabilities')) as {
    engines: Record<string, { available: boolean; reason: string | null; enabled?: boolean }>;
  };
  // Synthetic: every engine ready, Claude included. No provider is called.
  for (const capability of Object.values(capabilities.engines)) {
    capability.available = true;
    capability.enabled = true;
    capability.reason = null;
  }
  const writes: unknown[] = [];
  await page.route('**/api/v2/project', (route) => route.fulfill({ json: { data: payload } }));
  await page.route('**/api/v2/geo/capabilities', (route) =>
    route.fulfill({ json: { data: capabilities } }),
  );
  await page.route('**/api/v2/geo/settings', (route) => {
    if (route.request().method() === 'PUT') writes.push(route.request().postDataJSON());
    return route.fulfill({ json: { data: settings } });
  });
  await page.route('**/api/v2/geo/allowance', (route) =>
    route.fulfill({
      json: {
        data: {
          enabled: true,
          reason: null,
          today: 0,
          month: 0,
          globalToday: 0,
          limits: { projectDaily: 15, projectMonthly: 465, globalDaily: 1000 },
          cooldownSeconds: 300,
          schedule: {
            activePrompts: 5,
            engines: settings.engines,
            checksPerRound: 15,
            pendingToday: 15,
            remainingToday: 15,
            fit: 'fits',
          },
        },
      },
    }),
  );
  await page.goto('/app/settings#monitoring');
  const form = page.getByRole('form', { name: 'Monitoring configuration' });
  const claude = form.getByRole('checkbox', { name: 'Claude', exact: true });
  await expect(claude).not.toBeChecked();
  const engineRow = form.locator('label').filter({ hasText: 'Claude' });
  await expect(engineRow).toContainText('Available for monitoring');
  await expect(engineRow).not.toContainText(/optional|internal/i);
  await expect(form.getByRole('status', { name: 'Claude round check' })).toHaveCount(0);
  await claude.check();
  const notice = form.getByRole('status', { name: 'Claude round check' });
  await expect(notice).toContainText('With Claude, one round is 20 checks.');
  await expect(notice).toContainText('Your plan allows 15 per day.');
  await expect(notice).toContainText('keep 3 active prompts or remove an engine');
  const save = form.getByRole('button', { name: 'Save monitoring settings' });
  await expect(save).toBeDisabled();
  await notice.getByRole('checkbox', { name: /Keep Claude/ }).check();
  await expect(save).toBeEnabled();
  await notice.getByRole('button', { name: 'Remove Claude' }).click();
  await expect(claude).not.toBeChecked();
  await expect(form.getByRole('status', { name: 'Claude round check' })).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('legacy subscribers keep Perplexity monitoring with saved multi-engine settings', async ({
  page,
}) => {
  await billingWorkspace(page, {});
  const fixture = new GeoFixtureWorkspace();
  const payload = (await fixture.request('/project')) as V2ProjectPayload;
  payload.plan = { ...legacyPlan, interval: 'month' };
  payload.canScan = true;
  payload.scansEnabled = true;
  payload.usage = { ...payload.usage, today: 0, month: 0, dailyLimit: 10, monthlyLimit: 350 };
  await page.route('**/api/v2/project', (route) => route.fulfill({ json: { data: payload } }));
  await page.route('**/api/v2/scans', (route) =>
    route.fulfill({ status: 503, json: { error: { message: 'Synthetic legacy check stopped.' } } }),
  );
  await page.goto('/app/questions');
  await expect(
    page.getByText('Perplexity · daily checks within your allowance.', { exact: true }),
  ).toBeVisible();
  const request = page.waitForRequest('**/api/v2/scans');
  await page.getByRole('button', { name: 'Monitor Prompts', exact: true }).click();
  expect((await request).postDataJSON()).toEqual({ mode: 'today' });
  await expect(page.getByRole('alert').first()).toContainText('Synthetic legacy check stopped.');
});

test('only the clicked plan loads and the checkout toast can be dismissed and retried', async ({
  page,
}) => {
  await billingWorkspace(page, {
    plansEnabled: true,
    checkoutOptions: publicPlans.map((plan) => ({
      planId: plan.id,
      interval: 'year',
      available: true,
    })),
  });
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let attempts = 0;
  await page.route('**/api/billing/checkout', async (route) => {
    attempts++;
    await pending;
    await route.fulfill({
      status: 502,
      json: {
        error: { code: 'CHECKOUT_UNAVAILABLE', message: 'Checkout is temporarily unavailable.' },
      },
    });
  });
  await page.goto('/app/billing?planId=pro&interval=year');
  const choose = page.getByRole('button', { name: 'Choose Pro', exact: true });
  await choose.click();
  await expect(page.getByRole('button', { name: 'Opening checkout…' })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Choose Starter' })).toBeDisabled();
  release();
  const toast = page.getByText('Checkout unavailable', { exact: true });
  await expect(toast).toBeInViewport();
  await page.getByRole('button', { name: 'Close toast' }).click();
  await expect(toast).toHaveCount(0);
  await choose.click();
  await expect(toast).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Annual', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(attempts).toBe(2);
});

test('successful checkout only redirects after an explicit plan selection', async ({ page }) => {
  await billingWorkspace(page, {
    plansEnabled: true,
    checkoutOptions: [{ planId: 'growth', interval: 'month', available: true }],
  });
  let submitted: unknown;
  await page.route('**/api/billing/checkout', async (route) => {
    submitted = route.request().postDataJSON();
    await route.fulfill({ json: { data: { url: 'https://billing.example.test/checkout' } } });
  });
  await page.route('https://billing.example.test/checkout', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Synthetic checkout</h1>' }),
  );
  await page.goto('/app/billing?planId=growth&interval=month');
  await expect(page.getByText('Your selection')).toBeVisible();
  expect(submitted).toBeUndefined();
  await page.getByRole('button', { name: 'Choose Growth', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Synthetic checkout' })).toBeVisible();
  expect(submitted).toEqual({ planId: 'growth', interval: 'month' });
});

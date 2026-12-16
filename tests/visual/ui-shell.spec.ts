import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { GeoFixtureWorkspace } from '../../src/client/pages/v2/geo-fixture';

// Design-review screenshots of the workspace shell: account menu, notifications, setup checklist
// and the landing footer, at desktop and phone widths. Every /api request is answered in the
// browser from the synthetic GeoFixtureWorkspace: no worker data, AI, data-provider or payment call.
// Run: npm run build && npx playwright test --config playwright.visual.config.ts ui-shell
// (SNAP_OUT=<dir> to choose the output folder)

const out = process.env.SNAP_OUT ?? join('test-results', 'ui-shell');
const sizes = [
  { width: 1440, height: 900 },
  { width: 375, height: 812 },
  { width: 320, height: 640 },
] as const;

async function mockApi(page: Page) {
  const fixture = new GeoFixtureWorkspace();
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const { pathname, search } = new URL(request.url());
    const v2 = pathname.startsWith('/api/v2/') ? pathname.slice('/api/v2'.length) : null;
    let data: unknown = {};
    if (pathname === '/api/public-config')
      data = {
        geoTrialAvailable: false,
        mcpAvailable: false,
        onboardingSuggestionsAvailable: false,
      };
    else if (pathname === '/api/me')
      data = { user: { id: 'snap-owner', email: 'owner@cedarflow.example' } };
    else if (pathname === '/api/health') data = { ok: true };
    else if (pathname === '/api/billing/status')
      data = await fixture.request('/api/billing/status');
    else if (v2 && request.method() === 'GET') {
      try {
        data = await fixture.request(v2 + search);
      } catch (error) {
        return route.fulfill({
          status: 404,
          json: { error: { message: error instanceof Error ? error.message : 'Not found' } },
        });
      }
    } else if (request.method() !== 'GET')
      return route.fulfill({ status: 403, json: { error: { message: 'Read-only snapshot.' } } });
    return route.fulfill({ json: { data } });
  });
}

async function noHorizontalScroll(page: Page, label: string) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    `${label} has no horizontal scroll`,
  ).toBe(true);
}

for (const size of sizes) {
  const tag = String(size.width);
  test.describe(`shell ${tag}`, () => {
    test.use({ viewport: size, isMobile: size.width < 768, hasTouch: size.width < 768 });
    test.beforeEach(async ({ page }) => {
      mkdirSync(out, { recursive: true });
      await mockApi(page);
      await page.addInitScript(() => {
        localStorage.setItem(
          'citescout:guide:v2:fixture-project',
          JSON.stringify({ completed: 2, display: 'minimized' }),
        );
      });
    });

    test('account menu', async ({ page }) => {
      await page.goto('/app/overview');
      await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
      await page.screenshot({ path: join(out, `sidebar-${tag}.png`) });
      const nav = page.getByRole('button', { name: 'Open navigation' });
      if (await nav.isVisible()) {
        await nav.click();
        await page.waitForTimeout(300);
        await page.screenshot({ path: join(out, `sidebar-drawer-${tag}.png`) });
      }
      await page.getByRole('button', { name: 'Account', exact: true }).click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: join(out, `account-menu-${tag}.png`) });
      await noHorizontalScroll(page, 'account menu');
    });

    test('notifications', async ({ page }) => {
      await page.goto('/app/overview');
      await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
      await page.getByRole('button', { name: /^Notifications/ }).click();
      await expect(page.getByRole('dialog', { name: 'Notifications' })).toBeVisible();
      await page.waitForTimeout(400);
      await page.screenshot({ path: join(out, `notifications-${tag}.png`) });
      await noHorizontalScroll(page, 'notifications');
    });

    test('setup checklist', async ({ page }) => {
      await page.goto('/app/overview');
      await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
      await page.getByRole('button', { name: /Setup progress/ }).click();
      await expect(page.getByRole('dialog', { name: 'Setup progress' })).toBeVisible();
      await page.waitForTimeout(400);
      await page.screenshot({ path: join(out, `checklist-${tag}.png`) });
      await noHorizontalScroll(page, 'checklist');
    });

    test('landing footer', async ({ page }) => {
      await page.goto('/');
      const footer = page.locator('footer.site-footer');
      await footer.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await footer.screenshot({ path: join(out, `footer-${tag}.png`) });
      await noHorizontalScroll(page, 'landing');
    });
  });
}

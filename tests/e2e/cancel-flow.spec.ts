import { expect, test, type Page } from '@playwright/test';
import { GeoFixtureWorkspace } from '../../src/client/pages/v2/geo-fixture';
import { publicPlans } from '../../src/shared/plans';

// Billing status and the portal are stubbed; no Dodo call is made.
async function subscriber(page: Page) {
  const fixture = new GeoFixtureWorkspace();
  const posts: { path: string; body: unknown }[] = [];
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET')
      posts.push({ path: url.pathname, body: request.postDataJSON() as unknown });
    if (url.pathname === '/api/billing/status')
      return route.fulfill({
        json: {
          data: {
            subscription: { status: 'active', testMode: true, endsAt: null },
            plan: { ...publicPlans[0], interval: 'month' },
            plansEnabled: false,
            checkoutOptions: [],
            allowance: null,
            checkoutAvailable: false,
            portalAvailable: true,
            availabilityMessage: null,
          },
        },
      });
    if (url.pathname === '/api/billing/cancel-reason')
      return route.fulfill({ json: { data: { saved: true } } });
    if (url.pathname === '/api/billing/portal')
      return route.fulfill({ json: { data: { url: 'https://billing.example.test/portal' } } });
    if (url.pathname.startsWith('/api/v2/')) {
      const data = await fixture.request(`${url.pathname.slice('/api/v2'.length)}${url.search}`);
      return route.fulfill({ json: { data } });
    }
    return route.fulfill({ status: 503, json: { error: { message: 'Unavailable in test.' } } });
  });
  await page.route('https://billing.example.test/portal', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Synthetic billing portal</h1>' }),
  );
  return posts;
}

test('cancel asks for an optional reason, shows what stays, then opens the portal', async ({
  page,
}) => {
  const posts = await subscriber(page);
  await page.goto('/app/billing');
  await page.getByRole('button', { name: 'Cancel subscription', exact: true }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Before you go' });
  const next = dialog.getByRole('button', { name: 'Next', exact: true });
  await expect(next).toBeDisabled();
  await dialog.getByRole('radiogroup').getByLabel('Missing a feature').check();
  await dialog.getByLabel('Anything else? (optional)').fill('Need a Slack alert');
  await next.click();
  const keep = page.getByRole('alertdialog', { name: 'What you keep' });
  await expect(
    keep.getByText('Monitoring stays on until the end of the paid period.'),
  ).toBeVisible();
  expect(posts).toEqual([]);
  await keep.getByRole('button', { name: 'Continue to cancel', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Synthetic billing portal' })).toBeVisible();
  expect(posts).toEqual([
    {
      path: '/api/billing/cancel-reason',
      body: { reason: 'missing_feature', note: 'Need a Slack alert' },
    },
    { path: '/api/billing/portal', body: {} },
  ]);
});

test('skipping the survey still opens the portal without saving a reason', async ({ page }) => {
  const posts = await subscriber(page);
  await page.goto('/app/billing');
  await page.getByRole('button', { name: 'Cancel subscription', exact: true }).click();
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await page.getByRole('button', { name: 'Continue to cancel', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Synthetic billing portal' })).toBeVisible();
  expect(posts.map((post) => post.path)).toEqual(['/api/billing/portal']);
});

test('keeping the subscription closes the dialog with no request', async ({ page }) => {
  const posts = await subscriber(page);
  await page.goto('/app/billing');
  const trigger = page.getByRole('button', { name: 'Cancel subscription', exact: true });
  await trigger.click();
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await page.getByRole('button', { name: 'Keep subscription', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(posts).toEqual([]);
});

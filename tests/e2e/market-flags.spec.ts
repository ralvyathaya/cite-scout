import { expect, test, type Locator, type Page } from '@playwright/test';
import { GeoFixtureWorkspace } from '../../src/client/pages/v2/geo-fixture';

// Flags are image files (public/flags), not emoji: Windows shows emoji flags as letters.
const markets = [
  { id: 'row-ca-en', marketId: 'CA-en', country: 'CA', language: 'en', isPrimary: true },
  { id: 'row-ca-fr', marketId: 'CA-fr', country: 'CA', language: 'fr', isPrimary: false },
  { id: 'row-us-en', marketId: 'US-en', country: 'US', language: 'en', isPrimary: false },
  { id: 'row-gb-en', marketId: 'GB-en', country: 'GB', language: 'en', isPrimary: false },
];

async function workspace(page: Page) {
  const fixture = new GeoFixtureWorkspace();
  await page.route(/\/api\/(?:v2\/|billing\/status)/, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/v2', '') + url.search;
    if (path === '/project/markets' && request.method() === 'GET') {
      await route.fulfill({
        json: { data: { markets, limit: 4, planId: 'growth', contextVersion: 1 } },
      });
      return;
    }
    const data = await fixture.request(path, request.postDataJSON(), request.method());
    await route.fulfill({ json: { data } });
  });
}

/** The flag image inside `scope`, checked to have really loaded. */
async function loadedFlag(scope: Locator) {
  const flag = scope.locator('img[src^="/flags/"]').first();
  await expect(flag).toBeVisible();
  await expect
    .poll(() => flag.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
    .toBe(true);
  const box = await flag.boundingBox();
  expect(Math.round(box?.width ?? 0)).toBe(20);
  expect(Math.round(box?.height ?? 0)).toBe(15);
  return flag.getAttribute('src');
}

const pickerTrigger = (page: Page) =>
  page.getByRole('button', { name: /add or remove markets|^Add a market$/ });
const options = (page: Page) =>
  page.getByRole('listbox', { name: 'Markets', exact: true }).getByRole('option');
async function openPicker(page: Page) {
  await pickerTrigger(page).click();
  await expect(page.getByRole('listbox', { name: 'Markets', exact: true })).toBeVisible();
}

const noHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);

test('market settings draw real flags with full country and language names', async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === 'mobile') await page.setViewportSize({ width: 320, height: 720 });
  await workspace(page);
  await page.goto('/app/settings#monitoring');
  const chips = page.getByRole('list', { name: 'Your markets' }).getByRole('listitem');
  await expect(chips).toHaveCount(4);
  await expect(chips.nth(0)).toHaveText('Canada·EnglishMain');
  await expect(chips.nth(1)).toHaveText('Canada·French');
  for (const chip of await chips.all())
    await expect(chip).not.toContainText(/[\u{1F1E6}-\u{1F1FF}]/u);

  // Same country, different language: same flag. Same language, different country: not.
  const [caEn, caFr, us, gb] = await Promise.all([0, 1, 2, 3].map((i) => loadedFlag(chips.nth(i))));
  expect(caEn).toBe('/flags/ca.svg');
  expect(caFr).toBe(caEn);
  expect(us).toBe('/flags/us.svg');
  expect(gb).toBe('/flags/gb.svg');
  await expect(chips.nth(1).getByRole('button')).toHaveAccessibleName('Remove Canada, French');

  const main = page.getByRole('group', { name: 'Main market' });
  await expect(main.getByRole('button', { name: 'Canada · English' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await main.getByRole('button', { name: 'Canada · French' }).click();
  await expect(chips.nth(0)).toHaveText('Canada·FrenchMain');

  await expect(page.getByText(/Show more/)).toHaveCount(0);
  await openPicker(page);
  const search = page.getByRole('combobox', { name: 'Search countries and languages' });
  await search.fill('Indonesia');
  const indonesia = options(page).first();
  await expect(indonesia).toContainText('Indonesian');
  expect(await loadedFlag(indonesia)).toBe('/flags/id.svg');

  await search.fill('Afghanistan');
  const soon = options(page).first();
  await expect(soon).toContainText('Coming soon');
  await expect(soon).toHaveAttribute('aria-disabled', 'true');
  expect(await loadedFlag(soon)).toBe('/flags/af.svg');
  expect(await noHorizontalScroll(page)).toBe(true);
});

test('the market combobox works by keyboard and stops at the market cap', async ({ page }) => {
  await workspace(page);
  await page.goto('/app/settings#monitoring');
  const chips = page.getByRole('list', { name: 'Your markets' }).getByRole('listitem');
  await expect(chips).toHaveCount(4);
  const trigger = pickerTrigger(page);
  await expect(trigger).toHaveAccessibleName('United Kingdom: add or remove markets');

  await trigger.focus();
  await page.keyboard.press('Enter');
  const search = page.getByRole('combobox', { name: 'Search countries and languages' });
  await expect(search).toBeFocused();
  await page.keyboard.type('zzzz');
  await expect(page.getByRole('status').filter({ hasText: 'No match.' })).toBeVisible();
  await expect(options(page)).toHaveCount(0);
  await page.keyboard.press('Enter'); // nothing to pick, nothing breaks

  await search.fill('germany');
  await page.keyboard.press('ArrowDown');
  const germany = options(page).first();
  await expect(germany).toHaveAttribute('data-active', 'true');
  await expect(search).toHaveAttribute('aria-activedescendant', /.+/);
  await page.keyboard.press('Enter');
  await expect(germany).toHaveAttribute('aria-selected', 'true');
  await expect(chips).toHaveCount(5);
  await expect(chips.nth(4)).toContainText('Germany');
  await expect(chips.nth(0)).toContainText('Main');

  // Five is the cap: other available markets are disabled, chosen ones can still be removed.
  await search.fill('France');
  await expect(options(page).first()).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Enter');
  await expect(chips).toHaveCount(5);

  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox', { name: 'Markets', exact: true })).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAccessibleName('Germany: add or remove markets');
});

test('a flag that fails to load falls back to a globe beside the country name', async ({
  page,
}) => {
  await page.route('**/flags/id.svg', (route) => route.fulfill({ status: 404, body: '' }));
  await workspace(page);
  await page.goto('/app/settings#monitoring');
  await openPicker(page);
  await page.getByRole('combobox', { name: 'Search countries and languages' }).fill('Indonesia');
  const row = options(page).first();
  await expect(row).toContainText('Indonesia');
  await expect(row.locator('[data-flag-fallback]')).toBeVisible();
  await expect(row.locator('img[src^="/flags/"]')).toHaveCount(0);
});

test('prompt market controls stay plain text in native options and flag the rows', async ({
  page,
}) => {
  await workspace(page);
  await page.goto('/app/questions');
  const filter = page.getByRole('combobox', { name: 'Filter by market' });
  await expect(filter.locator('option')).toHaveText([
    'All markets',
    'Canada · English',
    'Canada · French',
    'United States · English',
    'United Kingdom · English',
  ]);
  await expect(filter.locator('option svg, option img')).toHaveCount(0);
  const tag = page.locator('[data-market]').first();
  await expect(tag).toContainText('Canada');
  expect(await loadedFlag(tag)).toBe('/flags/ca.svg');
  expect(await noHorizontalScroll(page)).toBe(true);
});

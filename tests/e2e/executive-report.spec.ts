import { expect, test } from '@playwright/test';

test('priority actions keep the explanation without internal check names in print', async ({
  page,
}) => {
  await page.goto('/app/report?fixture=1');
  const report = page.getByRole('article', { name: 'Executive report' });
  await expect(
    report.getByText(/The answer suggests an issue that still needs verification/),
  ).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(
    report.getByText(/The answer suggests an issue that still needs verification/),
  ).toBeVisible();
  await expect(report).not.toContainText(
    /Missing checks:|inspect_owned_page|verify_engine_applicability/,
  );
});

test('exports scoped evidence and preserves the report when inspecting a saved answer', async ({
  page,
}) => {
  await page.goto('/app/report?fixture=1&days=14&engine=perplexity&cursor=99');
  const report = page.getByRole('article', { name: 'Executive report' });
  await expect(report.getByRole('heading', { name: 'AI visibility report' })).toBeVisible();
  await expect(report.getByText('Last 14 days', { exact: true })).toBeVisible();
  await expect(report.getByText('Perplexity', { exact: true })).toBeVisible();
  await expect(report.getByText('Sample report · simulated results')).toBeVisible();
  const print = report.getByRole('button', { name: 'Print / Save PDF' });
  await expect(print).toBeEnabled();
  await page.emulateMedia({ media: 'print' });
  await expect(print).toBeHidden();
  await expect(report.getByRole('heading', { name: 'Method and limitations' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reports', exact: true })).toBeHidden();
  await expect(report.locator('.report-cover')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await page.emulateMedia({ media: 'screen' });
  const downloaded = page.waitForEvent('download');
  await report.getByRole('button', { name: 'Export CSV' }).click();
  expect((await downloaded).suggestedFilename()).toBe('citescout-visibility-report.csv');
  await report.getByRole('link', { name: 'Open latest saved answer' }).click();
  await expect(page.getByRole('link', { name: 'Back to AI visibility report' })).toHaveAttribute(
    'href',
    '/app/report?days=14&engine=perplexity',
  );
});

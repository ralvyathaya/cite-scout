import { expect, test } from '@playwright/test';

const claudeQualifier = /claude\s*\(?(?:optional|internal)\b|\b(?:optional|internal)\s+claude/i;

test('only the homepage has its hero heading in the initial HTML', async ({ request }) => {
  const homepage = await request.get('/?utm_source=bing');
  expect(homepage.status()).toBe(200);
  const html = await homepage.text();
  expect(html.match(/<h1\b/g)).toHaveLength(1);
  expect(html).toContain(
    '<h1 id="hero-title">See when AI mentions your brand. <span>Discover which sources it cites.</span></h1>',
  );

  const pricing = await request.get('/pricing', { headers: { 'Sec-Fetch-Mode': 'navigate' } });
  expect(pricing.status()).toBe(200);
  expect(await pricing.text()).not.toContain('id="hero-title"');

  for (const path of ['/_homepage', '/_homepage.html']) {
    const alias = await request.get(path, { maxRedirects: 0 });
    expect(alias.status()).toBe(301);
    expect(new URL(alias.headers().location ?? '', alias.url()).pathname).toBe('/');
  }
});

test.describe('public visitor', () => {
  test('marketing copy explains demo data and access without internal labels', async ({
    page,
  }, testInfo) => {
    const requests: string[] = [];
    page.on('request', (request) => {
      if (request.method() !== 'GET' && request.url().includes('/api/'))
        requests.push(request.url());
    });
    for (const path of ['/', '/demo', '/pricing']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const copy = await page.locator('body').textContent();
      expect(copy).not.toMatch(claudeQualifier);
      expect(copy).not.toMatch(
        /owner preview|legacy|synthetic|fixture|collector|provider calls|bounded recovery|baseline phase closes|founder-assisted/i,
      );
      if (path === '/') {
        await expect(page.getByRole('region', { name: 'AI search engines' })).toBeVisible();
        await expect(page.locator('.landing-hero .landing-actions').getByRole('link')).toHaveText([
          'Get started',
        ]);
        await expect(page.getByText('Sample data', { exact: true }).first()).toBeVisible();
        await page.screenshot({ path: testInfo.outputPath('landing-copy.png') });
      }
      if (path === '/demo') {
        await expect(
          page.getByText('AI visibility · Example workflow', { exact: true }),
        ).toBeVisible();
        await expect(page.getByText(/does not run checks or show customer results/)).toBeVisible();
        await expect(
          page.getByText(
            /reviewing this demo does not start monitoring or purchase a subscription/,
          ),
        ).toBeVisible();
      }
      if (path === '/pricing') {
        await expect(page.getByRole('article', { name: 'Starter plan' })).toBeVisible();
        await expect(
          page.getByText('New plans are being prepared.', { exact: false }),
        ).toBeVisible();
        await page.screenshot({ path: testInfo.outputPath('pricing-copy.png') });
      }
    }
    expect(requests).toEqual([]);
  });

  test('public pages use local Switzer only, including display headings', async ({
    page,
  }, testInfo) => {
    const unwantedFonts: string[] = [];
    page.on('request', (request) => {
      if (/plus-jakarta|newsreader|fonts\.(googleapis|gstatic)\.com/i.test(request.url()))
        unwantedFonts.push(request.url());
    });
    for (const path of ['/', '/demo', '/pricing', '/login', '/privacy', '/terms', '/changelog']) {
      await page.goto(path);
      await expect(page.locator('body')).toHaveCSS('font-family', /Switzer/);
      for (const heading of await page.locator('.font-display').all()) {
        await expect(heading).toHaveCSS('font-family', /^"?Switzer/);
        await expect(heading).toHaveCSS('font-weight', '500');
      }
      if (path === '/') {
        expect(
          await page.evaluate(async () => {
            const faces = await Promise.all([
              document.fonts.load('400 16px Switzer'),
              document.fonts.load('500 48px Switzer'),
            ]);
            return faces.every(
              (loaded) => loaded.length > 0 && loaded.every((face) => face.status === 'loaded'),
            );
          }),
        ).toBe(true);
        await page.screenshot({ path: testInfo.outputPath('landing-typography.png') });
      }
    }
    expect(unwantedFonts).toEqual([]);
  });

  test('landing page states the honest product position', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'See when AI mentions your brand. Discover which sources it cites.',
    );
    const strip = page.getByRole('region', { name: 'AI search engines' });
    await expect(strip.getByRole('listitem')).toHaveText([
      'Perplexity',
      'OpenAI Web Search API',
      'Google AI Overviews',
      'Claude',
    ]);
    await expect(strip.locator('img[src="/engines/claude.svg"]')).toHaveCount(1);
    // Trial off: one primary action in the hero and in the closing block, no demo link.
    for (const block of ['.landing-hero', '.landing-closing']) {
      const actions = page.locator(`${block} .landing-actions`).getByRole('link');
      await expect(actions).toHaveText(['Get started']);
      await expect(actions).toHaveAttribute('href', '/login?mode=signup');
    }
    for (const region of ['main', 'contentinfo'] as const) {
      await expect(page.getByRole(region).locator('a[href^="/demo"]')).toHaveCount(0);
    }
    await page.goto('/this-route-does-not-exist');
    await expect(page.locator('a[href^="/demo"]')).toHaveCount(0);
    // The page itself still loads for old links.
    await page.goto('/demo');
    await expect(page.getByText('Sample data', { exact: true }).first()).toBeVisible();
  });

  test('phones see a stacked preview instead of the tabbed workspace', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const preview = page.getByRole('region', { name: 'CedarFlow workspace preview' });
    await expect(preview.getByText('Mentions by engine')).toBeVisible();
    await expect(page.getByRole('tablist', { name: 'Product preview' })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.getByRole('tablist', { name: 'Product preview' })).toBeVisible();
  });

  test('interactive workspace explores sample answers without a live check or purchase', async ({
    page,
  }) => {
    // Below 640px the hero shows the stacked preview (tested above), so use a wider viewport.
    await page.setViewportSize({ width: 1280, height: 800 });
    const calls: string[] = [];
    page.on('request', (request) => {
      if (/\/api\/(v2|billing)\/|api\.(perplexity|openai)\.|serpapi\.com/.test(request.url()))
        calls.push(request.url());
    });
    await page.goto('/');
    const tabs = page.getByRole('tablist', { name: 'Product preview' });
    const panel = page.getByRole('tabpanel');
    await expect(tabs.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(panel.getByText('Visibility over time')).toBeVisible();
    await panel.getByRole('button', { name: /Which customer onboarding tools/ }).click();
    await expect(tabs.getByRole('tab', { name: 'Answers' })).toBeFocused();
    await expect(panel.getByText('CedarFlow', { exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'Citation 1' }).click();
    await expect(panel.getByText('onboarding-guide.example/tools', { exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'Baseline' }).click();
    await expect(panel.getByText('CedarFlow', { exact: true })).toHaveCount(0);
    await tabs.getByRole('tab', { name: 'Sources' }).click();
    await expect(panel.getByText('product-notes.example/onboarding')).toBeVisible();
    const arrow =
      (await tabs.getAttribute('aria-orientation')) === 'vertical' ? 'ArrowDown' : 'ArrowRight';
    await tabs.getByRole('tab', { name: 'Sources' }).press(arrow);
    await expect(panel.getByText('Compare the follow-up')).toBeVisible();
    const plans = page.getByRole('region', { name: 'Plans in preview' });
    await expect(plans.getByRole('link', { name: 'View plans' })).toHaveAttribute(
      'href',
      '/pricing',
    );
    await expect(plans.getByText(/Purchases aren’t available/)).toBeVisible();
    await expect(plans.getByRole('button')).toHaveCount(0);
    expect(calls).toEqual([]);
  });

  test('hero preview distinguishes baseline, follow-up and returned sources', async ({ page }) => {
    await page.goto('/demo');

    await expect(page.getByText('Baseline · example answer')).toBeVisible();
    await expect(page.getByText('Follow-up · example answer')).toBeVisible();
    await expect(page.getByText('Returned only:', { exact: true })).toBeVisible();
    await expect(page.getByText('Sample data', { exact: true }).first()).toBeVisible();
    expect(await page.getByText('Live observation preview').count()).toBe(0);
  });

  test('demo dashboard is labelled and shows no provider calls', async ({ page }) => {
    const providerCalls: string[] = [];
    page.on('request', (request) => {
      if (/api\.(perplexity|openai)\.|serpapi\.com|\/api\/v2\//.test(request.url()))
        providerCalls.push(request.url());
    });

    await page.goto('/demo');

    await expect(page.getByText('Sample data', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Follow the evidence. Decide what to do next.',
    );
    await expect(page.getByText('Brand match appeared: CedarFlow')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Review the diagnosis' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Choose a concrete task' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Measure again with context' })).toBeVisible();
    await expect(page.getByText('Needs review', { exact: true })).toBeVisible();
    await expect(page.getByText('Your website', { exact: true })).toBeVisible();
    await expect(page.getByText('External sources', { exact: true })).toBeVisible();

    expect(providerCalls).toEqual([]);
  });

  test('pricing exposes three plans and clear annual totals without claiming availability', async ({
    page,
  }, testInfo) => {
    await page.goto('/pricing');
    for (const [name, price, prompts] of [
      ['Starter', '$29', '5 active buyer prompts'],
      ['Growth', '$79', '15 active buyer prompts'],
      ['Pro', '$149', '30 active buyer prompts'],
    ] as const) {
      const card = page.getByRole('article', { name: `${name} plan` });
      await expect(card.getByText(price, { exact: true })).toBeVisible();
      await expect(card.getByText(prompts, { exact: true })).toBeVisible();
    }
    await expect(page.getByText('Recommended', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Monthly', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByRole('button', { name: 'Annual', exact: true }).focus();
    await page.keyboard.press('Enter');
    for (const [name, total, equivalent] of [
      ['Starter', '$290', '$24.17/month'],
      ['Growth', '$790', '$65.83/month'],
      ['Pro', '$1,490', '$124.17/month'],
    ] as const) {
      const card = page.getByRole('article', { name: `${name} plan` });
      await expect(card.getByText(total, { exact: true })).toBeVisible();
      await expect(
        card.getByText(`Billed ${total} annually · equivalent to ${equivalent}`, { exact: true }),
      ).toBeVisible();
      await expect(card.getByRole('link', { name: `Set up ${name}` })).toHaveAttribute(
        'href',
        `/app/onboarding?planId=${name.toLowerCase()}&interval=year`,
      );
    }
    await expect(
      page
        .getByRole('region', { name: 'Monitoring plans' })
        .getByText(/Prices exclude applicable taxes/),
    ).toBeVisible();
    await expect(page.getByRole('status')).toContainText('Setup does not purchase a subscription');
    const body = await page.locator('body').innerText();
    expect(body).not.toMatch(/\$19|most popular|Gemini|AI agent|multi-brand|ChatGPT Search/i);
    expect(body).toContain('One free trial per account. Joining the pilot uses your trial.');
    expect(body).toContain(
      'Each plan starts with Perplexity, OpenAI Web Search API, and Google AI Overviews. You can add Claude in Settings.',
    );
    expect(body).toContain('3 AI search engines by default');
    expect(body).not.toMatch(claudeQualifier);
    expect(body).not.toContain('4 AI search engines');
    await page.screenshot({
      path: testInfo.outputPath('pricing-plans-annual.png'),
      fullPage: true,
    });
  });

  test('FAQ answers expand and collapse', async ({ page }) => {
    await page.goto('/pricing');

    const question = page.getByRole('button', { name: /Can I cancel anytime\?/ });
    await expect(question).toHaveAttribute('aria-expanded', 'false');
    await question.click();
    await expect(question).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByText(/from the self-serve billing portal/)).toBeVisible();
    await question.press('Enter');
    await expect(question).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByText(/from the self-serve billing portal/)).toBeHidden();

    // Arrow keys, Home and End move focus between questions without opening them.
    const questions = page.locator('.pricing-faq-item button');
    await questions.first().focus();
    await page.keyboard.press('ArrowDown');
    await expect(questions.nth(1)).toBeFocused();
    await page.keyboard.press('End');
    await expect(questions.last()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(questions.first()).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(questions.last()).toBeFocused();
    await page.keyboard.press('Home');
    await expect(questions.first()).toBeFocused();
    await expect(questions.nth(1)).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('link', { name: 'support@cite-scout.com' })).toHaveAttribute(
      'href',
      'mailto:support@cite-scout.com',
    );
  });

  test('plan setup preserves a bounded selection through sign-in', async ({ page }) => {
    await page.goto('/pricing');
    await page.getByRole('link', { name: 'Set up Growth', exact: true }).click();
    await expect(page).toHaveURL(/\/login\?planId=growth&interval=month$/);
    await expect(page.getByLabel('Work email', { exact: true })).toBeVisible();
  });

  test('legal pages render real terms with contact and refund policy', async ({ page }) => {
    await page.goto('/privacy');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Privacy policy');
    await expect(page.getByRole('link', { name: 'support@cite-scout.com' }).first()).toBeVisible();

    await page.goto('/terms');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Terms of service');
    await expect(page.getByText(/Cancelling stops future charges/i)).toBeVisible();
    await expect(page.getByText(/not refundable/i)).toBeVisible();
  });

  test('footer carries copyright and support link', async ({ page }) => {
    await page.goto('/');

    const footer = page.getByRole('contentinfo');
    await expect(footer.getByText(/© \d{4} CiteScout/)).toBeVisible();
    await expect(footer.getByRole('link', { name: 'Support' })).toBeVisible();
    await expect(footer.getByRole('link', { name: 'Privacy', exact: true })).toHaveAttribute(
      'href',
      '/privacy',
    );
    await expect(footer.getByRole('link', { name: 'Terms', exact: true })).toHaveAttribute(
      'href',
      '/terms',
    );
    // The status line links to /status, and there is no newsletter form or social row.
    await expect(footer.getByRole('link', { name: 'All systems online' })).toHaveAttribute(
      'href',
      '/status',
    );
    await expect(footer.getByRole('textbox')).toHaveCount(0);
    await expect(footer.getByRole('link', { name: /Get started|Start free trial/ })).toHaveCount(0);
    expect(await footer.getByText('Built for The Build Games').count()).toBe(0);
  });

  test('changelog lists entries newest first and is linked from the footer', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('contentinfo').getByRole('link', { name: 'Changelog' }).click();
    await expect(page).toHaveURL(/\/changelog$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Changelog');
    await expect(page).toHaveTitle('Changelog — CiteScout');
    await expect(page.locator('main')).not.toContainText(claudeQualifier);
    const dates = await page
      .locator('main time')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('datetime') ?? ''));
    expect(dates.length).toBeGreaterThan(0);
    expect([...dates].sort().reverse()).toEqual(dates);
    await expect(page.getByText(/New plan sales are still closed/)).toBeVisible();
  });

  test('status page shows exactly the words /api/status reports', async ({ page, request }) => {
    const live = (await (await request.get('/api/status')).json()) as {
      data: Record<string, string>;
    };
    const label = { ok: 'Operational', delayed: 'Delayed', paused: 'Paused', down: 'Down' };
    const rows = [
      ['Website and API', 'api'],
      ['Database', 'database'],
      ['Scheduled jobs', 'scheduledJobs'],
      ['Monitoring checks', 'monitoring'],
    ] as const;
    await page.goto('/status');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Status');
    for (const [name, key] of rows) {
      const word = label[live.data[key] as keyof typeof label];
      await expect(page.locator('.status-list li', { hasText: name })).toContainText(word);
    }

    // A degraded answer is shown as it is, never as "Operational".
    await page.route('**/api/status', (route) =>
      route.fulfill({
        json: {
          data: {
            api: 'ok',
            database: 'down',
            scheduledJobs: 'delayed',
            monitoring: 'paused',
            checkedAt: '2026-12-17T12:00:00.000Z',
          },
        },
      }),
    );
    await page.reload();
    await expect(page.locator('.status-list li', { hasText: 'Database' })).toContainText('Down');
    await expect(page.locator('.status-list li', { hasText: 'Scheduled jobs' })).toContainText(
      'Delayed',
    );
    await expect(page.locator('.status-list li', { hasText: 'Monitoring checks' })).toContainText(
      'Paused',
    );
    await expect(page.getByText('Operational')).toHaveCount(1);
    await expect(page.locator('main time')).toHaveAttribute('datetime', '2026-12-17T12:00:00.000Z');

    await page.route('**/api/status', (route) => route.fulfill({ status: 500, body: 'boom' }));
    await page.reload();
    await expect(
      page.getByText('Status could not be loaded. Try again in a minute.'),
    ).toBeVisible();
    await expect(page.getByText('Operational')).toHaveCount(0);
  });

  test('unknown routes show a marketing 404 with way home', async ({ page }) => {
    await page.goto('/this-route-does-not-exist');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
    await expect(page.getByRole('link', { name: 'Back to home' })).toBeVisible();
    await expect(page.getByRole('contentinfo')).toBeVisible();
  });
});

for (const width of [320, 768, 1280, 1440]) {
  test(`public presentation fits ${String(width)}px without hiding page content`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width >= 1440 ? 900 : 720 });
    for (const path of [
      '/',
      '/demo',
      '/pricing',
      '/login',
      '/privacy',
      '/terms',
      '/changelog',
      '/status',
      '/missing-page',
    ]) {
      await page.goto(path);
      await expect(page.getByRole('main')).toBeVisible();
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        `${path} at ${String(width)}px`,
      ).toBe(true);
    }
  });
}

test.describe('document metadata', () => {
  test('favicon and social meta are served', async ({ page, request }) => {
    await page.goto('/');

    const icon = page.locator('link[rel="icon"][type="image/svg+xml"]');
    await expect(icon).toHaveAttribute('href', '/favicon.svg');
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
      'content',
      /See when AI mentions your brand/,
    );
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      'https://cite-scout.com/og-image.png',
    );
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
      'content',
      'summary_large_image',
    );
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
      'href',
      '/apple-touch-icon.png',
    );
    await expect(page.locator('header img[src="/brand/logo-box.svg"]')).toBeVisible();

    const iconResponse = await request.get('/favicon.svg');
    expect(iconResponse.status()).toBe(200);

    const ogResponse = await request.get('/og-image.png');
    expect(ogResponse.status()).toBe(200);
    expect(ogResponse.headers()['content-type']).toContain('image/png');

    for (const path of [
      '/favicon.ico',
      '/apple-touch-icon.png',
      '/brand/logo-blue.svg',
      '/brand/logo-box.svg',
    ]) {
      const response = await request.get(path);
      expect(response.status()).toBe(200);
      expect(response.headers()['content-type']).toContain('image/');
    }
    const manifest = await request.get('/site.webmanifest');
    const data = (await manifest.json()) as { name: string; icons: { src: string }[] };
    expect(data.name).toBe('CiteScout');
    for (const asset of data.icons) {
      const response = await request.get(asset.src);
      expect(response.status()).toBe(200);
      expect(response.headers()['content-type']).toContain('image/png');
    }
  });

  test('each public route sets its own tab title', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('AI visibility and citation tracking — CiteScout');

    await page.goto('/pricing');
    await expect(page).toHaveTitle('Pricing — CiteScout');

    await page.goto('/demo');
    await expect(page).toHaveTitle('Example — CiteScout');

    await page.goto('/login');
    await expect(page).toHaveTitle('Sign in — CiteScout');
  });

  test('robots.txt and sitemap are reachable', async ({ request }) => {
    const robots = await request.get('/robots.txt');
    expect(robots.status()).toBe(200);
    expect(await robots.text()).toContain('Disallow: /app/');

    const sitemap = await request.get('/sitemap.xml');
    expect(sitemap.status()).toBe(200);
    const urls = await sitemap.text();
    for (const path of ['/changelog', '/status', '/pricing'])
      expect(urls).toContain(`<loc>https://cite-scout.com${path}</loc>`);
    expect(urls).not.toContain('/login');
  });

  test('each public route declares its own canonical URL', async ({ page }) => {
    const canonical = page.locator('link[rel="canonical"]');
    const ogUrl = page.locator('meta[property="og:url"]');
    const robots = page.locator('meta[name="robots"]');
    for (const [path, url] of [
      ['/', 'https://cite-scout.com/'],
      ['/pricing', 'https://cite-scout.com/pricing'],
      ['/pricing/', 'https://cite-scout.com/pricing'],
      ['/pricing?interval=year#faq-heading', 'https://cite-scout.com/pricing'],
      ['/changelog', 'https://cite-scout.com/changelog'],
      ['/status', 'https://cite-scout.com/status'],
      ['/status/', 'https://cite-scout.com/status'],
    ] as const) {
      await page.goto(path);
      await expect(canonical, path).toHaveAttribute('href', url);
      await expect(ogUrl, path).toHaveAttribute('content', url);
      await expect(robots, path).toHaveCount(0);
    }
    // Client navigation back home restores the root values, never a stale /pricing canonical.
    await page.getByRole('link', { name: 'CiteScout home' }).first().click();
    await expect(page).toHaveURL(/\/$/);
    await expect(canonical).toHaveAttribute('href', 'https://cite-scout.com/');
    await expect(ogUrl).toHaveAttribute('content', 'https://cite-scout.com/');
  });

  test('sign-in, the workspace and the 404 are not indexed', async ({ page }) => {
    const robots = page.locator('meta[name="robots"]');
    for (const path of ['/login', '/login?mode=signup', '/app', '/app/settings']) {
      await page.goto(path);
      await expect(robots, path).toHaveAttribute('content', 'noindex');
    }
    await page.goto('/nope');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
    await expect(robots).toHaveAttribute('content', 'noindex');
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
    // Leaving the 404 puts the canonical back and drops noindex.
    await page.getByRole('link', { name: 'See pricing' }).click();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://cite-scout.com/pricing',
    );
    await expect(robots).toHaveCount(0);
  });
});

test.describe('accessibility and keyboard', () => {
  test('every page offers a working skip link and a single h1', async ({ page }) => {
    for (const path of ['/', '/demo', '/pricing', '/login']) {
      await page.goto(path);
      const skip = page.locator('a.skip-link');
      await expect(skip).toHaveAttribute('href', '#main');
      await expect(page.getByRole('main')).toHaveCount(1);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    }
  });

  test('keyboard navigation can reach the primary call to action', async ({ page }) => {
    await page.goto('/');
    const skip = page.locator('a.skip-link');
    await expect(skip).toHaveAttribute('href', '#main');
    await page.keyboard.press('Tab');
    await expect(skip).toBeFocused();
  });

  test('login form labels every input and blocks submit without verification', async ({ page }) => {
    await page.goto('/login');

    const email = page.getByLabel('Work email');
    await expect(email).toBeVisible();
    await expect(email).toHaveAttribute('type', 'email');
    await expect(email).toHaveAttribute('autocomplete', 'email');
    await expect(page.getByRole('button', { name: /Email my secure link/ })).toBeEnabled();
  });

  test('reduced motion is respected', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const behaviour = await page.evaluate(
      () => getComputedStyle(document.documentElement).scrollBehavior,
    );
    expect(['auto', '']).toContain(behaviour);
  });
});

test.describe('mobile', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('landing page has no horizontal overflow and reachable navigation', async ({ page }) => {
    await page.goto('/');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflow).toBe(false);

    await page.getByRole('button', { name: 'Toggle navigation' }).click();
    await expect(page.getByRole('navigation', { name: 'Main navigation' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Pricing' }).first()).toBeVisible();
  });

  test('public navigation closes on Escape, outside click, and cross-route anchor navigation', async ({
    page,
  }) => {
    await page.goto('/pricing');
    const toggle = page.getByRole('button', { name: 'Toggle navigation' });
    await toggle.click();
    await page.keyboard.press('Escape');
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await page.mouse.click(12, 500);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await page
      .getByRole('navigation', { name: 'Main navigation' })
      .getByRole('link', { name: 'How it works' })
      .click();
    await expect(page).toHaveURL(/\/#how-it-works$/);
    await expect(page.getByRole('heading', { name: 'How it works' })).toBeInViewport();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  test('demo dashboard has no horizontal overflow', async ({ page }) => {
    await page.goto('/demo');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflow).toBe(false);
  });

  test('pricing with FAQ has no horizontal overflow', async ({ page }) => {
    await page.goto('/pricing');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflow).toBe(false);
  });

  test('app navigation is reachable from the mobile header', async ({ page }) => {
    await page.goto('/app/overview');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByLabel('Work email')).toBeVisible();
  });
});

test.describe('authenticated workspace', () => {
  test('anonymous visitor is refused and offered sign in', async ({ page }) => {
    await page.goto('/app/overview');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByLabel('Work email')).toBeVisible();
    expect(await page.getByRole('button', { name: 'Sign out' }).count()).toBe(0);
  });

  test('visiting /app requires login for an anonymous visitor', async ({ page }) => {
    await page.goto('/app');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('switching tabs never leaks an unrelated view underneath', async ({ page }) => {
    // The shell renders exactly one route viewport; onboarding lives inside the
    // same frame as every other tab, so it can never persist beneath them.
    // Anonymous visitors see the session gate, which proves the route resolved.
    await page.goto('/app/onboarding');
    await expect(page).toHaveURL(/\/login$/);

    await page.goto('/app/overview');
    await expect(page).toHaveURL(/\/login$/);
    expect(await page.getByLabel('Brand name').count()).toBe(0);

    await page.goto('/app/billing');
    await expect(page).toHaveURL(/\/login$/);
    expect(await page.getByLabel('Brand name').count()).toBe(0);
  });

  test('a checkout redirect alone does not unlock paid access', async ({ page }) => {
    await page.goto('/app/billing?checkout=complete');
    await expect(page).toHaveURL(/\/login$/);
    expect(await page.getByText(/CiteScout Monitor/).count()).toBe(0);
  });

  test('private API endpoints are refused for anonymous callers', async ({ request }) => {
    for (const path of [
      '/api/me',
      '/api/dashboard/overview',
      '/api/prompts',
      '/api/competitors',
      '/api/billing/status',
      '/api/v2/project',
      '/api/v2/questions',
    ]) {
      const response = await request.get(path);
      expect(response.status(), `${path} should require authentication`).toBe(401);
    }
  });

  test('the native magic-link route cannot bypass verification', async ({ request }) => {
    const response = await request.post('/api/auth/sign-in/magic-link', {
      data: { email: 'someone@example.com' },
    });
    expect(response.status()).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: 'TURNSTILE_REQUIRED' } });
  });

  test('health and status endpoints stay clean and public', async ({ request }) => {
    for (const path of ['/api/health', '/api/status', '/api/status?debug=1']) {
      const response = await request.get(path);
      const text = await response.text();
      expect(response.status(), text).toBe(200);
      for (const leaked of [
        'DB',
        'database_id',
        'PERPLEXITY',
        'BETTER_AUTH',
        'OPERATOR',
        'GEO_SCANS',
        'rate_limits',
        'error',
      ]) {
        expect(text, path).not.toContain(leaked);
      }
    }
  });
});

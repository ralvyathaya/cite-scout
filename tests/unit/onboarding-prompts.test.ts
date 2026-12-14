import { expect, it, vi } from 'vitest';
import {
  generateMarketPrompts,
  generateSiteProfile,
  pickSiteLinks,
  readWebsitePages,
  regenerateMarketPrompt,
} from '../../src/integrations/onboarding';
import {
  matchesLanguageScript,
  validateMarketPrompts,
  type SiteProfile,
} from '../../src/shared/onboarding';
import { onboardingErrorResponse, onboardingRequest, regenerateRequest } from '../../src/server/v2/onboarding';

const profile: SiteProfile = {
  brandName: 'CedarFlow',
  brandEvidence: 'CedarFlow helps teams onboard customers',
  category: 'customer onboarding software',
  audience: 'small B2B SaaS teams',
  offers: ['Onboarding checklists'],
  siteLanguage: 'en',
  tone: 'plain',
  competitors: [{ name: 'Userflow', reason: 'Same category' }],
};
const ctx = { language: 'de', brandName: 'CedarFlow', domain: 'cedarflow.example' };
const german = (i: number) => `Welche Software hilft Teams beim Einarbeiten von Kunden Variante ${i}?`;

function envelope(body: unknown, model = 'gpt-6-luna-2026-10-01') {
  return Response.json({
    status: 'completed',
    model,
    usage: { input_tokens: 1000, output_tokens: 500 },
    output: [
      {
        type: 'message',
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', text: JSON.stringify(body) }],
      },
    ],
  });
}
const tenGerman = (extra: Record<number, string> = {}) => ({
  language: 'de',
  prompts: Array.from({ length: 10 }, (_, i) => ({
    text: extra[i] ?? german(i),
    intent: 'discovery' as const,
  })),
});

it('checks the script of non-Latin languages and Latin text for Latin languages', () => {
  expect(matchesLanguageScript('おすすめの顧客オンボーディングツールは何ですか', 'ja')).toBe(true);
  expect(matchesLanguageScript('顾客入职软件哪个好用', 'zh')).toBe(true);
  expect(matchesLanguageScript('Which onboarding tool is best?', 'ja')).toBe(false);
  expect(matchesLanguageScript('सबसे अच्छा ऑनबोर्डिंग टूल कौन सा है', 'hi')).toBe(true);
  expect(matchesLanguageScript('أفضل أداة لإعداد العملاء', 'ar')).toBe(true);
  expect(matchesLanguageScript('Welche Software ist die beste?', 'de')).toBe(true);
  expect(matchesLanguageScript('最好的客户入职软件是什么', 'de')).toBe(false);
});
it('drops duplicates, brand or domain mentions, links and wrong-script prompts', () => {
  const { accepted, rejected } = validateMarketPrompts(
    [
      { text: german(1), intent: 'discovery' },
      { text: german(1).toUpperCase(), intent: 'pricing' },
      { text: 'Ist CedarFlow gut für kleine Teams?', intent: 'comparison' },
      { text: 'Was kostet cedarflow.example im Monat?', intent: 'pricing' },
      { text: 'Welche Tools findest du auf https://x.example?', intent: 'discovery' },
      { text: 'Which onboarding tool should we buy for our team?', intent: 'discovery' },
    ],
    ctx,
  );
  expect(accepted).toHaveLength(1);
  expect(rejected.map((r) => r.reason)).toEqual(['duplicate', 'brand', 'brand', 'link', 'language']);
});
it('writes 10 prompts in the market language with one bounded request and no tools', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(envelope(tenGerman()));
  const out = await generateMarketPrompts(
    'synthetic-secret',
    profile,
    { domain: 'cedarflow.example' },
    { country: 'DE', language: 'de' },
    {},
    fetcher,
  );
  expect(out.prompts).toHaveLength(10);
  expect(out.rejected).toBe(0);
  expect(out.estimatedCostUsd).toBeCloseTo(0.00035);
  const sent = fetcher.mock.calls[0]?.[1]?.body;
  const body = JSON.parse(typeof sent === 'string' ? sent : '{}') as Record<string, unknown>;
  expect(body).toMatchObject({ store: false, text: { format: { type: 'json_schema', strict: true } } });
  expect(body).not.toHaveProperty('tools');
  expect(String(body.instructions)).toContain('German (de)');
  expect(JSON.stringify(body)).not.toContain('synthetic-secret');
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it('rejects output in the wrong language, a wrong language field, and too few valid prompts', async () => {
  const args = [profile, { domain: 'cedarflow.example' }, { country: 'DE', language: 'de' }] as const;
  const wrongField = vi.fn().mockResolvedValue(envelope({ ...tenGerman(), language: 'en' }));
  await expect(generateMarketPrompts('k', ...args, {}, wrongField)).rejects.toThrow(
    'SUGGESTION_INVALID_DRAFT',
  );
  const english = Object.fromEntries(
    Array.from({ length: 6 }, (_, i) => [i, `Which onboarding tool is best for team ${i}?`]),
  );
  const mostlyWrong = vi.fn().mockResolvedValue(envelope(tenGerman(english)));
  await expect(generateMarketPrompts('k', ...args, {}, mostlyWrong)).rejects.toThrow(
    'SUGGESTION_INVALID_DRAFT',
  );
  expect(mostlyWrong).toHaveBeenCalledTimes(1);
  const few = vi.fn().mockResolvedValue(envelope(tenGerman({ 0: 'Ist CedarFlow gut für Teams?' })));
  expect((await generateMarketPrompts('k', ...args, {}, few)).rejected).toBe(1);
});
it('regenerates one prompt that differs from the ones to avoid', async () => {
  const fetcher = vi.fn().mockResolvedValue(
    envelope({
      language: 'de',
      prompts: [
        { text: german(1), intent: 'pricing' },
        { text: german(2), intent: 'pricing' },
        { text: german(3), intent: 'pricing' },
      ],
    }),
  );
  const out = await regenerateMarketPrompt(
    'k',
    profile,
    { domain: 'cedarflow.example' },
    { country: 'DE', language: 'de' },
    { intent: 'pricing', avoid: [german(1)] },
    fetcher,
  );
  expect(out.prompt).toEqual({ text: german(2), intent: 'pricing' });
});
it('validates the site profile evidence and reports unknown pricing as null', async () => {
  const source = {
    url: 'https://cedarflow.example/',
    domain: 'cedarflow.example',
    title: 'CedarFlow',
    description: '',
    text: 'CedarFlow helps teams onboard customers every day',
  };
  const ok = vi.fn().mockResolvedValue(envelope(profile, 'other-model'));
  expect((await generateSiteProfile('k', source, ok)).estimatedCostUsd).toBeNull();
  const invented = vi.fn().mockResolvedValue(envelope({ ...profile, brandEvidence: 'Invented' }));
  await expect(generateSiteProfile('k', source, invented)).rejects.toThrow('SUGGESTION_INVALID_DRAFT');
});
it('picks at most two same-domain about, pricing or product pages', () => {
  const html = `<a href="/pricing">p</a><a href="https://evil.example/about">x</a><a href="/about-us/">a</a>
    <a href="/features">f</a><a href="/blog">b</a><a href="http://cedarflow.example/about">insecure</a>`;
  expect(pickSiteLinks(html, 'https://cedarflow.example/', 'cedarflow.example')).toEqual([
    'https://cedarflow.example/about-us',
    'https://cedarflow.example/pricing',
  ]);
});
it('reads homepage plus extra pages through the guard and skips a failing extra page', async () => {
  const home =
    '<html><head><title>CedarFlow</title></head><body><a href="/about">About</a><a href="/pricing">Pricing</a><p>CedarFlow helps teams onboard customers.</p></body></html>';
  const fetcher = vi.fn<typeof fetch>().mockImplementation((url) => {
    const path = new URL(String(url)).pathname;
    if (path === '/') return Promise.resolve(new Response(home, { headers: { 'Content-Type': 'text/html' } }));
    if (path === '/about')
      return Promise.resolve(
        new Response('<p>About our company story</p>', { headers: { 'Content-Type': 'text/html' } }),
      );
    return Promise.resolve(new Response('nope', { status: 500 }));
  });
  const page = await readWebsitePages('cedarflow.example', fetcher, vi.fn().mockResolvedValue(['1.1.1.1']));
  expect(page.text).toContain('About our company story');
  expect(fetcher).toHaveBeenCalledTimes(3);
});
it('accepts old and new request shapes and caps markets at 5', () => {
  const base = { website: 'cedarflow.example', requestId: crypto.randomUUID() };
  expect(onboardingRequest.safeParse(base).success).toBe(true);
  const m = { country: 'DE', language: 'de' };
  expect(onboardingRequest.safeParse({ ...base, markets: [m] }).success).toBe(true);
  expect(onboardingRequest.safeParse({ ...base, markets: Array(6).fill(m) }).success).toBe(false);
  expect(regenerateRequest.parse({ ...base, market: m }).avoid).toEqual([]);
  expect(onboardingErrorResponse('MARKET_UNSUPPORTED')?.status).toBe(422);
  expect(onboardingErrorResponse('SOMETHING_ELSE')).toBeNull();
});

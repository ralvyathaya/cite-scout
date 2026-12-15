import { describe, expect, it, vi } from 'vitest';
import { submitDataForSeo } from '../../src/integrations/dataforseo/client';
import { captureOpenAiGeo } from '../../src/integrations/openai/geo';
import { capturePerplexityGeo } from '../../src/integrations/perplexity/geo';
import { captureSerpApiGeo } from '../../src/integrations/serpapi/geo';
import { geoSurfaces, type GeoEngine, type GeoRequestContext } from '../../src/shared/geo';

// Mocked fetchers only: no real provider call is made.
const context = (
  engine: GeoEngine,
  languageCode: string,
  locationCode: number,
): GeoRequestContext => ({
  schemaVersion: 'geo-context-1',
  projectId: 'p',
  contextVersion: 1,
  settingsRevision: 1,
  promptId: 'q',
  promptVersionId: 'qv',
  promptText: 'beste Analyse-Tools?',
  engine,
  ...geoSurfaces[engine],
  collectorVersion: 'geo-collector-1',
  languageCode,
  locationCode,
  device: 'desktop',
  forceWebSearch: false,
  brand: { id: 'b', name: 'Orbit', domain: 'orbit.example' },
  competitors: [],
  instructionVersion: 'neutral-research-1',
  maxOutputTokens: 500,
});
const DE = ['de', 2276] as const;
const TH: [string, number] = ['th', 2764]; // Thailand: no launch support
const US_DE: [string, number] = ['de', 2840]; // not a market

const fail = () => vi.fn<typeof fetch>().mockRejectedValue(new Error('must not be called'));
const url = (fetcher: ReturnType<typeof fail>) => {
  const input = fetcher.mock.calls[0]?.[0];
  return new URL(input instanceof Request ? input.url : String(input));
};
/** JSON body of the first request the mocked fetcher saw. */
const bodyOf = (fetcher: ReturnType<typeof fail>): unknown => {
  const body = fetcher.mock.calls[0]?.[1]?.body;
  return JSON.parse(typeof body === 'string' ? body : '');
};

describe('market locales in providers', () => {
  it('SerpApi sends gl/hl for Google and mkt for Bing from the market', async () => {
    const ok = () =>
      new Response(
        JSON.stringify({ search_metadata: { id: 's', status: 'Success' }, organic_results: [] }),
      );
    const google = vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(ok()));
    await captureSerpApiGeo(
      'k',
      context('google_aio', ...DE),
      () => Promise.resolve(),
      google,
    ).catch(() => null);
    expect(Object.fromEntries(url(google).searchParams)).toMatchObject({ gl: 'de', hl: 'de' });
    const bing = vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(ok()));
    await captureSerpApiGeo(
      'k',
      context('bing_copilot', ...DE),
      () => Promise.resolve(),
      bing,
    ).catch(() => null);
    expect(url(bing).searchParams.get('mkt')).toBe('de-DE');
  });

  it.each([TH, US_DE])('fails clearly without a request for %s/%i', async (lang, loc) => {
    const f = fail();
    await expect(
      captureSerpApiGeo('k', context('google_aio', lang, loc), () => Promise.resolve(), f),
    ).rejects.toThrow('SERPAPI_UNSUPPORTED_LOCALE');
    await expect(
      submitDataForSeo('l', 'p', context('google_aio', lang, loc), 't', f),
    ).rejects.toThrow('UNSUPPORTED_LOCALE');
    await expect(capturePerplexityGeo('k', context('perplexity', lang, loc), f)).rejects.toThrow(
      'UNSUPPORTED_LOCALE',
    );
    await expect(captureOpenAiGeo('k', context('openai_web_search', lang, loc), f)).rejects.toThrow(
      'UNSUPPORTED_LOCALE',
    );
    expect(f).not.toHaveBeenCalled();
  });

  it('DataForSEO keeps the supported market codes', async () => {
    const f = vi.fn<typeof fetch>().mockRejectedValue(new Error('stop'));
    await submitDataForSeo('l', 'p', context('bing_copilot', ...DE), 't', f).catch(() => null);
    const body = bodyOf(f) as unknown[];
    expect(body[0]).toMatchObject({ language_code: 'de', location_code: 2276 });
  });

  it('OpenAI adds user_location and a language hint for non-US markets only', async () => {
    const f = vi.fn<typeof fetch>().mockRejectedValue(new Error('stop'));
    await captureOpenAiGeo('k', context('openai_web_search', ...DE), f).catch(() => null);
    const de = bodyOf(f) as {
      tools: unknown[];
      instructions: string;
    };
    expect(de.tools[0]).toMatchObject({ user_location: { type: 'approximate', country: 'DE' } });
    expect(de.instructions).toContain('Answer in German for users in Germany.');
    const g = vi.fn<typeof fetch>().mockRejectedValue(new Error('stop'));
    await captureOpenAiGeo('k', context('openai_web_search', 'en', 2840), g).catch(() => null);
    const us = bodyOf(g) as {
      tools: object[];
      instructions: string;
    };
    expect(us.tools[0]).not.toHaveProperty('user_location');
    expect(us.instructions).not.toContain('Answer in');
  });

  it('Perplexity adds a language hint for non-US markets only', async () => {
    const f = vi.fn<typeof fetch>().mockRejectedValue(new Error('stop'));
    await capturePerplexityGeo('k', context('perplexity', ...DE), f).catch(() => null);
    const de = bodyOf(f) as {
      instructions: string;
    };
    expect(de.instructions).toContain('Answer in German for users in Germany.');
    const g = vi.fn<typeof fetch>().mockRejectedValue(new Error('stop'));
    await capturePerplexityGeo('k', context('perplexity', 'en', 2840), g).catch(() => null);
    const us = bodyOf(g) as {
      instructions: string;
    };
    expect(us.instructions).not.toContain('Answer in');
  });
});

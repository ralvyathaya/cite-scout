import { describe, expect, it } from 'vitest';
import {
  LAUNCH_MARKET_IDS,
  countryName,
  engineLocale,
  flagEmoji,
  getMarket,
  isMarketSupported,
  languageName,
  listCountries,
  listLanguages,
  listMarkets,
  listSupportedMarkets,
  marketLabel,
  marketStatusLabel,
  parseMarketId,
} from '../../src/shared/markets';

describe('markets', () => {
  it('marks exactly the launch markets as supported', () => {
    const ids = listSupportedMarkets().map((m) => m.id).sort();
    expect(ids).toEqual([...LAUNCH_MARKET_IDS].sort());
    for (const cc of ['US', 'GB', 'CA', 'AU', 'DE', 'FR', 'ES', 'BR', 'JP', 'IN', 'ID']) {
      expect(listSupportedMarkets().some((m) => m.country === cc)).toBe(true);
    }
  });

  it('is broad and every other market is coming soon', () => {
    expect(listCountries().length).toBeGreaterThan(100);
    expect(listLanguages().length).toBeGreaterThan(40);
    const th = getMarket('TH-th')!;
    expect(th.supported).toBe(false);
    expect(Object.values(th.engines).every((v) => v === false)).toBe(true);
    expect(marketStatusLabel('TH-th')).toBe('Coming soon');
    expect(marketStatusLabel('DE-de')).toBe('Available');
    expect(isMarketSupported('XX-xx')).toBe(false);
  });

  it('has unique ids and valid codes', () => {
    const all = listMarkets();
    expect(new Set(all.map((m) => m.id)).size).toBe(all.length);
    for (const m of all) {
      expect(m.country).toMatch(/^[A-Z]{2}$/);
      expect(m.language).toMatch(/^[a-z]{2}$/);
    }
  });

  it('maps location codes for launch countries', () => {
    expect(getMarket('DE-de')?.locationCode).toBe(2276);
    expect(getMarket('TH-th')?.locationCode).toBeNull();
  });

  it('parses ids and is case tolerant', () => {
    expect(parseMarketId('de-DE')).toEqual({ country: 'DE', language: 'de' });
    expect(parseMarketId('nope')).toBeNull();
    expect(getMarket('de-DE')?.id).toBe('DE-de');
  });

  it('builds flags and names', () => {
    expect(flagEmoji('DE')).toBe('\u{1F1E9}\u{1F1EA}');
    expect(flagEmoji('x')).toBe('');
    expect(countryName('DE')).toBe('Germany');
    expect(languageName('de')).toBe('German');
    expect(languageName('de', true)).toBe('Deutsch');
    expect(marketLabel('DE-de')).toContain('Germany (German)');
  });

  it('maps engine locales', () => {
    expect(engineLocale('DE-de', 'google_aio')).toEqual({ gl: 'de', hl: 'de' });
    expect(engineLocale('DE-de', 'bing_copilot')).toEqual({ mkt: 'de-DE' });
    expect(engineLocale('DE-de', 'perplexity')).toEqual({ country: 'DE', language: 'de' });
    expect(engineLocale('bad', 'perplexity')).toBeNull();
  });
});

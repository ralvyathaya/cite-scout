import type { GeoRequestContext } from '../shared/geo';
import {
  countryName,
  languageName,
  listMarkets,
  type Engine,
  type Market,
} from '../shared/markets';

/**
 * Find the market a request context points at (DataForSEO location code + language).
 * Returns null when no market matches or the market does not support the engine.
 * Providers must fail on null; never fall back to US/en.
 * `engine` null means "any engine" (providers without a market flag, e.g. chatgpt_search).
 */
export function marketForContext(
  context: Pick<GeoRequestContext, 'languageCode' | 'locationCode'>,
  engine: Engine | null,
): Market | null {
  const language = context.languageCode.slice(0, 2).toLowerCase();
  const market = listMarkets().find(
    (m) => m.locationCode === context.locationCode && m.language === language,
  );
  if (!market?.supported) return null;
  return engine === null || market.engines[engine] ? market : null;
}

export function isDefaultMarket(market: Market): boolean {
  return market.id === 'US-en';
}

/** Plain-language hint for engines that take no locale parameter. */
export function localeInstruction(market: Market): string {
  return `Answer in ${languageName(market.language)} for users in ${countryName(market.country)}.`;
}

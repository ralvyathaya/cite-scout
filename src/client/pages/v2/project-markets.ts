import { countryName, getMarket, languageName } from '../../../shared/markets';

/** Shape of GET and PATCH /api/v2/project/markets. */
export interface ProjectMarket {
  /** project_markets row id (what a prompt points at). */
  id: string;
  /** "DE-de" */
  marketId: string;
  country: string;
  language: string;
  isPrimary: boolean;
}
export interface ProjectMarketsPayload {
  markets: ProjectMarket[];
  limit: number;
  planId: string | null;
  contextVersion: number;
}

/** Market ids in display order: the main market first. */
export const marketIds = (markets: readonly ProjectMarket[]): string[] =>
  [...markets].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)).map((m) => m.marketId);

/** PATCH body from a chosen list. The first id is the main market. */
export function patchBody(chosen: readonly string[], contextVersion: number) {
  return {
    expectedContextVersion: contextVersion,
    markets: chosen.map((id, i) => {
      const [country = '', language = ''] = id.split('-');
      return { country, language, primary: i === 0 };
    }),
  };
}

/** Moves one market to the front so it becomes the main market. */
export const withPrimary = (chosen: readonly string[], id: string): string[] =>
  chosen.includes(id) ? [id, ...chosen.filter((x) => x !== id)] : [...chosen];

/**
 * "Canada · French" for a market id, plain text for native <option>s (emoji flags show as
 * letters on Windows; the CountryFlag component draws flags elsewhere). Falls back to the id.
 */
export function marketTag(id: string | null | undefined): string {
  const market = id ? getMarket(id) : undefined;
  return market ? `${countryName(market.country)} · ${languageName(market.language)}` : (id ?? '');
}

/** Market id ("DE-de") for a prompt, or null when the prompt has no market (older prompts). */
export function promptMarketId(
  rowId: string | null | undefined,
  markets: readonly ProjectMarket[],
): string | null {
  return rowId ? (markets.find((m) => m.id === rowId)?.marketId ?? null) : null;
}

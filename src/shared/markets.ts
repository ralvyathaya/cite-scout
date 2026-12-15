/**
 * Static market data. A market = country + language (id like "DE-de").
 * Pure data and helpers: no network, no DB. Safe for client and server.
 *
 * Public API (keep small):
 *   types:   Engine, Market, MarketSupport
 *   data:    ENGINES, LAUNCH_MARKET_IDS
 *   lookup:  getMarket(id), listMarkets(), listSupportedMarkets(), listCountries(), listLanguages()
 *   helpers: marketId(country, language), parseMarketId(id), isMarketSupported(id),
 *            flagEmoji(country), countryName(code), languageName(code, native?),
 *            marketLabel(id), marketStatusLabel(id), engineLocale(id, engine)
 *
 * Launch-supported markets have supported=true. Every other market has
 * supported=false and the UI shows "Coming soon". Do not fake support.
 */

export type Engine = 'google_aio' | 'bing_copilot' | 'perplexity' | 'openai_web_search';
export const ENGINES: readonly Engine[] = ['google_aio', 'bing_copilot', 'perplexity', 'openai_web_search'];

export type MarketSupport = Record<Engine, boolean>;

export interface Market {
  /** "<COUNTRY>-<language>", e.g. "DE-de". */
  id: string;
  /** ISO 3166-1 alpha-2, upper case. */
  country: string;
  /** ISO 639-1, lower case. */
  language: string;
  /** DataForSEO location code, or null when not mapped yet. */
  locationCode: number | null;
  engines: MarketSupport;
  /** True when at least one engine supports the market (launch markets only for now). */
  supported: boolean;
}

/** Launch-supported markets. Item C may tighten per-engine flags later. */
export const LAUNCH_MARKET_IDS: readonly string[] = [
  'US-en', 'GB-en', 'CA-en', 'CA-fr', 'AU-en', 'DE-de', 'FR-fr', 'ES-es', 'BR-pt', 'JP-ja', 'IN-en', 'IN-hi', 'ID-id',
];

/** DataForSEO location codes for launch countries. */
const LOCATION_CODES: Record<string, number> = {
  US: 2840, GB: 2826, CA: 2124, AU: 2036, DE: 2276, FR: 2250, ES: 2724, BR: 2076, JP: 2392, IN: 2356, ID: 2360,
};

// Country -> languages people use there (first is the main one). Compact: "CC:l1,l2 ...".
const COUNTRY_LANGUAGE_SOURCE = `
AE:ar,en AF:ps,fa AL:sq AM:hy AO:pt AR:es AT:de AU:en AZ:az BA:bs,hr,sr BD:bn BE:nl,fr,de BG:bg BH:ar BO:es BR:pt
BY:be,ru CA:en,fr CH:de,fr,it CL:es CM:fr,en CN:zh CO:es CR:es CU:es CY:el,tr CZ:cs DE:de DK:da DO:es DZ:ar EC:es
EE:et EG:ar ES:es,ca ET:am FI:fi,sv FR:fr GB:en GE:ka GH:en GR:el GT:es HK:zh,en HN:es HR:hr HU:hu ID:id IE:en
IL:he,ar IN:en,hi IQ:ar IR:fa IS:is IT:it JM:en JO:ar JP:ja KE:en,sw KG:ky KH:km KR:ko KW:ar KZ:kk,ru LA:lo LB:ar
LK:si,ta LT:lt LU:fr,de LV:lv MA:ar,fr MD:ro MG:mg MK:mk MM:my MN:mn MX:es MY:ms,en MZ:pt NG:en NI:es NL:nl NO:no
NP:ne NZ:en OM:ar PA:es PE:es PH:en,tl PK:ur,en PL:pl PR:es,en PT:pt PY:es QA:ar RO:ro RS:sr RU:ru RW:rw SA:ar
SD:ar SE:sv SG:en,zh SI:sl SK:sk SN:fr SV:es SY:ar TH:th TN:ar TR:tr TW:zh TZ:sw,en UA:uk UG:en UY:es US:en,es
UZ:uz VE:es VN:vi YE:ar ZA:en,af ZM:en ZW:en
`;

const COUNTRY_LANGUAGES: Record<string, string[]> = Object.fromEntries(
  COUNTRY_LANGUAGE_SOURCE.trim()
    .split(/\s+/)
    .map((entry) => {
      const [cc = '', langs = ''] = entry.split(':');
      return [cc, langs.split(',')];
    }),
);

const ALL_ENGINES_ON: MarketSupport = { google_aio: true, bing_copilot: true, perplexity: true, openai_web_search: true };
const ALL_ENGINES_OFF: MarketSupport = { google_aio: false, bing_copilot: false, perplexity: false, openai_web_search: false };

export function marketId(country: string, language: string): string {
  return `${country.toUpperCase()}-${language.toLowerCase()}`;
}

/** Returns null when the id is not "<2 letters>-<2 letters>". */
export function parseMarketId(id: string): { country: string; language: string } | null {
  const m = /^([A-Za-z]{2})-([A-Za-z]{2})$/.exec(id);
  return m?.[1] && m[2] ? { country: m[1].toUpperCase(), language: m[2].toLowerCase() } : null;
}

function buildMarkets(): Market[] {
  const launch = new Set(LAUNCH_MARKET_IDS);
  const out: Market[] = [];
  for (const [country, langs] of Object.entries(COUNTRY_LANGUAGES)) {
    for (const language of langs) {
      const id = marketId(country, language);
      const supported = launch.has(id);
      out.push({
        id,
        country,
        language,
        locationCode: LOCATION_CODES[country] ?? null,
        engines: { ...(supported ? ALL_ENGINES_ON : ALL_ENGINES_OFF) },
        supported,
      });
    }
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

const MARKETS: readonly Market[] = buildMarkets();
const BY_ID = new Map(MARKETS.map((m) => [m.id, m]));

export function getMarket(id: string): Market | undefined {
  const p = parseMarketId(id);
  return p ? BY_ID.get(marketId(p.country, p.language)) : undefined;
}

/** All markets (supported and coming soon), sorted by id. */
export function listMarkets(): Market[] {
  return MARKETS.map((m) => ({ ...m, engines: { ...m.engines } }));
}

export function listSupportedMarkets(): Market[] {
  return listMarkets().filter((m) => m.supported);
}

export function isMarketSupported(id: string): boolean {
  return getMarket(id)?.supported === true;
}

/** Country codes sorted by English name. */
export function listCountries(): string[] {
  return Object.keys(COUNTRY_LANGUAGES).sort((a, b) => countryName(a).localeCompare(countryName(b)));
}

/** Language codes used by at least one market, sorted by English name. */
export function listLanguages(): string[] {
  const set = new Set(MARKETS.map((m) => m.language));
  return [...set].sort((a, b) => languageName(a).localeCompare(languageName(b)));
}

/** Emoji flag from an ISO 3166 code (regional indicator letters). Empty string if invalid. */
export function flagEmoji(country: string): string {
  if (!/^[A-Za-z]{2}$/.test(country)) return '';
  return Array.from(country.toUpperCase()).map((c) => String.fromCodePoint(0x1f1e6 + c.charCodeAt(0) - 65)).join('');
}

function displayName(type: 'region' | 'language', code: string, locale: string): string | undefined {
  try {
    return new Intl.DisplayNames([locale], { type, fallback: 'none' }).of(code) ?? undefined;
  } catch {
    return undefined;
  }
}

export function countryName(code: string): string {
  return displayName('region', code.toUpperCase(), 'en') ?? code.toUpperCase();
}

/** English name by default; native=true gives the name in the language itself (e.g. "Deutsch"). */
export function languageName(code: string, native = false): string {
  const c = code.toLowerCase();
  return displayName('language', c, native ? c : 'en') ?? c;
}

/** e.g. "🇩🇪 Germany (German)". Falls back to the id for unknown markets. */
export function marketLabel(id: string): string {
  const p = parseMarketId(id);
  if (!p) return id;
  return `${flagEmoji(p.country)} ${countryName(p.country)} (${languageName(p.language)})`;
}

/** "Coming soon" for unsupported or unknown markets, otherwise "Available". */
export function marketStatusLabel(id: string): string {
  return isMarketSupported(id) ? 'Available' : 'Coming soon';
}

/**
 * Locale hint for an engine: Google gets gl/hl, Bing gets mkt ("de-DE"),
 * Perplexity and OpenAI get country and language hints. Null for unknown markets.
 */
export function engineLocale(
  id: string,
  engine: Engine,
): { gl: string; hl: string } | { mkt: string } | { country: string; language: string } | null {
  const p = parseMarketId(id);
  if (!p) return null;
  if (engine === 'google_aio') return { gl: p.country.toLowerCase(), hl: p.language };
  if (engine === 'bing_copilot') return { mkt: `${p.language}-${p.country}` };
  return { country: p.country, language: p.language };
}

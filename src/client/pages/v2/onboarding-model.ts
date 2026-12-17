import { normalizeDomain, normalizeText } from '../../../domain/normalization';
import { getMarket, listSupportedMarkets } from '../../../shared/markets';
import { defaultGeoEngines, geoRoundFit, type GeoEngine } from '../../../shared/geo';
import { marketLimit } from '../../../shared/plans';
import type {
  ProjectPromptInput,
  MarketPromptSet,
  OnboardingPromptsSuggestion,
  PromptIntent,
} from '../../../shared/onboarding';

/** Pure state and rules for the onboarding flow. No React, no network. */

export const STEPS = ['Website', 'Your brand', 'Markets', 'Prompts', 'Finish'] as const;
export type StepIndex = 0 | 1 | 2 | 3 | 4;

/** The site is read once with this market; its prompts are reused if the user keeps it. */
export const READ_MARKET_ID = 'US-en';
export const MIN_PROMPTS_PRIMARY = 3;
export const MAX_MARKETS = 5;
/** Without a paid plan the project starts with exactly three prompts (baseline check). */
export const UNPAID_PROMPTS = 3;

export interface ProfileDraft {
  brandName: string;
  brandEvidence: string;
  category: string;
  audience: string;
  offers: string[];
  siteLanguage: string;
  competitors: string[];
  /** Why the AI suggested a competitor, keyed by the name it gave. Absent in older drafts. */
  competitorReasons?: Record<string, string>;
}

export interface PromptItem {
  id: string;
  text: string;
  intent: PromptIntent | 'custom';
  selected: boolean;
}

export interface MarketDraft {
  marketId: string;
  prompts: PromptItem[];
  /** True once the server answered for this market (with prompts or an error). */
  loaded: boolean;
  error?: string;
}

export interface Draft {
  step: StepIndex;
  website: string;
  domain: string;
  profile: ProfileDraft | null;
  synthetic: boolean;
  /** True when the user skipped the AI read and writes everything themselves. */
  manual: boolean;
  /** First entry is the primary market. */
  chosen: string[];
  markets: Record<string, MarketDraft>;
  /** Engines picked on the Prompts step (paid plans only). Absent means the plan default. */
  engines?: GeoEngine[];
}

export const emptyDraft = (): Draft => ({
  step: 0,
  website: '',
  domain: '',
  profile: null,
  synthetic: false,
  manual: false,
  chosen: [],
  markets: {},
});

export const emptyProfile = (): ProfileDraft => ({
  brandName: '',
  brandEvidence: '',
  category: '',
  audience: '',
  offers: [],
  siteLanguage: 'en',
  competitors: [''],
});

export function newId(): string {
  return crypto.randomUUID();
}

/** Returns the bare domain, or throws an Error with a message the user can act on. */
export function parseWebsite(input: string): string {
  const value = input.trim();
  if (!value) throw new Error('Enter your website address.');
  let url: URL;
  try {
    url = new URL(value.includes('://') ? value : `https://${value}`);
  } catch {
    throw new Error('Enter a valid website address, like example.com.');
  }
  const domain = normalizeDomain(value);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port ||
    !domain.includes('.') ||
    !domain.split('.').every((label) => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(label)) ||
    /^\d+$/u.test(domain.split('.').at(-1) ?? '')
  )
    throw new Error('Enter a valid website address, like example.com.');
  return domain;
}

export interface Limits {
  markets: number;
  prompts: number;
  paid: boolean;
}

/** `plan` comes from the workspace payload. No plan means the trial limits. */
export function limitsFor(plan: { id: string; promptLimit: number } | null | undefined): Limits {
  return plan
    ? { markets: marketLimit(plan.id), prompts: plan.promptLimit, paid: true }
    : { markets: marketLimit(null), prompts: UNPAID_PROMPTS, paid: false };
}

export function toProfile(profile: OnboardingPromptsSuggestion['profile']): ProfileDraft {
  return {
    brandName: profile.brandName,
    brandEvidence: profile.brandEvidence,
    category: profile.category,
    audience: profile.audience,
    offers: [...profile.offers],
    siteLanguage: profile.siteLanguage,
    competitors: profile.competitors.map((c) => c.name),
    competitorReasons: Object.fromEntries(
      profile.competitors.map((c) => [c.name.trim(), c.reason]),
    ),
  };
}

/** The AI's reason for this competitor name, or null once the user typed another name. */
export function competitorReason(profile: ProfileDraft, name: string): string | null {
  const reasons = profile.competitorReasons;
  const key = name.trim();
  return reasons && key && Object.hasOwn(reasons, key) ? (reasons[key] ?? null) : null;
}

/** How many prompts to pre-select per market so the total fits the plan (min 3 each). */
export function preselectCount(cap: number, marketCount: number): number {
  return Math.max(MIN_PROMPTS_PRIMARY, Math.floor(cap / Math.max(1, marketCount)));
}

export function toMarketDraft(set: MarketPromptSet): MarketDraft {
  return {
    marketId: set.marketId,
    loaded: true,
    ...(set.error ? { error: set.error } : {}),
    prompts: set.prompts.map((p) => ({
      id: newId(),
      text: p.text,
      intent: p.intent,
      selected: false,
    })),
  };
}

/** Select the first `count` prompts of each chosen market, keeping choices the user already made. */
export function applyPreselection(draft: Draft, cap: number): Draft {
  const count = preselectCount(cap, draft.chosen.length);
  const markets = { ...draft.markets };
  for (const id of draft.chosen) {
    const market = markets[id];
    if (!market || market.prompts.some((p) => p.selected)) continue;
    markets[id] = {
      ...market,
      prompts: market.prompts.map((p, i) => ({ ...p, selected: i < count })),
    };
  }
  return { ...draft, markets };
}

export function selectedCount(draft: Draft): number {
  return draft.chosen.reduce(
    (sum, id) => sum + (draft.markets[id]?.prompts.filter((p) => p.selected).length ?? 0),
    0,
  );
}

/** Chosen markets the server has not answered for yet. Failed ones are retried by hand. */
export function marketsToFetch(draft: Draft): string[] {
  return draft.chosen.filter((id) => !draft.markets[id]?.loaded);
}

/** Message when the market choice cannot continue, else null. */
export function marketProblem(chosen: string[], limits: Limits): string | null {
  if (chosen.length === 0) return 'Pick at least one market.';
  if (chosen.length > limits.markets) {
    const extra = String(chosen.length - limits.markets);
    return `Your plan includes ${String(limits.markets)} market${limits.markets === 1 ? '' : 's'}. You picked ${String(chosen.length)}. Remove ${extra} or upgrade.`;
  }
  return null;
}

/** Message when the prompt selection cannot be saved, else null. */
export function promptProblem(draft: Draft, limits: Limits): string | null {
  const primary = draft.markets[draft.chosen[0] ?? ''];
  const all = draft.chosen.flatMap(
    (id) => draft.markets[id]?.prompts.filter((p) => p.selected) ?? [],
  );
  if (all.length > limits.prompts)
    return `Your plan scans up to ${String(limits.prompts)} prompts. Unselect ${String(all.length - limits.prompts)}.`;
  if ((primary?.prompts.filter((p) => p.selected).length ?? 0) < MIN_PROMPTS_PRIMARY)
    return `Select at least ${String(MIN_PROMPTS_PRIMARY)} prompts for your first market.`;
  if (!limits.paid && all.length !== UNPAID_PROMPTS)
    return `Select exactly ${String(UNPAID_PROMPTS)} prompts for your first check.`;
  if (all.some((p) => p.text.trim().length < 10 || p.text.trim().length > 500))
    return 'Every selected prompt needs 10 to 500 characters.';
  const keys = all.map((p) => normalizeText(p.text));
  if (new Set(keys).size !== keys.length)
    return 'Two selected prompts are the same. Edit or unselect one.';
  return null;
}

export function profileProblem(profile: ProfileDraft): string | null {
  const names = [profile.brandName, ...profile.competitors].map(normalizeText);
  if (!profile.brandName.trim()) return 'Enter your brand name.';
  if (profile.competitors.length === 0) return 'Add at least one competitor.';
  if (names.some((n) => !n)) return 'Competitor names cannot be empty.';
  if (new Set(names).size !== names.length)
    return 'Use a different name for each brand and competitor.';
  return null;
}

/** Body for POST /api/v2/project. Every selected prompt goes with its market and source. */
export function projectBody(draft: Draft, idempotencyKey: string) {
  const profile = draft.profile ?? emptyProfile();
  const prompts: ProjectPromptInput[] = draft.chosen.flatMap((id) => {
    const m = getMarket(id);
    return (draft.markets[id]?.prompts ?? [])
      .filter((p) => p.selected)
      .map((p) => ({
        text: p.text.trim(),
        country: m?.country ?? id.slice(0, 2),
        language: m?.language ?? id.slice(-2),
        source: p.intent === 'custom' ? ('user' as const) : ('ai' as const),
      }));
  });
  return {
    brandName: profile.brandName.trim(),
    canonicalDomain: draft.domain,
    competitors: profile.competitors.map((name) => ({ name: name.trim(), canonicalDomain: null })),
    prompts,
    markets: draft.chosen.map((id, i) => {
      const m = getMarket(id);
      return {
        country: m?.country ?? id.slice(0, 2),
        language: m?.language ?? id.slice(-2),
        ...(i === 0 ? { primary: true } : {}),
      };
    }),
    idempotencyKey,
  };
}

/** Engines chosen in onboarding: the user's pick inside the plan, else the plan default. */
export function chosenEngines(draft: Draft, planEngines: readonly GeoEngine[]): GeoEngine[] {
  return draft.engines
    ? draft.engines.filter((engine) => planEngines.includes(engine))
    : defaultGeoEngines(planEngines);
}

/** Engines to save once the project exists, or null when nothing changed (no settings write). */
export function enginesToSave(draft: Draft, planEngines: readonly GeoEngine[]): GeoEngine[] | null {
  const chosen = chosenEngines(draft, planEngines);
  const fallback = defaultGeoEngines(planEngines);
  const same = chosen.length === fallback.length && chosen.every((e) => fallback.includes(e));
  return same || chosen.length === 0 ? null : chosen;
}

/** Checks in one round when it is larger than the plan's daily checks, else null. */
export function roundOverDaily(prompts: number, engines: number, dailyChecks: number) {
  const checks = prompts * engines;
  return geoRoundFit(checks, checks, dailyChecks, 0) === 'over_daily_limit' ? checks : null;
}

/** Supported market that best matches the language of the site, for the "matches your site" tag. */
export function suggestedMarket(siteLanguage: string): string {
  // The site was read in READ_MARKET_ID; keep it when the language matches (else English sites
  // would default to the first English market by id, Australia).
  if (getMarket(READ_MARKET_ID)?.language === siteLanguage) return READ_MARKET_ID;
  const hit = listSupportedMarkets().find((m) => m.language === siteLanguage);
  return hit ? hit.id : READ_MARKET_ID;
}

// ---- remembering progress (this tab only) ----------------------------------

const KEY = 'citescout:onboarding:v1';

export function loadDraft(): Draft {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return emptyDraft();
    const value = JSON.parse(raw) as Draft;
    if (
      typeof value.step === 'number' &&
      value.step >= 0 &&
      value.step <= 4 &&
      typeof value.website === 'string'
    )
      return value.step > 0 && !value.profile ? emptyDraft() : { ...emptyDraft(), ...value };
  } catch {
    // Storage can be unavailable or hold bad data; start fresh.
  }
  return emptyDraft();
}

export function saveDraft(draft: Draft) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(draft));
  } catch {
    // Keep working in memory.
  }
}

export function clearDraft() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}

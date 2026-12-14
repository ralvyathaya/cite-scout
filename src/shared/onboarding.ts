import { z } from 'zod';
import { normalizeText } from '../domain/normalization';

export const onboardingSuggestionVersion = 'website-setup-1';
export const onboardingModel = 'gpt-6-luna';
export const onboardingDraftSchema = z.strictObject({
  brandName: z.string().trim().min(1).max(80),
  brandEvidence: z.string().trim().min(1).max(280),
  category: z.string().trim().min(1).max(140),
  competitors: z
    .array(
      z.strictObject({
        name: z.string().trim().min(1).max(80),
        reason: z.string().trim().min(1).max(240),
      }),
    )
    .min(1)
    .max(3),
  questions: z
    .array(
      z.strictObject({
        text: z.string().trim().min(10).max(500),
        reason: z.string().trim().min(1).max(240),
      }),
    )
    .length(3),
});
export interface WebsiteProfile {
  url: string;
  domain: string;
  title: string;
  description: string;
  text: string;
}
export interface OnboardingSuggestion {
  draft: z.infer<typeof onboardingDraftSchema>;
  source: WebsiteProfile;
  generatedAt: string;
  model: string;
  version: string;
  synthetic: boolean;
  cached: boolean;
}

// ---------------------------------------------------------------------------
// website-setup-2: site profile + 10 candidate prompts per market
// ---------------------------------------------------------------------------

export const onboardingSuggestionVersion2 = 'website-setup-2';
/** Candidates generated per market. How many are scanned is a plan limit, not decided here. */
export const MARKET_PROMPT_COUNT = 10;
/** Max markets in one request. */
export const MAX_ONBOARDING_MARKETS = 5;
export const promptIntents = ['discovery', 'comparison', 'alternatives', 'problem', 'pricing'] as const;
export type PromptIntent = (typeof promptIntents)[number];

/** Step 1 output ("understand"). Competitors are unverified candidates. */
export const siteProfileSchema = z.strictObject({
  brandName: z.string().trim().min(1).max(80),
  brandEvidence: z.string().trim().min(1).max(280),
  category: z.string().trim().min(1).max(140),
  audience: z.string().trim().min(1).max(200),
  offers: z.array(z.string().trim().min(1).max(120)).min(1).max(5),
  siteLanguage: z.string().regex(/^[a-z]{2}$/u),
  tone: z.string().trim().min(1).max(60),
  competitors: z
    .array(
      z.strictObject({
        name: z.string().trim().min(1).max(80),
        reason: z.string().trim().min(1).max(240),
      }),
    )
    .max(3),
});
export type SiteProfile = z.infer<typeof siteProfileSchema>;

export const marketPromptSchema = z.strictObject({
  text: z.string().trim().min(10).max(500),
  intent: z.enum(promptIntents),
});
export type MarketPrompt = z.infer<typeof marketPromptSchema>;

/** Step 2 output for one market. `language` is the language the model says it wrote in. */
export function marketPromptsSchema(count: number) {
  return z.strictObject({
    language: z.string().regex(/^[a-z]{2}$/u),
    prompts: z.array(marketPromptSchema).length(count),
  });
}

export interface MarketPromptSet {
  /** "DE-de" */
  marketId: string;
  country: string;
  language: string;
  prompts: MarketPrompt[];
  /** Candidates dropped by validation (duplicate, wrong language, brand named, link). */
  rejected: number;
  /** Set when this market failed; prompts is then empty. */
  error?: string;
}
export interface OnboardingPromptsSuggestion {
  version: typeof onboardingSuggestionVersion2;
  profile: SiteProfile;
  source: WebsiteProfile;
  markets: MarketPromptSet[];
  generatedAt: string;
  model: string;
  synthetic: boolean;
  cached: boolean;
}
export interface RegeneratedPrompt {
  marketId: string;
  prompt: MarketPrompt;
  model: string;
  cached: boolean;
}

// Scripts for non-Latin languages. A prompt must be mostly in this script.
const HAN = /\p{Script=Han}/u;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const SCRIPT: Record<string, RegExp> = {
  ja: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
  zh: HAN,
  ko: /\p{Script=Hangul}/u,
  ar: /\p{Script=Arabic}/u,
  fa: /\p{Script=Arabic}/u,
  ur: /\p{Script=Arabic}/u,
  ps: /\p{Script=Arabic}/u,
  he: /\p{Script=Hebrew}/u,
  hi: /\p{Script=Devanagari}/u,
  ne: /\p{Script=Devanagari}/u,
  th: /\p{Script=Thai}/u,
  el: /\p{Script=Greek}/u,
  ka: /\p{Script=Georgian}/u,
  hy: /\p{Script=Armenian}/u,
  bn: /\p{Script=Bengali}/u,
  ta: /\p{Script=Tamil}/u,
  si: /\p{Script=Sinhala}/u,
  km: /\p{Script=Khmer}/u,
  lo: /\p{Script=Lao}/u,
  my: /\p{Script=Myanmar}/u,
  am: /\p{Script=Ethiopic}/u,
  ru: /\p{Script=Cyrillic}/u,
  uk: /\p{Script=Cyrillic}/u,
  be: /\p{Script=Cyrillic}/u,
  bg: /\p{Script=Cyrillic}/u,
  mk: /\p{Script=Cyrillic}/u,
  kk: /\p{Script=Cyrillic}/u,
  ky: /\p{Script=Cyrillic}/u,
  mn: /\p{Script=Cyrillic}/u,
};
// shortcut: no word-level language detection. Latin-script languages are only checked
// to be Latin text plus the model's own `language` field; upgrade if wrong-language
// Latin output (for example English for a German market) shows up in review.
const LATIN = /\p{Script=Latin}/u;

/** True when the text plausibly uses the script of `language`. Cheap script check only. */
export function matchesLanguageScript(text: string, language: string): boolean {
  const letters = Array.from(text).filter((c) => /\p{L}/u.test(c));
  if (letters.length < 4) return false;
  const lang = language.toLowerCase();
  if (lang === 'sr') return true; // Serbian is written in Latin and Cyrillic.
  const script = SCRIPT[lang];
  const share = (re: RegExp) => letters.filter((c) => re.test(c)).length / letters.length;
  if (lang === 'ja') return share(script ?? KANA) >= 0.6 && KANA.test(text);
  if (lang === 'zh') return share(HAN) >= 0.6 && !KANA.test(text);
  if (script) return share(script) >= 0.6;
  return share(LATIN) >= 0.9 && !looksEnglish(text, lang);
}

// Catches the common failure of an English prompt in a Latin-script market. Languages that
// share these words with English are skipped.
const ENGLISH_WORDS = new Set(
  'the which what should with how our best for and is are to of can do you'.split(' '),
);
const ENGLISH_OK = new Set(['en', 'nl', 'da', 'no', 'sv', 'af', 'is']);
function looksEnglish(text: string, language: string): boolean {
  if (ENGLISH_OK.has(language)) return false;
  const words = new Set(normalizeText(text).split(' '));
  return [...ENGLISH_WORDS].filter((w) => words.has(w)).length >= 3;
}

export interface PromptValidationContext {
  language: string;
  brandName: string;
  domain: string;
}
export type PromptRejection = 'duplicate' | 'language' | 'brand' | 'link';

/** Brand, domain and domain label as normalized terms (3+ characters). */
function brandTerms(context: PromptValidationContext): string[] {
  const label = context.domain.split('.')[0] ?? '';
  return [context.brandName, context.domain, label].map(normalizeText).filter((t) => t.length >= 3);
}

/**
 * Keep prompts that are unique, in the target script, do not name the brand or domain and
 * contain no link. `existing` are normalized texts already taken (for example other prompts).
 */
export function validateMarketPrompts(
  candidates: readonly MarketPrompt[],
  context: PromptValidationContext,
  existing: readonly string[] = [],
): { accepted: MarketPrompt[]; rejected: { text: string; reason: PromptRejection }[] } {
  const seen = new Set(existing.map(normalizeText));
  const terms = brandTerms(context);
  const accepted: MarketPrompt[] = [];
  const rejected: { text: string; reason: PromptRejection }[] = [];
  for (const prompt of candidates) {
    const key = normalizeText(prompt.text);
    const reason: PromptRejection | null = /https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|io|ai|co)\b/iu.test(
      prompt.text,
    )
      ? 'link'
      : terms.some((t) => key.includes(t))
        ? 'brand'
        : !matchesLanguageScript(prompt.text, context.language)
          ? 'language'
          : seen.has(key)
            ? 'duplicate'
            : null;
    if (reason) rejected.push({ text: prompt.text, reason });
    else {
      seen.add(key);
      accepted.push(prompt);
    }
  }
  return { accepted, rejected };
}

/** A prompt sent with POST /api/v2/project, tagged with the market it belongs to. */
export const projectPromptSchema = z
  .object({
    text: z.string().trim().min(10).max(500),
    country: z.string().regex(/^[A-Za-z]{2}$/),
    language: z.string().regex(/^[A-Za-z]{2}$/),
    source: z.enum(['ai', 'user']),
  })
  .strict();
export type ProjectPromptInput = z.infer<typeof projectPromptSchema>;

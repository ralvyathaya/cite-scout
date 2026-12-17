import { z } from 'zod';
import { getConfig, internalTestUserId } from '../config';
import { ownedProject } from './read-model';
import {
  generateMarketPrompts,
  generateOnboardingDraft,
  generateSiteProfile,
  onboardingWebsite,
  readWebsitePages,
  readWebsiteProfile,
  regenerateMarketPrompt,
} from '../../integrations/onboarding';
import { getMarket, isMarketSupported, marketId } from '../../shared/markets';
import {
  MAX_ONBOARDING_MARKETS,
  onboardingModel,
  onboardingSuggestionVersion,
  onboardingSuggestionVersion2,
  promptIntents,
  type MarketPromptSet,
  type OnboardingPromptsSuggestion,
  type OnboardingSuggestion,
  type RegeneratedPrompt,
} from '../../shared/onboarding';

const marketInput = z.strictObject({
  country: z.string().trim().length(2),
  language: z.string().trim().length(2),
});
/** Without `markets` the request runs the old 3-question flow (website-setup-1). */
export const onboardingRequest = z.strictObject({
  website: z.string().trim().min(1).max(253),
  requestId: z.uuid(),
  review: z.boolean().optional(),
  markets: z.array(marketInput).min(1).max(MAX_ONBOARDING_MARKETS).optional(),
});
export const regenerateRequest = z.strictObject({
  website: z.string().trim().min(1).max(253),
  requestId: z.uuid(),
  market: marketInput,
  intent: z.enum(promptIntents).optional(),
  /** Prompts already in the list; the new one must differ from them. */
  avoid: z.array(z.string().trim().min(1).max(500)).max(30).default([]),
});
const DAY = 86_400_000;
/** Reserved cost per provider call, in micro-USD (real calls are far cheaper; this is headroom). */
const CALL_RESERVE = 10_000;
interface StoredSuggestion {
  id: string;
  source_key: string;
  state: string;
  draft_json: string | null;
}
export interface OnboardingProvider {
  readWebsiteProfile: typeof readWebsiteProfile;
  generateOnboardingDraft: typeof generateOnboardingDraft;
  synthetic: boolean;
}
const productionProvider: OnboardingProvider = {
  readWebsiteProfile,
  generateOnboardingDraft,
  synthetic: false,
};
export interface PromptsProvider {
  readWebsitePages: typeof readWebsitePages;
  generateSiteProfile: typeof generateSiteProfile;
  generateMarketPrompts: typeof generateMarketPrompts;
  regenerateMarketPrompt: typeof regenerateMarketPrompt;
  synthetic: boolean;
}
const productionPromptsProvider: PromptsProvider = {
  readWebsitePages,
  generateSiteProfile,
  generateMarketPrompts,
  regenerateMarketPrompt,
  synthetic: false,
};

/** HTTP status and message for every onboarding error code. Unknown codes return null. */
export function onboardingErrorResponse(code: string): { status: 403 | 404 | 422 | 429 | 503; message: string } | null {
  const table: Record<string, [403 | 404 | 422 | 429 | 503, string]> = {
    ONBOARDING_REVIEW_UNAVAILABLE: [403, 'Onboarding review is available only to the staging owner.'],
    SUGGESTIONS_UNAVAILABLE: [
      503,
      'New automatic setup suggestions are disabled or not configured here. You can continue manually.',
    ],
    SUGGESTION_LIMIT_REACHED: [
      429,
      'Setup suggestion budget or quota reached. Use your saved draft or continue manually.',
    ],
    SUGGESTIONS_IN_PROGRESS: [503, 'Suggestions are still being prepared. Wait briefly, or continue manually.'],
    SUGGESTION_PREVIOUSLY_FAILED: [
      503,
      'This suggestion attempt did not finish. Continue manually; no automatic retry was made.',
    ],
    SUGGESTION_REQUEST_CONFLICT: [503, 'The website changed. Start a new setup request or continue manually.'],
    SETUP_ALREADY_COMPLETE: [503, 'A project is already saved. Open your dashboard to edit its settings.'],
    UNSAFE_PAGE_TARGET: [422, 'Enter a public website URL without credentials or a custom port.'],
    NON_PUBLIC_DNS: [422, 'This address does not resolve to a public website. Continue manually.'],
    WEBSITE_UNREADABLE: [503, 'The public homepage could not be read. Continue manually.'],
    WEBSITE_TOO_LITTLE_TEXT: [
      503,
      'The homepage has too little readable text to suggest a setup. Continue manually.',
    ],
    MARKET_UNSUPPORTED: [422, 'One of the selected markets is not available yet.'],
    SUGGESTION_NOT_FOUND: [404, 'Read your website first, then regenerate a prompt.'],
    SUGGESTION_FAILED: [503, 'Suggestions could not be completed. Your draft is safe; continue manually.'],
  };
  const row = table[code];
  return row ? { status: row[0], message: row[1] } : null;
}

const PASS_THROUGH = ['UNSAFE_PAGE_TARGET', 'NON_PUBLIC_DNS', 'WEBSITE_UNREADABLE', 'WEBSITE_TOO_LITTLE_TEXT'];
const errorCode = (error: unknown) =>
  error instanceof Error && /^[A-Z_]+$/u.test(error.message) ? error.message : 'SUGGESTION_FAILED';

/** Stored result for this request id (replay) or for the same source key (cache), else null. */
async function storedResult(
  env: CloudflareBindings,
  userId: string,
  requestId: string,
  sourceKey: string,
  cacheable: boolean,
): Promise<unknown> {
  const replay = await env.DB.prepare(
    'SELECT id,source_key,state,draft_json FROM onboarding_suggestions WHERE id=? AND user_id=?',
  )
    .bind(requestId, userId)
    .first<StoredSuggestion>();
  if (replay) {
    if (replay.source_key !== sourceKey) throw new Error('SUGGESTION_REQUEST_CONFLICT');
    if (replay.state === 'succeeded' && replay.draft_json)
      return { ...(JSON.parse(replay.draft_json) as object), cached: true };
    throw new Error(
      replay.state === 'reserved' ? 'SUGGESTIONS_IN_PROGRESS' : 'SUGGESTION_PREVIOUSLY_FAILED',
    );
  }
  if (!cacheable) return null;
  const cached = await env.DB.prepare(
    `SELECT draft_json FROM onboarding_suggestions
    WHERE user_id=? AND source_key=? AND state='succeeded' AND draft_json IS NOT NULL ORDER BY created_at DESC LIMIT 1`,
  )
    .bind(userId, sourceKey)
    .first<{ draft_json: string }>();
  return cached ? { ...(JSON.parse(cached.draft_json) as object), cached: true } : null;
}

/** Atomically reserve quota and budget. Returns false when any cap is reached. */
async function reserveRun(
  env: CloudflareBindings,
  config: ReturnType<typeof getConfig>,
  p: {
    id: string;
    userId: string;
    sourceKey: string;
    timestamp: number;
    reserved: number;
    kind: 'run' | 'regen';
  },
): Promise<boolean> {
  const dayStart = Math.floor(p.timestamp / DAY) * DAY;
  const regen = p.kind === 'regen';
  const userFilter = regen ? "source_key LIKE 'regen:%'" : "source_key NOT LIKE 'regen:%'";
  const userCap = regen
    ? config.ONBOARDING_REGENERATE_USER_DAILY_CAP
    : config.ONBOARDING_SUGGESTIONS_USER_DAILY_CAP;
  // Whole-service daily cap counts runs only; regenerations are limited per user and by the budget.
  const globalClause = regen
    ? '1=1'
    : "(SELECT count(*) FROM onboarding_suggestions WHERE created_at>=? AND source_key NOT LIKE 'regen:%')<?";
  const totalBudget = Math.floor(config.ONBOARDING_SUGGESTIONS_TOTAL_BUDGET_USD * 1_000_000);
  // Spend = reserved cost of open runs + estimated cost of finished ones (reserved when unknown).
  const result = await env.DB.prepare(
    `INSERT OR IGNORE INTO onboarding_suggestions
    (id,user_id,source_key,state,created_at,model,reserved_cost_microusd)
    SELECT ?,?,?,'reserved',?,?,?
    WHERE (SELECT count(*) FROM onboarding_suggestions WHERE user_id=? AND created_at>=? AND ${userFilter})<?
    AND ${globalClause}
    AND (SELECT coalesce(sum(CASE WHEN state='reserved' THEN reserved_cost_microusd
      ELSE coalesce(estimated_cost_microusd,reserved_cost_microusd) END),0) FROM onboarding_suggestions)<=?-?`,
  )
    .bind(
      p.id,
      p.userId,
      p.sourceKey,
      p.timestamp,
      onboardingModel,
      p.reserved,
      p.userId,
      dayStart,
      userCap,
      ...(regen ? [] : [dayStart, config.ONBOARDING_SUGGESTIONS_DAILY_CAP]),
      totalBudget,
      p.reserved,
    )
    .run();
  return result.meta.changes > 0;
}
async function expireStale(env: CloudflareBindings, userId: string, timestamp: number) {
  await env.DB.prepare(
    `UPDATE onboarding_suggestions SET state='failed',error_code='SUGGESTION_EXPIRED',completed_at=?
    WHERE user_id=? AND state='reserved' AND created_at<?`,
  )
    .bind(timestamp, userId, timestamp - 60_000)
    .run();
}
async function markDispatch(env: CloudflareBindings, userId: string, id: string) {
  const dispatch = await env.DB.prepare(
    "UPDATE onboarding_suggestions SET provider_started_at=? WHERE id=? AND user_id=? AND state='reserved' AND provider_started_at IS NULL",
  )
    .bind(Date.now(), id, userId)
    .run();
  if (!dispatch.meta.changes) throw new Error('SUGGESTION_RESERVATION_LOST');
}
async function saveResult(
  env: CloudflareBindings,
  userId: string,
  id: string,
  usage: {
    model: string;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number | null;
  },
  value: unknown,
) {
  const saved = await env.DB.prepare(
    `UPDATE onboarding_suggestions SET state='succeeded',completed_at=?,model=?,input_tokens=?,output_tokens=?,estimated_cost_microusd=?,draft_json=?
      WHERE id=? AND user_id=? AND state='reserved'`,
  )
    .bind(
      Date.now(),
      usage.model,
      usage.inputTokens,
      usage.outputTokens,
      usage.estimatedCostUsd === null ? null : Math.ceil(usage.estimatedCostUsd * 1_000_000),
      JSON.stringify(value),
      id,
      userId,
    )
    .run();
  if (!saved.meta.changes) throw new Error('SUGGESTION_SAVE_FAILED');
}
async function failRun(
  env: CloudflareBindings,
  userId: string,
  id: string,
  code: string,
  started: boolean,
) {
  await env.DB.prepare(
    `UPDATE onboarding_suggestions SET state='failed',completed_at=?,error_code=?,estimated_cost_microusd=?
      WHERE id=? AND user_id=? AND state='reserved'`,
  )
    .bind(Date.now(), code, started ? null : 0, id, userId)
    .run();
}
function openAiKey(env: CloudflareBindings, config: ReturnType<typeof getConfig>, cap: number) {
  const apiKey = z.string().trim().min(1).safeParse(env.OPENAI_API_KEY);
  const totalBudget = Math.floor(config.ONBOARDING_SUGGESTIONS_TOTAL_BUDGET_USD * 1_000_000);
  if (cap === 0 || totalBudget === 0 || !apiKey.success) throw new Error('SUGGESTIONS_UNAVAILABLE');
  return apiKey.data;
}

export async function suggestWebsiteSetup(
  env: CloudflareBindings,
  userId: string,
  input: z.infer<typeof onboardingRequest>,
  provider: OnboardingProvider = productionProvider,
  now = new Date(),
): Promise<OnboardingSuggestion> {
  const config = getConfig(env);
  if (input.review && (config.DEPLOYMENT_ENV !== 'staging' || internalTestUserId(env) !== userId))
    throw new Error('ONBOARDING_REVIEW_UNAVAILABLE');
  if (!input.review && (await ownedProject(env, userId))) throw new Error('SETUP_ALREADY_COMPLETE');
  const target = onboardingWebsite(input.website);
  const sourceKey = `${onboardingSuggestionVersion}:${input.review ? 'review:' : ''}${target.domain}`;
  const timestamp = now.getTime();
  const stored = await storedResult(env, userId, input.requestId, sourceKey, true);
  if (stored) return stored as OnboardingSuggestion;
  const apiKey = openAiKey(env, config, config.ONBOARDING_SUGGESTIONS_DAILY_CAP);
  await expireStale(env, userId, timestamp);
  if (
    !(await reserveRun(env, config, {
      id: input.requestId,
      userId,
      sourceKey,
      timestamp,
      reserved: CALL_RESERVE,
      kind: 'run',
    }))
  )
    throw new Error('SUGGESTION_LIMIT_REACHED');
  let started = false;
  try {
    const source = await provider.readWebsiteProfile(target.url);
    await markDispatch(env, userId, input.requestId);
    started = true;
    const result = await provider.generateOnboardingDraft(apiKey, source);
    const suggestion: OnboardingSuggestion = {
      draft: result.draft,
      source,
      generatedAt: new Date().toISOString(),
      model: result.model,
      version: onboardingSuggestionVersion,
      synthetic: provider.synthetic,
      cached: false,
    };
    await saveResult(env, userId, input.requestId, result, suggestion);
    return suggestion;
  } catch (error) {
    const code = errorCode(error);
    await failRun(env, userId, input.requestId, code, started);
    throw new Error(PASS_THROUGH.includes(code) ? code : 'SUGGESTION_FAILED', { cause: error });
  }
}

function checkedMarkets(markets: { country: string; language: string }[]) {
  const unique = new Map<string, { id: string; country: string; language: string }>();
  for (const m of markets) {
    const id = marketId(m.country, m.language);
    const known = getMarket(id);
    if (!known || !isMarketSupported(id)) throw new Error('MARKET_UNSUPPORTED');
    unique.set(id, { id, country: known.country, language: known.language });
  }
  return [...unique.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * website-setup-2: read the site (homepage + up to 2 pages), understand it, then write 10
 * candidate prompts per selected market in that market's language. One run counts once
 * against the per-user daily cap. A market that fails returns `error` and no prompts; the
 * run fails only when every market fails.
 */
export async function suggestWebsitePrompts(
  env: CloudflareBindings,
  userId: string,
  input: z.infer<typeof onboardingRequest> & {
    markets: NonNullable<z.infer<typeof onboardingRequest>['markets']>;
  },
  provider: PromptsProvider = productionPromptsProvider,
  now = new Date(),
): Promise<OnboardingPromptsSuggestion> {
  const config = getConfig(env);
  if (input.review && (config.DEPLOYMENT_ENV !== 'staging' || internalTestUserId(env) !== userId))
    throw new Error('ONBOARDING_REVIEW_UNAVAILABLE');
  if (!input.review && (await ownedProject(env, userId))) throw new Error('SETUP_ALREADY_COMPLETE');
  const markets = checkedMarkets(input.markets);
  const target = onboardingWebsite(input.website);
  const sourceKey = `${onboardingSuggestionVersion2}:${input.review ? 'review:' : ''}${target.domain}:${markets.map((m) => m.id).join(',')}`;
  const timestamp = now.getTime();
  const stored = await storedResult(env, userId, input.requestId, sourceKey, true);
  if (stored) return stored as OnboardingPromptsSuggestion;
  const apiKey = openAiKey(env, config, config.ONBOARDING_SUGGESTIONS_DAILY_CAP);
  const reused = await recentSiteProfile(env, userId, target.domain, input.review === true, timestamp);
  await expireStale(env, userId, timestamp);
  if (
    !(await reserveRun(env, config, {
      id: input.requestId,
      userId,
      sourceKey,
      timestamp,
      reserved: CALL_RESERVE * (reused ? markets.length : 1 + markets.length),
      kind: 'run',
    }))
  )
    throw new Error('SUGGESTION_LIMIT_REACHED');
  let started = false;
  try {
    const source = reused ? reused.source : await provider.readWebsitePages(target.url);
    await markDispatch(env, userId, input.requestId);
    started = true;
    // Adding a market: this user's recent site read is reused, so only the market calls are paid.
    const understood = reused
      ? { profile: reused.profile, model: reused.model, inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 }
      : await provider.generateSiteProfile(apiKey, source);
    const settled = await Promise.allSettled(
      markets.map((m) =>
        provider.generateMarketPrompts(apiKey, understood.profile, source, {
          country: m.country,
          language: m.language,
        }),
      ),
    );
    let inputTokens = understood.inputTokens;
    let outputTokens = understood.outputTokens;
    // A failed market may still have been billed; its cost is unknown, so the run keeps its reservation.
    let cost: number | null = understood.estimatedCostUsd;
    const sets: MarketPromptSet[] = settled.map((outcome, i) => {
      const m = markets[i];
      if (!m) throw new Error('SUGGESTION_INVALID_DRAFT');
      const base = { marketId: m.id, country: m.country, language: m.language };
      if (outcome.status === 'rejected') {
        cost = null;
        return { ...base, prompts: [], rejected: 0, error: errorCode(outcome.reason) };
      }
      inputTokens += outcome.value.inputTokens;
      outputTokens += outcome.value.outputTokens;
      cost = cost === null || outcome.value.estimatedCostUsd === null ? null : cost + outcome.value.estimatedCostUsd;
      return { ...base, prompts: outcome.value.prompts, rejected: outcome.value.rejected };
    });
    if (sets.every((s) => s.error)) throw new Error('SUGGESTION_FAILED');
    const suggestion: OnboardingPromptsSuggestion = {
      version: onboardingSuggestionVersion2,
      profile: understood.profile,
      source,
      markets: sets,
      generatedAt: new Date().toISOString(),
      model: understood.model,
      synthetic: provider.synthetic,
      cached: false,
    };
    await saveResult(
      env,
      userId,
      input.requestId,
      { model: understood.model, inputTokens, outputTokens, estimatedCostUsd: cost },
      suggestion,
    );
    return suggestion;
  } catch (error) {
    const code = errorCode(error);
    await failRun(env, userId, input.requestId, code, started);
    throw new Error(PASS_THROUGH.includes(code) ? code : 'SUGGESTION_FAILED', { cause: error });
  }
}

const likeEscape = (value: string) => value.replace(/[\\%_]/gu, (c) => `\\${c}`);
/** A site read older than this is read again, so a site edited later is not missed. */
const PROFILE_REUSE_MS = DAY;

/**
 * This user's latest website-setup-2 site read for the domain, finished within 24 hours, with
 * the same review flag. Scoped by user_id: a profile is never shared across users by domain.
 */
async function recentSiteProfile(
  env: CloudflareBindings,
  userId: string,
  domain: string,
  review: boolean,
  timestamp: number,
) {
  const row = await env.DB.prepare(
    `SELECT model,draft_json FROM onboarding_suggestions
    WHERE user_id=? AND state='succeeded' AND draft_json IS NOT NULL AND completed_at>?
    AND source_key LIKE ? ESCAPE '\\'
    ORDER BY completed_at DESC LIMIT 1`,
  )
    .bind(
      userId,
      timestamp - PROFILE_REUSE_MS,
      `${onboardingSuggestionVersion2}:${review ? 'review:' : ''}${likeEscape(domain)}:%`,
    )
    .first<{ model: string; draft_json: string }>();
  if (!row) return null;
  const saved = JSON.parse(row.draft_json) as OnboardingPromptsSuggestion;
  return { profile: saved.profile, source: saved.source, model: row.model };
}

/**
 * Replace one prompt in one market. Needs a saved website-setup-2 result for this website
 * (the profile comes from it, not from the client). Counts against the regenerate cap.
 */
export async function regeneratePrompt(
  env: CloudflareBindings,
  userId: string,
  input: z.infer<typeof regenerateRequest>,
  provider: PromptsProvider = productionPromptsProvider,
  now = new Date(),
): Promise<RegeneratedPrompt> {
  const config = getConfig(env);
  const [market] = checkedMarkets([input.market]);
  if (!market) throw new Error('MARKET_UNSUPPORTED');
  const target = onboardingWebsite(input.website);
  const sourceKey = `regen:${onboardingSuggestionVersion2}:${target.domain}:${market.id}`;
  const timestamp = now.getTime();
  const stored = await storedResult(env, userId, input.requestId, sourceKey, false);
  if (stored) return stored as RegeneratedPrompt;
  const apiKey = openAiKey(env, config, config.ONBOARDING_REGENERATE_USER_DAILY_CAP);
  const base = await env.DB.prepare(
    `SELECT draft_json FROM onboarding_suggestions
    WHERE user_id=? AND state='succeeded' AND draft_json IS NOT NULL
    AND (source_key LIKE ? ESCAPE '\\' OR source_key LIKE ? ESCAPE '\\')
    ORDER BY created_at DESC LIMIT 1`,
  )
    .bind(
      userId,
      `${onboardingSuggestionVersion2}:${likeEscape(target.domain)}:%`,
      `${onboardingSuggestionVersion2}:review:${likeEscape(target.domain)}:%`,
    )
    .first<{ draft_json: string }>();
  if (!base) throw new Error('SUGGESTION_NOT_FOUND');
  const saved = JSON.parse(base.draft_json) as OnboardingPromptsSuggestion;
  await expireStale(env, userId, timestamp);
  if (
    !(await reserveRun(env, config, {
      id: input.requestId,
      userId,
      sourceKey,
      timestamp,
      reserved: CALL_RESERVE,
      kind: 'regen',
    }))
  )
    throw new Error('SUGGESTION_LIMIT_REACHED');
  let started = false;
  try {
    await markDispatch(env, userId, input.requestId);
    started = true;
    const result = await provider.regenerateMarketPrompt(
      apiKey,
      saved.profile,
      saved.source,
      { country: market.country, language: market.language },
      { intent: input.intent, avoid: input.avoid },
    );
    const value: RegeneratedPrompt = {
      marketId: market.id,
      prompt: result.prompt,
      model: result.model,
      cached: false,
    };
    await saveResult(env, userId, input.requestId, result, value);
    return value;
  } catch (error) {
    await failRun(env, userId, input.requestId, errorCode(error), started);
    throw new Error('SUGGESTION_FAILED', { cause: error });
  }
}

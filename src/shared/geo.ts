import { z } from 'zod';

export const geoEngineSchema = z.enum([
  'perplexity',
  'openai_web_search',
  'google_aio',
  'chatgpt_search',
  'bing_copilot',
  'claude_web_search',
]);
export type GeoEngine = z.infer<typeof geoEngineSchema>;
export type GeoCollector =
  'perplexity_api' | 'openai_responses' | 'serpapi' | 'dataforseo_standard' | 'anthropic_messages';
export const geoSurfaces = {
  claude_web_search: {
    label: 'Claude',
    surface: 'claude_web_search',
    collector: 'anthropic_messages',
    reportsModel: true,
    supportsLocale: false,
    supportsDevice: false,
  },
  perplexity: {
    label: 'Perplexity',
    surface: 'perplexity_agent',
    collector: 'perplexity_api',
    reportsModel: true,
    supportsLocale: false,
    supportsDevice: false,
  },
  openai_web_search: {
    label: 'OpenAI Web Search API',
    surface: 'openai_web_search',
    collector: 'openai_responses',
    reportsModel: true,
    supportsLocale: false,
    supportsDevice: false,
  },
  google_aio: {
    label: 'Google AI Overview',
    surface: 'google_ai_overview',
    collector: 'dataforseo_standard',
    reportsModel: false,
    supportsLocale: true,
    supportsDevice: true,
  },
  chatgpt_search: {
    label: 'ChatGPT Search',
    surface: 'chatgpt_search',
    collector: 'dataforseo_standard',
    reportsModel: true,
    supportsLocale: true,
    supportsDevice: false,
  },
  bing_copilot: {
    label: 'Bing Copilot Answers',
    surface: 'bing_copilot_answers',
    collector: 'dataforseo_standard',
    reportsModel: false,
    supportsLocale: true,
    supportsDevice: true,
  },
} as const;

export function geoCollectorPolicy(
  engine: GeoEngine,
  collector: GeoCollector,
): Pick<GeoRequestContext, 'collectorVersion' | 'maxOutputTokens'> {
  return {
    collectorVersion:
      engine === 'google_aio' && collector === 'serpapi'
        ? 'geo-collector-4'
        : engine === 'openai_web_search' || (engine === 'bing_copilot' && collector === 'serpapi')
          ? 'geo-collector-3'
          : 'geo-collector-1',
    maxOutputTokens:
      engine === 'claude_web_search' ? 4096 : engine === 'openai_web_search' ? 1600 : 700,
  };
}

const unique = (items: unknown[]) => new Set(items).size === items.length;
export const geoRunRequestSchema = z
  .object({
    requestId: z.uuid(),
    promptIds: z.array(z.string().min(1).max(100)).min(1).max(30).refine(unique).optional(),
    engines: z.array(geoEngineSchema).min(1).max(4).refine(unique).optional(),
  })
  .strict();
export type GeoRunRequest = z.infer<typeof geoRunRequestSchema>;

export const geoSettingsSchema = z.object({
  engines: z.array(geoEngineSchema).min(1).max(4).refine(unique),
  dailyEnabled: z.boolean(),
  languageCode: z.string().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/),
  locationCode: z.number().int().positive(),
  device: z.enum(['desktop', 'mobile']),
});
export type GeoSettingsInput = z.infer<typeof geoSettingsSchema>;
export interface GeoSettings extends GeoSettingsInput {
  projectId: string;
  revision: number;
  configured: boolean;
}

export const geoPromptSetSchema = z.object({
  id: z.string().min(1).max(100).optional(),
  name: z.string().trim().min(1).max(100),
  promptIds: z.array(z.string().min(1).max(100)).min(1).max(30).refine(unique),
});
export type GeoPromptSetInput = z.infer<typeof geoPromptSetSchema>;
export interface GeoPromptSet {
  id: string;
  name: string;
  promptIds: string[];
  updatedAt: string;
}

export interface GeoRequestContext {
  schemaVersion: 'geo-context-1';
  projectId: string;
  contextVersion: number;
  settingsRevision: number;
  promptId: string;
  promptVersionId: string;
  promptText: string;
  engine: GeoEngine;
  surface: (typeof geoSurfaces)[GeoEngine]['surface'];
  collector: GeoCollector;
  collectorVersion: 'geo-collector-1' | 'geo-collector-2' | 'geo-collector-3' | 'geo-collector-4';
  requestedModel?: string;
  languageCode: string;
  locationCode: number;
  device: 'desktop' | 'mobile';
  forceWebSearch: boolean;
  brand: { id: string; name: string; domain: string | null };
  competitors: { id: string; name: string; domain: string | null }[];
  instructionVersion: 'neutral-research-1';
  maxOutputTokens: number;
}

export interface GeoSource {
  id: string;
  url: string;
  canonicalUrl: string;
  title: string | null;
  referenceLevel: 'retrieved' | 'answer' | 'element' | 'inline_verified';
  spans?: { start: number; end: number }[];
}

export interface GeoCapture {
  schemaVersion: 'geo-capture-1';
  answerText: string;
  raw: unknown;
  model: string | null;
  modelReported: boolean;
  inlineReferencesAvailable?: boolean;
  sources: GeoSource[];
  quality: 'complete' | 'partial' | 'no_feature';
  providerRequestId: string | null;
  providerStatus: string | null;
  reportedCost: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  textParts: { itemIndex: number; contentIndex: number; text: string }[];
}

export type GeoItemStatus =
  | 'pending'
  | 'submitting'
  | 'submitted'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'submission_uncertain';
export interface GeoRunItem {
  id: string;
  runId: string;
  promptId: string;
  engine: GeoEngine;
  status: GeoItemStatus;
  context: GeoRequestContext;
  reservationId: string;
  providerTaskId: string | null;
  attemptsUsed: number;
  dueAt: string;
  terminalReason: string | null;
}
export interface GeoRun {
  id: string;
  trigger: 'manual' | 'scheduled';
  status: string;
  createdAt: string;
  completedAt: string | null;
  items: GeoRunItem[];
}
export interface GeoRunHistory {
  runs: (Omit<GeoRun, 'items'> & { successfulCount: number; totalCount: number })[];
  dailyOutcomes: {
    date: string;
    status: 'admitted' | 'skipped';
    reason: string | null;
    runId: string | null;
    firstAttemptAt: string;
    lastAttemptAt: string;
  }[];
}
export interface GeoObservation {
  id: string;
  projectId: string;
  runId: string;
  itemId: string;
  promptVersionId: string;
  engine: GeoEngine;
  capturedAt: string;
  context: GeoRequestContext;
  capture: GeoCapture;
}
export interface GeoObservationPage {
  observations: GeoObservation[];
  nextCursor: string | null;
}
export interface GeoAllowance {
  enabled: boolean;
  reason: string | null;
  today: number;
  month: number;
  globalToday: number;
  limits: { projectDaily: number; projectMonthly: number; globalDaily: number };
  cooldownSeconds: 300;
  /** Daily schedule need, computed on the server. Absent from older responses and test fixtures. */
  schedule?: GeoSchedule;
}

/** One check = one prompt on one engine. */
export interface GeoSchedule {
  activePrompts: number;
  /** Engines in the plan, available now and selected in settings: the ones a round really uses. */
  engines: GeoEngine[];
  checksPerRound: number;
  /** Round pairs not yet used today; the scheduled run only reserves these. */
  pendingToday: number;
  remainingToday: number;
  fit: GeoRoundFit;
}
/**
 * fits: the round runs today.
 * over_daily_limit: the round is bigger than the daily allowance, so it never runs as a whole.
 * over_remaining_today: the round fits the plan, but today's checks are already partly used.
 */
export type GeoRoundFit = 'fits' | 'over_daily_limit' | 'over_remaining_today';

/** Admission is all or nothing: a round never runs as a silent subset. */
export function geoRoundFit(
  checksPerRound: number,
  pendingToday: number,
  dailyLimit: number,
  usedToday: number,
): GeoRoundFit {
  if (checksPerRound > dailyLimit) return 'over_daily_limit';
  if (pendingToday > Math.max(0, dailyLimit - usedToday)) return 'over_remaining_today';
  return 'fits';
}

/** Engines a customer opts into. They are never part of the default selection. */
export const optionalGeoEngines: readonly GeoEngine[] = ['claude_web_search'];

/** Default selection: the plan's engines without the opt-in ones, so one round fits the daily checks. */
export function defaultGeoEngines(planEngines: readonly GeoEngine[]): GeoEngine[] {
  return planEngines.filter((engine) => !optionalGeoEngines.includes(engine));
}

export async function geoHash(value: unknown): Promise<string> {
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(value)),
  );
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
export const geoPayloadHash = (input: GeoRunRequest) =>
  geoHash({
    promptIds: input.promptIds ? [...input.promptIds].sort() : null,
    engines: input.engines ? [...input.engines].sort() : null,
  });

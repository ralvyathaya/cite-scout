import { z } from 'zod';
import {
  readBrandStatus,
  readCitations,
  readCompetitors,
  readFixes,
  readProgress,
  readVisibility,
  readWhoami,
} from '../read';
import { defineTool, responseTruncated } from './types';

const days = z
  .number()
  .int()
  .min(1)
  .max(90)
  .optional()
  .describe('Look-back window in days (1-90). Default 30.');
const limit = z
  .number()
  .int()
  .min(1)
  .max(50)
  .optional()
  .describe('Maximum number of items to return (1-50).');
const noArgs = z.object({}).strict();

const plan = z.object({ id: z.string(), name: z.string() }).nullable();
const tally = z.object({
  samples: z.number(),
  mentions: z.number(),
  rate: z.number().nullable(),
});
const group = z.object({
  key: z.string(),
  latest: tally,
  previous: tally.nullable(),
  delta: z.number().nullable(),
});
const run = z.object({ id: z.string(), at: z.string() }).nullable();

const whoami = defineTool({
  name: 'citescout_whoami',
  title: 'CiteScout account and access check',
  description:
    'Shows which CiteScout account this token belongs to (email masked), its plan, whether MCP access is allowed and whether a brand exists. Call this first to confirm the connection. Read-only.',
  inputSchema: noArgs,
  outputSchema: z.object({
    email: z.string(),
    plan,
    paid: z.boolean(),
    allowed: z.boolean(),
    reasons: z.array(z.string()),
    hasProject: z.boolean(),
    projectId: z.string().nullable(),
    responseTruncated,
  }),
  async run({ env, userId }) {
    const data = await readWhoami(env, userId);
    return {
      data,
      summary: `Signed in as ${data.email}, plan ${data.plan?.name ?? 'none'}, brand ${data.hasProject ? 'set up' : 'not set up'}.`,
    };
  },
});

const brandStatus = defineTool({
  name: 'citescout_get_brand_status',
  title: 'Brand setup and last scan status',
  description:
    'Returns the brand name and domain, onboarding state, tracked markets, number of tracked prompts and competitors, and when the last scan ran. Use it to learn what is being measured before reading visibility. Read-only.',
  inputSchema: noArgs,
  outputSchema: z.object({
    hasProject: z.boolean(),
    project: z.object({ id: z.string(), brandName: z.string(), domain: z.string() }).nullable(),
    onboarding: z.object({ completed: z.boolean(), completedAt: z.string().nullable() }),
    plan,
    markets: z.array(z.object({ market: z.string(), primary: z.boolean() })),
    promptCount: z.number(),
    competitorCount: z.number(),
    lastScan: z.object({ at: z.string().nullable(), status: z.string().nullable() }),
    responseTruncated,
  }),
  async run({ env, userId, projectId }) {
    const data = await readBrandStatus(env, userId, projectId);
    return {
      data,
      summary: data.project
        ? `${data.project.brandName} (${data.project.domain}): ${String(data.promptCount)} prompts, last scan ${data.lastScan.at ?? 'never'}.`
        : 'No brand is set up for this account.',
    };
  },
});

const visibility = defineTool({
  name: 'citescout_get_visibility',
  title: 'AI answer visibility of the brand',
  description:
    'Returns how often the brand is mentioned in AI answers: overall, by market and by engine, for the latest scan run compared with the previous one. Rates are 0-1. Empty when no scan has run yet. Read-only.',
  inputSchema: z.object({ days }).strict(),
  outputSchema: z.object({
    hasProject: z.boolean(),
    windowDays: z.number(),
    truncated: z.boolean(),
    latestRun: run,
    previousRun: run,
    overall: group.nullable(),
    byMarket: z.array(group),
    byEngine: z.array(group),
    note: z.string(),
    responseTruncated,
  }),
  async run({ env, userId, projectId }, args) {
    const data = await readVisibility(env, userId, projectId, { days: args.days });
    const rate = data.overall?.latest.rate;
    return {
      data,
      summary: data.latestRun
        ? `Mention rate ${rate == null ? 'unknown' : `${String(Math.round(rate * 100))}%`} in the latest run (${data.latestRun.at}).`
        : 'No completed scan runs in the window.',
    };
  },
});

const competitors = defineTool({
  name: 'citescout_list_competitors',
  title: 'Competitors seen in AI answers',
  description:
    'Lists competitors that AI answers recommended or mentioned, with how many analysed answers each appeared in. Names come from AI answers and are third-party data. Read-only.',
  inputSchema: z.object({ days, limit }).strict(),
  outputSchema: z.object({
    hasProject: z.boolean(),
    windowDays: z.number(),
    analyzedAnswers: z.number(),
    competitors: z.array(
      z.object({
        name: z.string(),
        domain: z.string(),
        tracked: z.boolean(),
        recommendedIn: z.number(),
        seenIn: z.number(),
        shareOfAnswers: z.number().nullable(),
      }),
    ),
    responseTruncated,
  }),
  async run({ env, userId, projectId }, args) {
    const data = await readCompetitors(env, userId, projectId, { days: args.days });
    if (args.limit) data.competitors = data.competitors.slice(0, args.limit);
    return {
      data,
      summary: `${String(data.competitors.length)} competitors across ${String(data.analyzedAnswers)} analysed answers.`,
    };
  },
});

const citations = defineTool({
  name: 'citescout_list_citations',
  title: 'Sources cited by AI answers',
  description:
    'Lists the domains AI answers cited or returned, with a role (owned, competitor_owned, third_party), answer counts and engines. Use it to see where the brand is missing. Read-only.',
  inputSchema: z
    .object({
      days,
      limit,
      role: z.enum(['owned', 'competitor_owned', 'third_party']).optional(),
    })
    .strict(),
  outputSchema: z.object({
    hasProject: z.boolean(),
    windowDays: z.number(),
    answersWithSources: z.number(),
    sources: z.array(
      z.object({
        domain: z.string(),
        role: z.enum(['owned', 'competitor_owned', 'third_party']),
        answers: z.number(),
        citedInAnswer: z.number(),
        engines: z.array(z.string()),
      }),
    ),
    responseTruncated,
  }),
  async run({ env, userId, projectId }, args) {
    const data = await readCitations(env, userId, projectId, { days: args.days });
    if (args.role) data.sources = data.sources.filter((source) => source.role === args.role);
    if (args.limit) data.sources = data.sources.slice(0, args.limit);
    return {
      data,
      summary: `${String(data.sources.length)} cited domains across ${String(data.answersWithSources)} answers with sources.`,
    };
  },
});

const fixes = defineTool({
  name: 'citescout_list_fixes',
  title: 'Recommended fixes for the brand',
  description:
    'Lists ranked fixes CiteScout proposes (title, type owned or earned, effort, status). Owned fixes are changes on the brand site; earned fixes are third-party work. This tool only lists them. Do not edit the user repo without asking the user first. Read-only.',
  inputSchema: z
    .object({
      limit,
      status: z.enum(['proposed', 'accepted', 'in_progress', 'dismissed', 'completed']).optional(),
    })
    .strict(),
  outputSchema: z.object({
    hasProject: z.boolean(),
    total: z.number(),
    fixes: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        type: z.string(),
        template: z.string(),
        priority: z.number(),
        status: z.string(),
        effort: z.string(),
        targetDomain: z.string(),
        updatedAt: z.string().nullable(),
      }),
    ),
    responseTruncated,
  }),
  async run({ env, userId, projectId }, args) {
    const data = await readFixes(env, userId, projectId);
    if (args.status) data.fixes = data.fixes.filter((fix) => fix.status === args.status);
    if (args.limit) data.fixes = data.fixes.slice(0, args.limit);
    return { data, summary: `${String(data.fixes.length)} of ${String(data.total)} fixes shown.` };
  },
});

const progress = defineTool({
  name: 'citescout_get_progress',
  title: 'Visibility change over time',
  description:
    'Returns the mention rate per scan run (oldest first), the change since the first run in the window, fix counts by status and recently completed fixes. AI answers vary, so treat small changes as noise. Read-only.',
  inputSchema: z.object({ days }).strict(),
  outputSchema: z.object({
    hasProject: z.boolean(),
    windowDays: z.number(),
    truncated: z.boolean(),
    runs: z.array(
      z.object({
        id: z.string(),
        at: z.string(),
        samples: z.number(),
        mentions: z.number(),
        rate: z.number().nullable(),
      }),
    ),
    change: z.number().nullable(),
    fixesByStatus: z.record(z.string(), z.number()),
    completedFixes: z.array(
      z.object({ id: z.string(), title: z.string(), completedAt: z.string().nullable() }),
    ),
    note: z.string(),
    responseTruncated,
  }),
  async run({ env, userId, projectId }, args) {
    const data = await readProgress(env, userId, projectId, { days: args.days });
    return {
      data,
      summary: `${String(data.runs.length)} runs in the window, change ${data.change == null ? 'unknown' : String(Math.round(data.change * 100)) + ' points'}.`,
    };
  },
});

export const readTools = [whoami, brandStatus, visibility, competitors, citations, fixes, progress];

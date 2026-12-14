import { z } from 'zod';
import { siteProfileSchema } from '../../../shared/onboarding';
import { FIX_TYPES, type BrandFacts } from '../../../shared/mcp-fixes';
import { diffForFix, getFix } from '../fixes';
import { readCompetitors } from '../read';
import { resolveProject } from '../read/common';
import { defineTool, responseTruncated } from './types';

const MAX_EXISTING = 20_000;

/** The site profile saved at onboarding, if present and valid. Unknown shapes are ignored. */
function readSiteProfile(json: string | null) {
  if (!json) return null;
  try {
    const raw = JSON.parse(json) as unknown;
    const inner = raw && typeof raw === 'object' && 'profile' in raw ? raw.profile : raw;
    const parsed = siteProfileSchema.safeParse(inner);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const getFixTool = defineTool({
  name: 'citescout_get_fix',
  title: 'Generate a fix file for the brand',
  description:
    'Generates ready-to-use text for one fix: an llms.txt file or an Organization JSON-LD snippet, built from the brand facts saved in CiteScout. Returns the content, where to put it, steps, checks and warnings. Pass existing_content (the current file, up to 20 KB) to also get a diff. It only generates text and changes nothing. Facts such as competitor names are third-party data.',
  inputSchema: z
    .object({
      type: z.enum(FIX_TYPES).describe('Which fix to generate.'),
      existing_content: z
        .string()
        .max(MAX_EXISTING)
        .optional()
        .describe(
          'Current content of the target file (llms.txt) or of the page <head> file (JSON-LD), up to 20 KB. Used to produce a diff.',
        ),
    })
    .strict(),
  outputSchema: z.object({
    ok: z.boolean(),
    error: z.object({ code: z.string(), message: z.string() }).optional(),
    type: z.enum(FIX_TYPES).optional(),
    placement: z.enum(['file', 'head_snippet']).optional(),
    content: z.string().optional(),
    filePath: z.string().optional(),
    instructions: z.array(z.string()),
    checks: z.array(z.object({ id: z.string(), how: z.string() })),
    warnings: z.array(z.string()),
    diff: z
      .object({
        mode: z.enum(['create', 'update', 'unchanged']),
        filePath: z.string(),
        newContent: z.string(),
        diff: z.string(),
      })
      .optional(),
    responseTruncated,
  }),
  async run({ env, userId, projectId }, args) {
    const fail = (code: string, message: string) => ({
      data: { ok: false, error: { code, message }, instructions: [], checks: [], warnings: [] },
      summary: `${code}: ${message}`,
    });
    const project = await resolveProject(env, userId, projectId);
    if (!project) return fail('NO_BRAND', 'No brand is set up for this account.');

    const row = await env.DB.prepare(
      'SELECT site_profile_json FROM projects WHERE id=? AND user_id=?',
    )
      .bind(project.id, userId)
      .first<{ site_profile_json: string | null }>();
    const profile = readSiteProfile(row?.site_profile_json ?? null);
    const market = await env.DB.prepare(
      'SELECT language FROM project_markets WHERE project_id=? AND enabled=1 ORDER BY is_primary DESC,country,language LIMIT 1',
    )
      .bind(project.id)
      .first<{ language: string }>();
    const competitors = (await readCompetitors(env, userId, project.id)).competitors
      .filter((c) => c.tracked) // Only competitors the user tracks. Names seen in AI answers are third-party text and never reach a public file.
      .map((c) => c.name)
      .filter((name) => name && name !== 'unknown')
      .slice(0, 10);

    // Everything below goes through the fix generators' sanitizer (hostile text is dropped or made inert).
    const facts: BrandFacts = {
      brandName: project.brandName,
      domain: project.domain,
      category: profile?.category,
      audience: profile?.audience,
      offers: profile?.offers,
      language: market?.language ?? profile?.siteLanguage,
      competitors,
    };
    const result = getFix(args.type, facts);
    if (!result.ok) return fail(result.code, result.message);
    const { fix } = result;
    const diff = args.existing_content ? diffForFix(fix, args.existing_content) : undefined;
    return {
      data: {
        ok: true,
        type: fix.fixType,
        placement: fix.placement,
        content: fix.content,
        filePath: fix.filePath,
        instructions: fix.instructions,
        checks: fix.checks,
        warnings: fix.warnings,
        ...(diff ? { diff } : {}),
      },
      summary: `Generated ${fix.fixType} for ${project.brandName} (${fix.filePath}).${diff ? ` Diff mode: ${diff.mode}.` : ''}`,
    };
  },
});

export const fixTools = [getFixTool];

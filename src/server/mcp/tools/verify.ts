import { z } from 'zod';
import { belongsToDomain } from '../../../domain/geo-classification';
import { PublicPageError, readPublicPage } from '../../../integrations/public-page';
import { FIX_LIMITS, FIX_TYPES, type FixType } from '../../../shared/mcp-fixes';
import { consumeRateLimit } from '../../rate-limit';
import { resolveProject } from '../read/common';
import { cleanText } from '../fixes/sanitize';
import { defineTool, type McpTool, type ToolContext } from './types';

export const VERIFY_PER_HOUR = 10;
const MAX_LD_BLOCKS = 10;

interface Check {
  id: string;
  ok: boolean;
  detail: string;
}

const outputCheck = z.object({ id: z.string(), ok: z.boolean(), detail: z.string() });

/** JSON-LD blocks of a page. Only used to compute booleans; page text is never returned. */
function jsonLdBlocks(html: string): unknown[] {
  const out: unknown[] = [];
  // Bounded scan: opener tags are matched with a length limit, the closer is searched once per opener,
  // and an opener with no closer ends the scan (no closer can follow). At most MAX_LD_BLOCKS blocks.
  const opener = /<script\b[^>]{0,300}?type\s*=\s*["']?application\/ld\+json["']?[^>]{0,300}>/giu;
  const closer = /<\/script\s*>/giu;
  for (const m of html.matchAll(opener)) {
    if (out.length >= MAX_LD_BLOCKS) break;
    const bodyStart = m.index + m[0].length;
    closer.lastIndex = bodyStart;
    const end = closer.exec(html);
    if (!end) break;
    try {
      out.push(JSON.parse(html.slice(bodyStart, end.index)) as unknown);
    } catch {
      out.push(null);
    }
  }
  return out;
}

function organizationNodes(blocks: unknown[]): Record<string, unknown>[] {
  const nodes: Record<string, unknown>[] = [];
  const visit = (value: unknown, depth: number) => {
    if (depth > 4 || !value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const v of value.slice(0, 50)) visit(v, depth + 1);
      return;
    }
    const node = value as Record<string, unknown>;
    const types = ([] as unknown[]).concat(node['@type']);
    if (
      types.some(
        (t) => typeof t === 'string' && /^(Organization|Corporation|LocalBusiness)$/u.test(t),
      )
    )
      nodes.push(node);
    visit(node['@graph'], depth + 1);
  };
  for (const b of blocks) visit(b, 0);
  return nodes;
}

function fixChecks(
  type: FixType,
  page: { status: number; headers: Headers; html: string | null },
  brand: string,
  domain: string,
): Check[] {
  const reachable: Check = {
    id: type === 'llms_txt' ? 'llms_txt_reachable' : 'page_reachable',
    ok: page.status === 200,
    detail: `HTTP ${String(page.status)}`,
  };
  if (type === 'llms_txt') {
    // readPublicPage returns html only for text/html, so a null body means the file is not an HTML page.
    return [
      reachable,
      {
        id: 'llms_txt_plain_text',
        ok: page.html === null,
        detail:
          page.html === null
            ? cleanText(page.headers.get('content-type') ?? 'unknown', 60)
            : 'Served as HTML. This is usually a fallback page, not the file.',
      },
    ];
  }
  const nodes = page.html ? organizationNodes(jsonLdBlocks(page.html)) : [];
  const norm = (s: string) => s.normalize('NFKC').trim().toLowerCase();
  // The generator wrote the name through the same cleaner, so compare cleaned values on both sides.
  const wanted = norm(cleanText(brand, FIX_LIMITS.brandName));
  const nameOk = nodes.some(
    (n) => typeof n.name === 'string' && norm(cleanText(n.name, FIX_LIMITS.brandName)) === wanted,
  );
  const urlOk = nodes.some((n) => typeof n.url === 'string' && belongsToDomain(n.url, domain));
  return [
    reachable,
    {
      id: 'jsonld_organization',
      ok: nodes.length > 0,
      detail: nodes.length ? 'Organization JSON-LD found.' : 'No Organization JSON-LD found.',
    },
    {
      id: 'jsonld_name',
      ok: nameOk,
      detail: nameOk ? 'Name matches the brand.' : 'Name does not match the brand.',
    },
    {
      id: 'jsonld_url',
      ok: urlOk,
      detail: urlOk ? 'URL is on the brand domain.' : 'URL is missing or off the brand domain.',
    },
  ];
}

const fail = (code: string, message: string) => ({
  data: { passed: false, checks: [], error: { code, message } },
  summary: `${code}: ${message}`,
});

export async function verifyFix(
  { env, userId, projectId }: ToolContext,
  args: { type: FixType; url?: string },
  deps: { fetcher?: typeof fetch; resolver?: Parameters<typeof readPublicPage>[3] } = {},
) {
  // Tool errors are returned as data with ok=false semantics: the handler turns thrown errors into a generic INTERNAL.
  if (env.GEO_PAGE_CHECKS_ENABLED !== 'true' || env.EXTERNAL_INTEGRATIONS_ENABLED !== 'true')
    return fail('PAGE_CHECKS_DISABLED', 'Page checks are disabled on this CiteScout deployment.');
  const project = await resolveProject(env, userId, projectId);
  if (!project) return fail('NO_BRAND', 'No brand is set up for this account.');

  const target =
    args.url ?? `https://${project.domain}${args.type === 'llms_txt' ? '/llms.txt' : '/'}`;
  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    return fail('INVALID_URL', 'The url is not valid.');
  }
  if (parsed.protocol !== 'https:' || !belongsToDomain(parsed.href, project.domain))
    return fail('URL_NOT_ON_BRAND_DOMAIN', `The url must be an https page on ${project.domain}.`);

  if (!(await consumeRateLimit(env.DB, `mcp:verify:${userId}`, VERIFY_PER_HOUR, 3600)))
    return fail(
      'RATE_LIMITED',
      `At most ${String(VERIFY_PER_HOUR)} verifications per hour. Try again later.`,
    );

  try {
    const page = await readPublicPage(parsed.href, project.domain, deps.fetcher, deps.resolver);
    const checks = fixChecks(args.type, page, project.brandName, project.domain);
    const passed = checks.every((c) => c.ok);
    return {
      data: { passed, checks },
      summary: passed
        ? `${args.type} is live on ${project.domain}.`
        : `${args.type} did not pass: ${checks
            .filter((c) => !c.ok)
            .map((c) => c.id)
            .join(', ')}.`,
    };
  } catch (error) {
    const code =
      error instanceof PublicPageError && /^[A-Z_]+$/u.test(error.message)
        ? error.message
        : 'PAGE_UNAVAILABLE';
    return {
      data: {
        passed: false,
        checks: [{ id: 'page_fetch', ok: false, detail: code }],
      },
      summary: `Could not check the page: ${code}.`,
    };
  }
}

const verifyFixBase = defineTool({
  name: 'citescout_verify_fix',
  title: 'Check that a fix is live on your site',
  description:
    "Fetches the brand's own public page (llms.txt or the home page) and checks the fix is there. Only the brand's own domain is allowed. Needs page checks enabled on the deployment. Limit: 10 per hour. Returns pass or fail with short check details, never page text. Use after the fix is deployed.",
  inputSchema: z
    .object({
      type: z.enum(FIX_TYPES).describe('Which fix to check.'),
      url: z
        .string()
        .max(300)
        .optional()
        .describe(
          'https URL on the brand domain. Default: /llms.txt for llms_txt, the home page for organization_jsonld.',
        ),
    })
    .strict(),
  outputSchema: z.object({
    passed: z.boolean(),
    checks: z.array(outputCheck),
    error: z.object({ code: z.string(), message: z.string() }).optional(),
  }),
  // 'write' so every call is audited. It reads one public page and changes nothing.
  kind: 'write',
  run: (ctx, args) => verifyFix(ctx, args),
});

// It fetches a page on the open internet (the brand's own site), so openWorldHint is true.
const verifyFixTool: McpTool = {
  ...verifyFixBase,
  annotations: { ...verifyFixBase.annotations, openWorldHint: true },
};

export const verifyTools = [verifyFixTool];

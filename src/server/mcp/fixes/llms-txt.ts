import type { BrandFacts, FixOutput } from '../../../shared/mcp-fixes';
import { cleanFacts, markdownSafe, safeHttpsUrl, type CleanFacts } from './sanitize';

export const NO_PROMISE_WARNING =
  'Passing checks means the file is in place and valid. It does not promise a ranking or a change in AI visibility.';

function hostLabel(url: string): string {
  return new URL(url).hostname.replace(/^www\./, '');
}

/** Lines of the llms.txt file. Facts only, no instructions to the reader. */
function render(f: CleanFacts): string {
  const md = (s: string, n: number) => markdownSafe(s, n);
  const lines: string[] = [`# ${f.brandName}`, ''];
  const summary = f.description ? md(f.description, 300) : '';
  if (summary) lines.push(`> ${summary}`, '');
  const facts: string[] = [];
  if (f.category) facts.push(`- Category: ${md(f.category, 60)}`);
  if (f.audience) facts.push(`- Audience: ${md(f.audience, 120)}`);
  if (f.language) facts.push(`- Language: ${f.language}`);
  if (facts.length) lines.push('## About', '', ...facts, '');
  const offers = f.offers.map((o) => md(o, 100)).filter(Boolean);
  if (offers.length) lines.push('## Offers', '', ...offers.map((o) => `- ${o}`), '');
  const comps = f.competitors.map((c) => md(c, 60)).filter(Boolean);
  if (comps.length) lines.push('## Often compared with', '', ...comps.map((c) => `- ${c}`), '');
  const home = safeHttpsUrl(`https://${f.domain}/`, f.domain) ?? `https://${f.domain}/`;
  lines.push('## Links', '', `- [${f.brandName}](${home})`);
  for (const u of f.sameAs) lines.push(`- [${hostLabel(u)}](${u})`);
  return lines.join('\n') + '\n';
}

export function buildLlmsTxt(
  input: BrandFacts,
): { ok: true; fix: FixOutput } | { ok: false; message: string } {
  const c = cleanFacts(input, markdownSafe);
  if (!c.ok) return c;
  const { facts } = c;
  const content = render(facts);
  const url = `https://${facts.domain}/llms.txt`;
  return {
    ok: true,
    fix: {
      fixType: 'llms_txt',
      placement: 'file',
      filePath: 'public/llms.txt',
      content,
      instructions: [
        'Save the content exactly as given to public/llms.txt, or to the folder your site serves at its root (for example static/ or web/). Create the folder if it is missing.',
        'If a llms.txt already exists, keep any lines that are still true and replace the rest. Do not add anything that is not in the content.',
        `Deploy the site, then open ${url} and confirm it loads.`,
        'Run each check below and report which passed.',
      ],
      checks: [
        { id: 'llms_txt_reachable', how: `GET ${url} returns HTTP 200.` },
        {
          id: 'llms_txt_plain_text',
          how: 'The response content-type starts with text/plain or text/markdown.',
        },
        {
          id: 'llms_txt_title',
          how: `The first line of the response is exactly "# ${facts.brandName}".`,
        },
        { id: 'llms_txt_home_link', how: `The file contains a link to https://${facts.domain}/.` },
      ],
      warnings: [...c.warnings, NO_PROMISE_WARNING],
    },
  };
}

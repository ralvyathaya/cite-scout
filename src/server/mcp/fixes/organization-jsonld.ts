import type { BrandFacts, FixOutput } from '../../../shared/mcp-fixes';
import { NO_PROMISE_WARNING } from './llms-txt';
import { cleanFacts, cleanText, safeHttpsUrl } from './sanitize';

/** JSON that is safe inside a <script> block: no raw < > & or JS line separators. */
export function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value, null, 2)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function buildOrganizationJsonLd(
  input: BrandFacts,
): { ok: true; fix: FixOutput } | { ok: false; message: string } {
  const c = cleanFacts(input, cleanText);
  if (!c.ok) return c;
  const { facts } = c;
  const about = [facts.category, ...facts.offers].filter((v): v is string => !!v);
  // Fixed key order keeps the output stable.
  const data: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: facts.brandName,
    url: safeHttpsUrl(`https://${facts.domain}/`, facts.domain),
  };
  if (facts.description) data.description = facts.description;
  if (about.length) data.knowsAbout = about;
  if (facts.sameAs.length) data.sameAs = facts.sameAs;
  if (facts.language) data.knowsLanguage = facts.language;

  const content = `<script type="application/ld+json">\n${safeJsonForScript(data)}\n</script>\n`;
  const home = `https://${facts.domain}/`;
  return {
    ok: true,
    fix: {
      fixType: 'organization_jsonld',
      placement: 'head_snippet',
      filePath: 'snippet:head',
      content,
      instructions: [
        'Find the shared layout or template that renders the <head> of every page (for example index.html, app/layout.tsx, or a base template).',
        'Paste the content inside <head>, once. If the site already has an Organization JSON-LD block, replace it instead of adding a second one.',
        'Keep the script tag as given. Do not edit the JSON by hand.',
        `Deploy the site, then load ${home} and run each check below.`,
      ],
      checks: [
        {
          id: 'jsonld_present',
          how: `The HTML of ${home} contains one <script type="application/ld+json"> block with "@type":"Organization".`,
        },
        { id: 'jsonld_parses', how: 'The text inside that block parses with JSON.parse.' },
        { id: 'jsonld_name', how: `The "name" field equals "${facts.brandName}".` },
        { id: 'jsonld_url', how: `The "url" field equals "${home}".` },
      ],
      warnings: [...c.warnings, NO_PROMISE_WARNING],
    },
  };
}

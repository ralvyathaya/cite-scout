import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { geoEngineSchema } from '../../src/shared/geo';
import { engineColors } from '../../src/client/lib/engine-colors';
import allowlist from './ui-guard-allowlist.json';

// App UI v2 guard (docs/plans/2026-12-15-app-ui-v2-design-system.md).
// The allowlist holds today's violations per file. It may only shrink: fixing a
// file means lowering (or deleting) its entry in ui-guard-allowlist.json.

const root = join(import.meta.dirname, '..', '..');
const scanned = ['src/client/pages', 'src/client/components'];
// Landing, login and onboarding keep their own look and are out of scope.
const excluded = /(^|\/)(marketing\/|[^/]*onboarding[^/]*$|[^/]*login[^/]*$|AuthShell\.tsx$)/i;
// Files the guard skips on purpose, each with its reason.
const excludedFiles = new Set([
  // Third-party logo colors (engine and brand marks) must keep their own hex values.
  'src/client/components/brand-icons.tsx',
  // Wordmark shared with the landing page header; its weight is part of the landing look.
  'src/client/components/BrandLogo.tsx',
  // Unrouted (WorkspaceRoutes mounts V2Shell and GeoBilling); owner to decide deletion.
  'src/client/pages/AppShell.tsx',
  'src/client/pages/BillingSettings.tsx',
  'src/client/pages/settings/AiTools.tsx',
]);
const shadowAllowed = /\/ui\/(dialog|alert-dialog|popover|select|tooltip)\.tsx$/;

const rules: { name: string; pattern: RegExp; applies?: (file: string) => boolean }[] = [
  {
    name: 'raw palette color',
    pattern:
      /\b(?:text|bg|border|ring|fill|stroke)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d/g,
  },
  { name: 'arbitrary px text size', pattern: /\btext-\[\d+px\]/g },
  { name: 'bold weight', pattern: /\bfont-(?:bold|extrabold|black)\b/g },
  { name: 'large radius', pattern: /\brounded-(?:xl|2xl|3xl)\b/g },
  {
    name: 'large shadow',
    pattern: /\bshadow-(?:md|lg|xl|2xl)\b/g,
    applies: (file) => !shadowAllowed.test(file),
  },
  {
    name: 'hex color in tsx',
    pattern: /(?<![\w&])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})\b/gi,
    applies: (file) => file.endsWith('.tsx'),
  },
  {
    name: 'gradient or blur',
    pattern: /\b(?:bg-(?:gradient|linear|radial|conic)-|backdrop-blur)/g,
  },
];

function appFiles(dir: string): string[] {
  return readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
    .map((name) => `${dir}/${name.split(sep).join('/')}`)
    .filter((file) => /\.tsx?$/.test(file) && !excluded.test(file) && !excludedFiles.has(file));
}

function violations(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const file of scanned.flatMap(appFiles)) {
    const text = readFileSync(join(root, file), 'utf8');
    let count = 0;
    for (const rule of rules) {
      if (rule.applies && !rule.applies(file)) continue;
      count += text.match(rule.pattern)?.length ?? 0;
    }
    if (count > 0) counts[file] = count;
  }
  return counts;
}

describe('app UI guard', () => {
  it('adds no banned styling beyond the checked-in allowlist', () => {
    const allowed: Record<string, number> = allowlist;
    const grown = Object.entries(violations())
      .filter(([file, count]) => count > (allowed[file] ?? 0))
      .map(([file, count]) => `${file}: ${String(count)} (allowed ${String(allowed[file] ?? 0)})`);
    expect(grown, 'Use v2 tokens and the type scale instead').toEqual([]);
  });

  it('keeps the allowlist at the real counts so it only shrinks', () => {
    const found = violations();
    const stale = Object.entries(allowlist as Record<string, number>)
      .filter(([file, count]) => (found[file] ?? 0) < count)
      .map(([file, count]) => `${file}: allowed ${String(count)}, now ${String(found[file] ?? 0)}`);
    expect(stale, 'Lower these entries in tests/unit/ui-guard-allowlist.json').toEqual([]);
  });

  it('scans app files and skips landing, login and onboarding', () => {
    const files = scanned.flatMap(appFiles);
    expect(files).toContain('src/client/components/ui/button.tsx');
    expect(files).toContain('src/client/components/app/kpi.tsx');
    expect(files.some((file) => /marketing\/|onboarding|login/i.test(file))).toBe(false);
    // Drop an exclusion once its file is deleted.
    for (const file of excludedFiles) expect(existsSync(join(root, file)), file).toBe(true);
  });
});

describe('engine colors', () => {
  it('gives every GEO engine one CSS token that the TS map points at', () => {
    const css = readFileSync(join(root, 'src/client/styles.css'), 'utf8');
    for (const engine of geoEngineSchema.options) {
      const token = `--engine-${engine.replaceAll('_', '-')}`;
      expect(css, token).toMatch(new RegExp(`${token}: #[0-9a-f]{6};`));
      expect(css).toContain(`--color-${token.slice(2)}: var(${token});`);
      expect(engineColors[engine]).toBe(`var(${token})`);
    }
  });
});

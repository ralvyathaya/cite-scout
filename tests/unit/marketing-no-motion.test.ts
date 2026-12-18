import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = join(import.meta.dirname, '..', '..', 'src', 'client', 'marketing');

describe('marketing pages', () => {
  // Motion lives only in the lazy app chunk; public pages animate with CSS.
  it('import no motion library', () => {
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((name) =>
      /\.tsx?$/.test(name),
    );
    expect(files).toContain('PricingFaq.tsx');
    const offenders = files.filter((name) =>
      /from ['"](?:motion|framer-motion)(?:\/[^'"]*)?['"]/.test(
        readFileSync(join(dir, name), 'utf8'),
      ),
    );
    expect(offenders).toEqual([]);
  });
});

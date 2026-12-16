import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CountryFlag, MarketName } from '../../src/client/components/CountryFlag';
import { marketTag } from '../../src/client/pages/v2/project-markets';
import { listCountries } from '../../src/shared/markets';

const root = join(import.meta.dirname, '..', '..');
const emojiFlag = /[\u{1F1E6}-\u{1F1FF}]/u;

describe('flag assets', () => {
  it('ship one static file for every country in the picker, coming soon included', () => {
    const missing = listCountries().filter(
      (code) => !existsSync(join(root, 'public', 'flags', `${code.toLowerCase()}.svg`)),
    );
    expect(missing).toEqual([]);
  });

  it('map only two-letter codes to a file', () => {
    for (const country of ['x', '../a', 'USA'])
      expect(renderToStaticMarkup(h(CountryFlag, { country }))).not.toContain('<img');
  });
});

describe('CountryFlag', () => {
  it('draws a decorative 20x15 image without a frame', () => {
    const html = renderToStaticMarkup(h(CountryFlag, { country: 'GB' }));
    expect(html).toMatch(/<img[^>]*src="\/flags\/gb.svg"/);
    expect(html).toContain('width="20"');
    expect(html).toContain('height="15"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toMatch(/\b(?:border|ring|shadow|rounded)/);
  });

  it('shows a globe for a code it cannot map', () => {
    const html = renderToStaticMarkup(h(CountryFlag, { country: '??' }));
    expect(html).not.toContain('<img');
    expect(html).toContain('data-flag-fallback');
  });
});

describe('MarketName', () => {
  const text = (html: string) => html.replace(/<[^>]+>/g, '');

  it('keeps the same flag for CA-en and CA-fr and names the language', () => {
    const en = renderToStaticMarkup(h(MarketName, { id: 'CA-en' }));
    const fr = renderToStaticMarkup(h(MarketName, { id: 'CA-fr' }));
    expect(en).toContain('/flags/ca.svg');
    expect(fr).toContain('/flags/ca.svg');
    expect(text(en)).toBe('Canada·English');
    expect(text(fr)).toBe('Canada·French');
  });

  it('uses different flags for US-en and GB-en, and marks the main market', () => {
    const us = renderToStaticMarkup(h(MarketName, { id: 'US-en', primary: true }));
    expect(us).toContain('/flags/us.svg');
    expect(text(us)).toBe('United States·EnglishMain');
    expect(us).toContain('lucide-languages');
    expect(renderToStaticMarkup(h(MarketName, { id: 'GB-en' }))).toContain('/flags/gb.svg');
    expect(text(renderToStaticMarkup(h(MarketName, { id: 'ID-id' })))).toBe('Indonesia·Indonesian');
  });

  it('prints an unparseable id as is', () => {
    expect(renderToStaticMarkup(h(MarketName, { id: 'nope' }))).toBe('<span>nope</span>');
  });
});

describe('marketTag', () => {
  it('is plain text for native options, with no emoji flag', () => {
    expect(marketTag('CA-fr')).toBe('Canada · French');
    expect(marketTag('US-en')).toBe('United States · English');
    expect(marketTag('CA-fr')).not.toMatch(emojiFlag);
    expect(marketTag('zz')).toBe('zz');
    expect(marketTag(null)).toBe('');
  });
});

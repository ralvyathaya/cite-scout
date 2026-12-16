import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EngineIcon } from '../../src/client/components/EngineIcon';
import { BrandAvatar } from '../../src/client/components/brand-icons';

// Logos sit in a transparent 32px slot: no border, card or white fill, ring or shadow.
const frame = /\b(?:border|bg-(?:white|card|background|muted)|ring|shadow|rounded)\S*/;

function slotClass(html: string): string {
  // React may emit an image preload <link> before the markup, so find the first span.
  return /<span class="([^"]*)"/.exec(html)?.[1] ?? '';
}

describe('EngineIcon tile', () => {
  it('keeps a frameless 32px slot with an 18px logo by default', () => {
    const html = renderToStaticMarkup(h(EngineIcon, { engine: 'perplexity', tile: true }));
    expect(slotClass(html)).toContain('size-8');
    expect(slotClass(html)).not.toMatch(frame);
    expect(html).toContain('src="/engines/perplexity.svg"');
    expect(html).toMatch(/class="[^"]*object-contain[^"]*size-\[18px\]/);
  });

  it('honours the size a caller passes', () => {
    const html = renderToStaticMarkup(
      h(EngineIcon, { engine: 'claude_web_search', tile: true, className: 'size-[22px]' }),
    );
    expect(html).toContain('size-[22px]');
    expect(html).not.toContain('size-[18px]');
  });
});

describe('BrandAvatar', () => {
  it.each([
    ['cite-scout.com', '/brand/logo-blue.svg'],
    ['peec.ai', '/brand/marks/peec.svg'],
    ['otterly.ai', '/brand/marks/otterly.png'],
  ])('shows the local mark for %s without a frame', (domain, src) => {
    const html = renderToStaticMarkup(h(BrandAvatar, { name: 'x', domain }));
    expect(slotClass(html)).toContain('size-8');
    expect(slotClass(html)).not.toMatch(frame);
    expect(html).toContain(`src="${src}"`);
    expect(html).toContain('object-contain');
  });

  it('loads a saved domain icon through the marks endpoint', () => {
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
    const html = renderToStaticMarkup(
      h(BrandAvatar, { name: 'Acme', domain: 'acme.test', entityId: id }),
    );
    expect(html).toContain(`src="/api/v2/project/marks/${id}?domain=acme.test"`);
  });

  it('falls back to a neutral globe when there is no icon', () => {
    const html = renderToStaticMarkup(h(BrandAvatar, { name: 'Acme', domain: 'acme.test' }));
    expect(html).not.toContain('<img');
    expect(html).toContain('lucide-globe');
    expect(slotClass(html)).not.toMatch(frame);
  });
});

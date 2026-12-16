import { describe, expect, it, vi } from 'vitest';
import { discoverBrandMark, sanitizeMarkSvg } from '../../src/integrations/brand-mark';

const resolvePublic = () => Promise.resolve(['1.1.1.1']);
const icon = '<svg viewBox="0 0 24 24"><path d="M1 1l9 9Z" fill="#abc"/></svg>';
const typedResponse = (body: string, type: string, status = 200) =>
  new Response(body, { status, headers: { 'content-type': type } });
const png = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Wl2sAAAAASUVORK5CYII=',
    'base64',
  ),
);

describe('brand image validation', () => {
  it('normalizes the namespace and rebuilds only allowed SVG geometry', () => {
    expect(sanitizeMarkSvg(icon)).toBe(
      '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M1 1l9 9Z" fill="#abc"/></svg>',
    );
  });
  it.each([
    '<svg onload="inactive()"><rect width="4" height="4"/></svg>',
    '<svg><image href="https://example.com/test.png"/></svg>',
    '<svg><style>rect{fill:blue}</style><rect width="4" height="4"/></svg>',
    '<svg><use href="#local"/></svg>',
    '<svg><rect fill="url(#local)"/></svg>',
    '<svg><rect fill="&#98;lue"/></svg>',
    '<!DOCTYPE svg><svg><rect width="4" height="4"/></svg>',
    '<svg><foreignObject/></svg>',
    '<svg><rect width="4" height="4"></g></svg>',
    '<svg><rect width="4" width="5" height="4"/></svg>',
    '<svg><rect xmlns="http://www.w3.org/2000/svg"/></svg>',
  ])('rejects markup outside the geometry profile', (invalid) => {
    expect(sanitizeMarkSvg(invalid)).toBeNull();
  });

  it('follows first-party links and returns an isolated typed image without copying remote headers', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        typedResponse(
          '<head><link rel="icon" href="/raster.png" sizes="256x256"><link rel="icon" href="https://cdn.brand.example/logo.svg"></head>',
          'text/html',
        ),
      )
      .mockResolvedValueOnce(
        new Response(icon, {
          headers: {
            'content-type': 'image/svg+xml',
            'set-cookie': 'remote-value=should-not-be-forwarded',
          },
        }),
      );
    const result = await discoverBrandMark('brand.example', fetcher, resolvePublic);
    expect(result?.status).toBe(200);
    expect(result?.headers.get('content-type')).toBe('image/svg+xml');
    expect(result?.headers.get('content-security-policy')).toContain('sandbox');
    expect(result?.headers.get('x-content-type-options')).toBe('nosniff');
    expect(result?.headers.has('set-cookie')).toBe(false);
    expect(await result?.text()).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(fetcher.mock.calls.map(([target]) => target)).toEqual([
      'https://brand.example/',
      'https://cdn.brand.example/logo.svg',
    ]);
    expect(fetcher.mock.calls.every(([, options]) => options?.credentials === 'omit')).toBe(true);
  });

  it('blocks conflicting DNS records and cross-domain redirects, then falls back to a raster icon', async () => {
    const resolve = vi.fn((host: string) =>
      Promise.resolve(host === 'images.brand.example' ? ['1.1.1.1', '192.168.1.1'] : ['1.1.1.1']),
    );
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        typedResponse(
          '<head><link rel="icon" href="https://outside.example/icon.svg"><link rel="icon" href="https://images.brand.example/icon.svg"><link rel="icon" href="/logo.svg"></head>',
          'text/html',
        ),
      )
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: 'https://outside.example/logo.svg' },
        }),
      )
      .mockResolvedValueOnce(new Response(png, { headers: { 'content-type': 'image/png' } }));
    const result = await discoverBrandMark('brand.example', fetcher, resolve);
    expect(result?.headers.get('content-type')).toBe('image/png');
    expect(fetcher.mock.calls.map(([target]) => target)).toEqual([
      'https://brand.example/',
      'https://brand.example/logo.svg',
      'https://brand.example/favicon.ico',
    ]);
  });

  it('rejects spoofed image headers and oversized bodies', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        typedResponse(
          '<head><link rel="icon" href="/a"><link rel="icon" href="/b"></head>',
          'text/html',
        ),
      )
      .mockResolvedValueOnce(typedResponse('<!doctype html><p>Not an image</p>', 'image/png'))
      .mockResolvedValueOnce(typedResponse(icon.padEnd(130 * 1024), 'image/svg+xml'))
      .mockResolvedValueOnce(typedResponse('', 'text/html', 404));
    expect(await discoverBrandMark('brand.example', fetcher, resolvePublic)).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
});

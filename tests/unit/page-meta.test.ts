import { describe, expect, it } from 'vitest';
import { canonicalUrl, isNoindexPath } from '@/client/use-page-title';

describe('page meta', () => {
  it('builds the canonical URL from the path only', () => {
    expect(canonicalUrl('/')).toBe('https://cite-scout.com/');
    expect(canonicalUrl('/pricing')).toBe('https://cite-scout.com/pricing');
    expect(canonicalUrl('/pricing/')).toBe('https://cite-scout.com/pricing');
    expect(canonicalUrl('/changelog//')).toBe('https://cite-scout.com/changelog');
    expect(canonicalUrl('//')).toBe('https://cite-scout.com/');
  });

  it('marks sign-in and the workspace noindex, not public pages', () => {
    for (const path of ['/login', '/login/', '/app', '/app/', '/app/settings'])
      expect(isNoindexPath(path), path).toBe(true);
    for (const path of ['/', '/pricing', '/status', '/changelog', '/application', '/loginx'])
      expect(isNoindexPath(path), path).toBe(false);
  });
});

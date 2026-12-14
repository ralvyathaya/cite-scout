import { describe, expect, it } from 'vitest';
import { capList, cleanText, hostOf, rate } from '../../src/server/mcp/read/sanitize';

describe('mcp sanitize', () => {
  it('strips control and invisible characters and collapses whitespace', () => {
    expect(cleanText('a\u0000b\u0007c\u202ed\u200be\n\n f')).toBe('a b c d e f');
  });
  it('caps text length at 300 by default', () => {
    const out = cleanText('x'.repeat(5000));
    expect(out).toHaveLength(300);
    expect(out.endsWith('…')).toBe(true);
    expect(cleanText('y'.repeat(50), 10)).toHaveLength(10);
  });
  it('returns an empty string for non-strings', () => {
    expect(cleanText(null)).toBe('');
    expect(cleanText({ a: 1 })).toBe('');
  });
  it('caps lists at 20 by default', () => {
    expect(capList(Array.from({ length: 100 }, (_, i) => i))).toHaveLength(20);
    expect(capList([1, 2, 3], 2)).toEqual([1, 2]);
  });
  it('keeps only the hostname of web URLs', () => {
    expect(hostOf('https://User:pw@Example.com/a/b?q=1#x')).toBe('example.com');
    expect(hostOf('javascript:alert(1)')).toBe('');
    expect(hostOf('not a url')).toBe('');
  });
  it('rate handles zero samples', () => {
    expect(rate(1, 0)).toBeNull();
    expect(rate(1, 3)).toBe(0.333);
  });
});

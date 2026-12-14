// Output hygiene for MCP read tools. Competitor names, cited titles and URLs come from
// third parties (AI answers, scraped pages); they must not flood or inject into an agent.

export const MAX_TEXT = 300;
export const MAX_LIST = 20;

/** Strip control and bidi/zero-width characters, collapse whitespace, cap length. */
export function cleanText(value: unknown, max = MAX_TEXT): string {
  if (typeof value !== 'string') return '';
  const text = value
    .replace(
      // eslint-disable-next-line no-control-regex, no-misleading-character-class
      /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff\ufe00-\ufe0f\p{Cf}\u{e0100}-\u{e01ef}]/gu,
      ' ',
    )
    .replace(/\s+/gu, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function capList<T>(items: readonly T[], max = MAX_LIST): T[] {
  return items.slice(0, max);
}

/** Hostname only (no path, query or credentials). Empty string when not a web URL. */
export function hostOf(value: unknown): string {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return cleanText(url.hostname.toLowerCase(), 253);
  } catch {
    return '';
  }
}

export const rate = (mentions: number, samples: number) =>
  samples ? Math.round((mentions / samples) * 1000) / 1000 : null;

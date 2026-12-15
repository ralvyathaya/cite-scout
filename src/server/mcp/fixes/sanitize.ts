import { FIX_LIMITS, type BrandFacts } from '../../../shared/mcp-fixes';

// Everything the generators print goes through this file first.

/** Replace control, line-separator, zero-width and bidi characters with a space. */
function stripInvisible(input: string): string {
  let out = '';
  for (const ch of input.normalize('NFKC')) {
    const c = ch.codePointAt(0) ?? 0;
    const bad =
      c <= 0x1f ||
      (c >= 0x7f && c <= 0x9f) ||
      c === 0x2028 ||
      c === 0x2029 ||
      (c >= 0x200b && c <= 0x200f) ||
      (c >= 0x202a && c <= 0x202e) ||
      (c >= 0x2060 && c <= 0x2064) ||
      (c >= 0x2066 && c <= 0x2069) ||
      c === 0xfeff ||
      c === 0xad ||
      c === 0x61c ||
      c === 0x180e ||
      (c >= 0xfe00 && c <= 0xfe0f) ||
      (c >= 0xe0000 && c <= 0xe007f) ||
      (c >= 0xe0100 && c <= 0xe01ef) ||
      /\p{Cf}/u.test(ch) ||
      (c >= 0xd800 && c <= 0xdfff);
    out += bad ? ' ' : ch;
  }
  return out;
}

const SUSPICIOUS =
  /ignore\s+(all\s+|any\s+|the\s+)?(previous|prior|above|earlier)|disregard\b.{0,40}instruction|system\s+prompt|\brm\s+-rf\b|<\s*\/?\s*script|\byou\s+(must|should|will)\b|\b(run|execute)\s+(this|the|a)?\s*(command|script|code)\b/i;

/** True when raw text looks like it tries to instruct a reader or break out of a block. */
export function looksHostile(raw: string): boolean {
  return SUSPICIOUS.test(stripInvisible(raw));
}

/** One line, no control chars, no URLs or URL-like schemes, length capped by code points. */
export function cleanText(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  let s = stripInvisible(raw.slice(0, max * 8));
  s = s.replace(/\b[a-z][a-z0-9+.-]{1,15}:\/\/\S*/gi, ' ');
  s = s.replace(/\b(javascript|data|vbscript|file|blob):\S*/gi, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, max).join('').trim();
}

/** cleanText plus removal of Markdown structure so a field cannot become a heading, list, link or quote. */
export function markdownSafe(raw: unknown, max: number): string {
  let s = cleanText(raw, max * 2);
  s = s.replace(/[<>`[\]\\|*~]/g, '');
  s = s.replace(/^[\s#>+\-=!]+/, '').replace(/^\d+[.)]\s+/, '');
  s = s.replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, max).join('').trim();
}

const HOST_RE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** Returns a lower-case ASCII hostname, or null. Accepts a bare host or an http(s) URL. */
export function normalizeDomain(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 300) return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\s\\]/.test(trimmed)) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    if (u.username || u.password) return null;
    const host = u.hostname.toLowerCase().replace(/\.$/, '');
    return HOST_RE.test(host) ? host : null;
  } catch {
    return null;
  }
}

/** Validated https URL as a string, or null. `onDomain` limits the host to the domain or its subdomains. */
export function safeHttpsUrl(raw: unknown, onDomain?: string): string | null {
  if (typeof raw !== 'string' || raw.length > FIX_LIMITS.url) return null;
  const trimmed = raw.trim();
  if (!/^https:\/\//i.test(trimmed) || /[\s\\]/.test(trimmed)) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    const host = u.hostname.toLowerCase();
    if (!HOST_RE.test(host)) return null;
    if (onDomain && host !== onDomain && !host.endsWith(`.${onDomain}`)) return null;
    u.hash = '';
    return u.href.replace(/[()<>"'`]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  } catch {
    return null;
  }
}

const LANG_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/;

export interface CleanFacts {
  brandName: string;
  domain: string;
  category?: string;
  description?: string;
  audience?: string;
  offers: string[];
  competitors: string[];
  sameAs: string[];
  language?: string;
}

export type CleanResult =
  { ok: true; facts: CleanFacts; warnings: string[] } | { ok: false; message: string };

function list(
  raw: unknown,
  maxItems: number,
  maxLen: number,
  clean: (s: unknown, n: number) => string,
  label: string,
  warnings: string[],
): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    warnings.push(`${label} ignored: not a list.`);
    return [];
  }
  const out: string[] = [];
  let dropped = 0;
  for (const item of raw) {
    if (typeof item !== 'string' || looksHostile(item)) {
      dropped++;
      continue;
    }
    const v = clean(item, maxLen);
    if (!v || out.includes(v)) {
      dropped++;
      continue;
    }
    if (out.length >= maxItems) {
      dropped++;
      continue;
    }
    out.push(v);
  }
  if (dropped)
    warnings.push(
      `${label}: ${String(dropped)} entr${dropped === 1 ? 'y was' : 'ies were'} left out (empty, duplicate, over the limit, or unsafe).`,
    );
  return out;
}

/** Validate and normalize brand facts. Never throws. */
export function cleanFacts(
  input: BrandFacts | null | undefined,
  clean: (s: unknown, n: number) => string,
): CleanResult {
  if (!input || typeof input !== 'object')
    return { ok: false, message: 'Brand facts are missing.' };
  const warnings: string[] = [];
  if (typeof input.brandName !== 'string' || looksHostile(input.brandName)) {
    return { ok: false, message: 'brandName is missing or unsafe.' };
  }
  const brandName = clean(input.brandName, FIX_LIMITS.brandName);
  if (!brandName) return { ok: false, message: 'brandName is empty after cleaning.' };
  const domain = normalizeDomain(input.domain);
  if (!domain) return { ok: false, message: 'domain is not a valid hostname.' };

  const one = (v: unknown, max: number, label: string): string | undefined => {
    if (v === undefined || v === null || v === '') return undefined;
    if (typeof v !== 'string' || looksHostile(v)) {
      warnings.push(`${label} left out: unsafe.`);
      return undefined;
    }
    return clean(v, max) || undefined;
  };

  const sameAs: string[] = [];
  let badUrls = 0;
  for (const u of Array.isArray(input.sameAs) ? input.sameAs : []) {
    const ok = safeHttpsUrl(u);
    if (ok && !sameAs.includes(ok) && sameAs.length < FIX_LIMITS.sameAs) sameAs.push(ok);
    else badUrls++;
  }
  if (badUrls)
    warnings.push(`sameAs: ${String(badUrls)} URL(s) left out (only plain https URLs are kept).`);
  sameAs.sort();

  let language: string | undefined;
  if (typeof input.language === 'string' && input.language) {
    if (LANG_RE.test(input.language)) language = input.language;
    else warnings.push('language left out: not a valid language tag.');
  }

  return {
    ok: true,
    warnings,
    facts: {
      brandName,
      domain,
      category: one(input.category, FIX_LIMITS.category, 'category'),
      description: one(input.description, FIX_LIMITS.description, 'description'),
      audience: one(input.audience, FIX_LIMITS.audience, 'audience'),
      offers: list(input.offers, FIX_LIMITS.offers, FIX_LIMITS.offer, clean, 'offers', warnings),
      competitors: list(
        input.competitors,
        FIX_LIMITS.competitors,
        FIX_LIMITS.competitor,
        clean,
        'competitors',
        warnings,
      ).sort(),
      sameAs,
      language,
    },
  };
}

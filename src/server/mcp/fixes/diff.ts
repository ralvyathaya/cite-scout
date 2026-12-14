import { FIX_LIMITS, type FixDiff, type FixOutput } from '../../../shared/mcp-fixes';

const CONTEXT = 3;
const MAX_LINES = 2000;

interface Op {
  t: ' ' | '-' | '+';
  s: string;
}

function splitLines(text: string): string[] {
  if (!text) return [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function diffOps(a: string[], b: string[]): Op[] {
  if (a.length > MAX_LINES || b.length > MAX_LINES) {
    // shortcut: whole-file replace above 2000 lines, upgrade to Myers diff if files get larger.
    return [...a.map((s) => ({ t: '-' as const, s })), ...b.map((s) => ({ t: '+' as const, s }))];
  }
  const n = a.length;
  const m = b.length;
  const w = m + 1;
  const dp = new Int32Array((n + 1) * w);
  const at = (i: number, j: number): number => dp[i * w + j] ?? 0;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * w + j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    const x = a[i] ?? '';
    const y = b[j] ?? '';
    if (x === y) {
      ops.push({ t: ' ', s: x });
      i++;
      j++;
    } else if (at(i + 1, j) >= at(i, j + 1)) {
      ops.push({ t: '-', s: x });
      i++;
    } else {
      ops.push({ t: '+', s: y });
      j++;
    }
  }
  while (i < n) ops.push({ t: '-', s: a[i++] ?? '' });
  while (j < m) ops.push({ t: '+', s: b[j++] ?? '' });
  return ops;
}

/** Unified diff of two texts. Empty string when equal. */
export function unifiedDiff(
  oldPath: string,
  newPath: string,
  oldText: string,
  newText: string,
): string {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  const ops = diffOps(a, b);
  const changed = ops.map((o, k) => (o.t === ' ' ? -1 : k)).filter((k) => k >= 0);
  if (!changed.length) return '';

  // Group changes into hunks with CONTEXT lines around them.
  const ranges: [number, number][] = [];
  for (const k of changed) {
    const lo = Math.max(0, k - CONTEXT);
    const hi = Math.min(ops.length - 1, k + CONTEXT);
    const last = ranges[ranges.length - 1];
    if (last && lo <= last[1] + 1) last[1] = Math.max(last[1], hi);
    else ranges.push([lo, hi]);
  }

  const out = [`--- ${oldText ? `a/${oldPath}` : '/dev/null'}`, `+++ b/${newPath}`];
  for (const [lo, hi] of ranges) {
    let oldStart = 1;
    let newStart = 1;
    for (let k = 0; k < lo; k++) {
      const kind = ops[k]?.t;
      if (kind !== '+') oldStart++;
      if (kind !== '-') newStart++;
    }
    const slice = ops.slice(lo, hi + 1);
    const oldLen = slice.filter((o) => o.t !== '+').length;
    const newLen = slice.filter((o) => o.t !== '-').length;
    out.push(
      `@@ -${String(oldLen ? oldStart : oldStart - 1)},${String(oldLen)} +${String(newLen ? newStart : newStart - 1)},${String(newLen)} @@`,
    );
    for (const o of slice) out.push(`${o.t}${o.s}`);
  }
  return out.join('\n') + '\n';
}

const LD_OPEN = /<script\b[^>]{0,300}?type\s*=\s*["']application\/ld\+json["'][^>]{0,300}>/gi;
const LD_CLOSE = /<\/script>\s*/gi;
const MAX_LD_BLOCKS = 10;

// Bounded scan: at most 10 blocks are looked at, and an opener with no closer ends the search.
function applyJsonLd(existing: string, snippet: string): string {
  let seen = 0;
  for (const open of existing.matchAll(LD_OPEN)) {
    if (++seen > MAX_LD_BLOCKS) break;
    LD_CLOSE.lastIndex = open.index + open[0].length;
    const close = LD_CLOSE.exec(existing);
    if (!close) break;
    const end = close.index + close[0].length;
    if (/"@type"\s*:\s*"Organization"/.test(existing.slice(open.index, end)))
      return existing.slice(0, open.index) + snippet + existing.slice(end);
  }
  const head = /<\/head>/i.exec(existing);
  if (head) return existing.slice(0, head.index) + snippet + existing.slice(head.index);
  return existing.replace(/\s*$/, '\n') + snippet;
}

/**
 * Show how to add or update a fix, given the user's current file (optional).
 * llms.txt: the whole file is replaced. JSON-LD: `existing` is the page or layout that holds the <head>;
 * an existing Organization block is replaced, otherwise the snippet is added before </head>.
 */
export function diffForFix(fix: FixOutput, existing?: string): FixDiff {
  const filePath = fix.filePath;
  if (existing === undefined || existing === '') {
    return {
      mode: 'create',
      filePath,
      newContent: fix.content,
      diff: unifiedDiff(filePath, filePath, '', fix.content),
    };
  }
  const old = existing.slice(0, FIX_LIMITS.existingFile);
  const next = fix.placement === 'file' ? fix.content : applyJsonLd(old, fix.content);
  if (next === old) return { mode: 'unchanged', filePath, newContent: next, diff: '' };
  return {
    mode: 'update',
    filePath,
    newContent: next,
    diff: unifiedDiff(filePath, filePath, old, next),
  };
}

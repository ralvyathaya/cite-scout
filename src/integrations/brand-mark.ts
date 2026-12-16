import {
  htmlAttributes,
  readPublicBody,
  readPublicPage,
  readPublicResponse,
  publicDns,
} from './public-page';

const imageLimit = 128 * 1024;
const supportedTypes = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/svg+xml',
]);
const maxDimension = 1024;
const withinDimensions = (width: number, height: number) =>
  width > 0 && height > 0 && width <= maxDimension && height <= maxDimension;

const number = '[-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][-+]?\\d+)?';
const numeric = new RegExp('^' + number + '%?$', 'u');
const numbers = new RegExp(number, 'gu');
const allowedElements = new Set([
  'svg',
  'g',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
]);
const geometryAttributes = new Set([
  'x',
  'y',
  'x1',
  'x2',
  'y1',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'stroke-width',
  'stroke-miterlimit',
  'stroke-dashoffset',
  'opacity',
  'fill-opacity',
  'stroke-opacity',
]);
const simplePaint = /^(?:#[0-9a-f]{3,8}|[a-z]{1,24}|(?:rgba?|hsla?)\([0-9,.%+\-\s]+\))$/iu;
const geometryList = /^[0-9eE.+,\-\s]+$/u;
const pathData = /^[MmZzLlHhVvCcSsQqTtAa0-9eE.+,\-\s]+$/u;
const transform = /^(?:(?:matrix|translate|scale|rotate|skewX|skewY)\([0-9eE.+,\-\s]+\)[\s,]*)+$/u;
const xmlns = 'http://www.w3.org/2000/svg';

function validAttribute(name: string, value: string, tag: string) {
  if (!value || value.length > 12_000) return false;
  if (geometryAttributes.has(name))
    return numeric.test(value) && Math.abs(Number.parseFloat(value)) <= 1_000_000;
  if (name === 'width' || name === 'height') {
    if (!numeric.test(value)) return false;
    const size = Number.parseFloat(value);
    return size > 0 && size <= (tag === 'svg' ? maxDimension : 1_000_000);
  }
  switch (name) {
    case 'xmlns':
      return tag === 'svg' && value === xmlns;
    case 'viewBox': {
      const coordinates = value.match(numbers)?.map(Number) ?? [];
      return (
        tag === 'svg' &&
        geometryList.test(value) &&
        coordinates.length === 4 &&
        coordinates.every((item) => Math.abs(item) <= 1_000_000) &&
        (coordinates[2] ?? 0) > 0 &&
        (coordinates[3] ?? 0) > 0
      );
    }
    case 'fill':
    case 'stroke':
      return simplePaint.test(value);
    case 'fill-rule':
    case 'clip-rule':
      return value === 'evenodd' || value === 'nonzero';
    case 'stroke-linejoin':
      return /^(?:miter|round|bevel)$/u.test(value);
    case 'stroke-linecap':
      return /^(?:butt|round|square)$/u.test(value);
    case 'stroke-dasharray':
    case 'points':
      return geometryList.test(value);
    case 'd':
      return tag === 'path' && pathData.test(value);
    case 'transform':
      return transform.test(value);
    default:
      return false;
  }
}

/**
 * Rebuild a restricted, inert SVG from geometry tokens. Reject the entire file on
 * unknown elements or attributes, malformed XML, text, namespaces, entities,
 * styles, hrefs or other references. The only namespace is the SVG root.
 */
export function sanitizeMarkSvg(source: string): string | null {
  const input = source
    .trim()
    .replace(/^<\?xml version=(?:"1\.0"|'1\.0')(?:\s+encoding=(?:"UTF-8"|'UTF-8'))?\s*\?>\s*/u, '');
  const tag = /<(\/?)([a-z]+)((?:\s+[a-zA-Z-]+=(?:"[^"<>]*"|'[^'<>]*'))*)\s*(\/?)>/guy;
  const attribute = /\s+([a-zA-Z-]+)=(?:"([^"<>]*)"|'([^'<>]*)')/gu;
  const stack: string[] = [];
  let cursor = 0;
  let output = '';
  let elements = 0;
  while (cursor < input.length) {
    tag.lastIndex = cursor;
    const match = tag.exec(input);
    if (!match || ++elements > 256) return null;
    const [, closing, name = '', attributes = '', selfClosed] = match;
    if (!allowedElements.has(name)) return null;
    if (closing) {
      if (selfClosed || attributes || stack.pop() !== name) return null;
      output += '</' + name + '>';
    } else {
      const root = stack.length === 0;
      if ((root && output !== '') || root !== (name === 'svg') || stack.length > 12) return null;
      const values = new Map<string, string>();
      for (const [, key = '', quoted, apostrophe] of attributes.matchAll(attribute)) {
        const value = (quoted ?? apostrophe ?? '').trim();
        if (values.has(key) || !validAttribute(key, value, name)) return null;
        values.set(key, value);
      }
      if (root) values.set('xmlns', xmlns);
      // Attribute grammars above admit no quotes, markup or character entities.
      const encoded = Array.from(values, ([key, value]) => ' ' + key + '="' + value + '"').join('');
      output += '<' + name + encoded + (selfClosed ? '/>' : '>');
      if (!selfClosed) stack.push(name);
    }
    cursor = tag.lastIndex;
    while (/\s/u.test(input.charAt(cursor))) cursor++;
  }
  return stack.length === 0 && elements > 1 ? output : null;
}

function pngSize(bytes: Uint8Array, view: DataView) {
  if (
    bytes.length < 33 ||
    view.getUint32(0) !== 0x89504e47 ||
    view.getUint32(4) !== 0x0d0a1a0a ||
    view.getUint32(8) !== 13 ||
    view.getUint32(12) !== 0x49484452
  )
    return false;
  return withinDimensions(view.getUint32(16), view.getUint32(20));
}

function jpegSize(bytes: Uint8Array, view: DataView) {
  if (
    bytes.length < 10 ||
    view.getUint16(0) !== 0xffd8 ||
    view.getUint16(bytes.length - 2) !== 0xffd9
  ) {
    return false;
  }
  let marker = 2;
  while (marker + 8 < bytes.length && bytes[marker] === 0xff) {
    const type = bytes[marker + 1];
    if (type === 0xff) {
      marker++;
      continue;
    }
    if (type === 0xda || type === 0xd9) return false;
    const length = view.getUint16(marker + 2);
    if (length < 2 || marker + 2 + length > bytes.length) return false;
    if ([0xc0, 0xc1, 0xc2].some((frame) => frame === type)) {
      return (
        length >= 8 && withinDimensions(view.getUint16(marker + 7), view.getUint16(marker + 5))
      );
    }
    marker += 2 + length;
  }
  return false;
}

function webpSize(bytes: Uint8Array, view: DataView) {
  if (
    bytes.length < 30 ||
    view.getUint32(0) !== 0x52494646 ||
    view.getUint32(8) !== 0x57454250 ||
    view.getUint32(4, true) + 8 !== bytes.length
  )
    return false;
  const format = view.getUint32(12);
  switch (format) {
    case 0x56503858: {
      const read24 = (offset: number) => view.getUint32(offset - 1, true) >>> 8;
      return (
        view.getUint32(16, true) === 10 &&
        !(view.getUint8(20) & 2) &&
        withinDimensions(read24(24) + 1, read24(27) + 1)
      );
    }
    case 0x56503820:
      return (
        view.getUint8(23) === 0x9d &&
        view.getUint16(24) === 0x012a &&
        withinDimensions(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff)
      );
    case 0x5650384c: {
      const packed = view.getUint32(21, true);
      return (
        view.getUint8(20) === 0x2f &&
        withinDimensions((packed & 0x3fff) + 1, ((packed >>> 14) & 0x3fff) + 1)
      );
    }
    default:
      return false;
  }
}

function icoSize(bytes: Uint8Array, view: DataView) {
  if (bytes.length < 26 || view.getUint32(0) !== 0x00000100) return false;
  const entries = view.getUint16(4, true);
  const directoryEnd = 6 + entries * 16;
  if (entries < 1 || entries > 16 || directoryEnd > bytes.length) return false;
  for (let entry = 6; entry < directoryEnd; entry += 16) {
    const start = view.getUint32(entry + 12, true);
    const size = view.getUint32(entry + 8, true);
    if (start < directoryEnd || size < 12 || start + size > bytes.length) return false;
    const png = new DataView(bytes.buffer, bytes.byteOffset + start, size);
    if (pngSize(bytes.subarray(start, start + size), png)) continue;
    const infoSize = png.getUint32(0, true);
    if (infoSize === 12) {
      if (!withinDimensions(png.getUint16(4, true), png.getUint16(6, true) / 2)) return false;
    } else if (
      ![40, 108, 124].includes(infoSize) ||
      infoSize > size ||
      !withinDimensions(png.getUint32(4, true), png.getUint32(8, true) / 2)
    )
      return false;
  }
  return true;
}

function gifSize(bytes: Uint8Array, view: DataView) {
  if (
    bytes.length < 14 ||
    view.getUint32(0) !== 0x47494638 ||
    ![0x3761, 0x3961].includes(view.getUint16(4)) ||
    !withinDimensions(view.getUint16(6, true), view.getUint16(8, true))
  )
    return false;
  const colorTableBytes = (flags: number) => (flags & 128 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  let cursor = 13 + colorTableBytes(view.getUint8(10)),
    image = false;
  while (cursor < bytes.length) {
    const block = view.getUint8(cursor++);
    if (block === 0x3b) return image;
    if (block === 0x21) cursor++;
    else if (block === 0x2c) {
      if (
        image ||
        cursor + 10 > bytes.length ||
        !withinDimensions(view.getUint16(cursor + 4, true), view.getUint16(cursor + 6, true))
      )
        return false;
      image = true;
      cursor += 10 + colorTableBytes(view.getUint8(cursor + 8));
    } else return false;
    while (cursor < bytes.length) {
      const blockSize = view.getUint8(cursor++);
      if (blockSize === 0) break;
      cursor += blockSize;
    }
  }
  return false;
}

function validImage(bytes: Uint8Array<ArrayBuffer>, type: string): BodyInit | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  switch (type) {
    case 'image/png':
      return pngSize(bytes, view) ? bytes : null;
    case 'image/jpeg':
      return jpegSize(bytes, view) ? bytes : null;
    case 'image/webp':
      return webpSize(bytes, view) ? bytes : null;
    case 'image/gif':
      return gifSize(bytes, view) ? bytes : null;
    case 'image/x-icon':
    case 'image/vnd.microsoft.icon':
      return icoSize(bytes, view) ? bytes : null;
    case 'image/svg+xml':
      return sanitizeMarkSvg(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    default:
      return null;
  }
}

function iconCandidates(html: string, base: string, root: string) {
  const head = html.split(/<\/head\s*>/iu, 1)[0] ?? '';
  const links = head.replace(
    /<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/giu,
    '',
  );
  const candidates = new Map<string, number>();
  for (const match of links.matchAll(/<link\b[^>]*>/giu)) {
    const { rel, href, type, sizes } = htmlAttributes(match[0]);
    if (!href || !rel || !/\b(?:icon|apple-touch-icon)\b/iu.test(rel)) continue;
    try {
      const url = new URL(href, base);
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.port ||
        (url.hostname !== root && !url.hostname.endsWith('.' + root))
      )
        continue;
      url.hash = '';
      const dimension = Number.parseInt(sizes ?? '', 10);
      const svg = type === 'image/svg+xml' || /\.svg$/iu.test(url.pathname);
      const rank = svg ? 10_000 : Math.min(Number.isFinite(dimension) ? dimension : 0, 4096);
      candidates.set(url.href, Math.max(rank, candidates.get(url.href) ?? 0));
    } catch {
      // Skip malformed links and try the conventional icon path.
    }
  }
  const preferred = [...candidates]
    .sort(([, a], [, b]) => b - a)
    .slice(0, 2)
    .map(([url]) => url);
  return new Set([...preferred, 'https://' + root + '/favicon.ico']);
}

export function markSecurityHeaders() {
  return {
    'Content-Security-Policy':
      "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; sandbox",
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
  };
}

export async function discoverBrandMark(
  domain: string,
  fetcher: typeof fetch = fetch,
  resolver: typeof publicDns = publicDns,
): Promise<Response | null> {
  if (
    domain.length > 253 ||
    !domain.includes('.') ||
    domain.startsWith('www.') ||
    !domain.split('.').every((label) => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/u.test(label))
  )
    return null;
  const root = 'https://' + domain + '/';
  const signal = AbortSignal.timeout(4_500);
  let html = '';
  let base = root;
  try {
    const page = await readPublicPage(
      root,
      domain,
      fetcher,
      resolver,
      AbortSignal.any([signal, AbortSignal.timeout(1_700)]),
    );
    if (page.status >= 200 && page.status < 300 && page.html !== null) {
      html = page.html;
      base = page.url;
    }
  } catch {
    // Sites sometimes deny homepage scraping but allow the conventional icon.
  }
  for (const target of iconCandidates(html, base, domain)) {
    if (signal.aborted) break;
    try {
      const { response } = await readPublicResponse(target, domain, {
        accept: Array.from(supportedTypes).join(','),
        signal,
        fetcher,
        resolver,
      });
      const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
      if (
        !response.ok ||
        !supportedTypes.has(type) ||
        Number(response.headers.get('content-length')) > imageLimit
      ) {
        await response.body?.cancel();
        continue;
      }
      const body = validImage(await readPublicBody(response, imageLimit), type);
      if (body)
        return new Response(body, { headers: { 'Content-Type': type, ...markSecurityHeaders() } });
    } catch {
      // A failed candidate never prevents the next first-party fallback.
    }
  }
  return null;
}

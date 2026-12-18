import { useEffect } from 'react';
import { useLocation } from 'react-router';

const BASE = 'CiteScout';
const ORIGIN = 'https://cite-scout.com';

interface PageMeta {
  title?: string;
  description?: string;
  /** The 404 page: noindex and no canonical link, so search engines never index a missing URL. */
  notFound?: boolean;
}

function meta(selector: string): HTMLMetaElement | null {
  return document.head.querySelector<HTMLMetaElement>(selector);
}

function canonicalLink(): HTMLLinkElement | null {
  return document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
}

// The values index.html ships with, read once before any page changes them, so every cleanup
// puts the page back exactly as a crawler of the static HTML sees it.
const initial =
  typeof document === 'undefined'
    ? null
    : {
        title: document.title,
        description: meta('meta[name="description"]')?.content ?? null,
        canonical: canonicalLink()?.getAttribute('href') ?? null,
        ogUrl: meta('meta[property="og:url"]')?.content ?? null,
      };

/** `/pricing/` and `/pricing` are the same page; the canonical uses the form without the slash. */
export function canonicalUrl(pathname: string): string {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/u, '') : pathname;
  return `${ORIGIN}${path || '/'}`;
}

/** Sign-in and the workspace are not search pages. */
export function isNoindexPath(pathname: string): boolean {
  return /^\/(login|app)(\/|$)/u.test(pathname);
}

function setMeta(selector: string, attrs: Record<string, string>, content: string | null): void {
  let element = meta(selector);
  if (content === null) {
    element?.remove();
    return;
  }
  if (!element) {
    element = document.createElement('meta');
    for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
    document.head.append(element);
  }
  element.content = content;
}

function setCanonical(href: string | null): void {
  let link = canonicalLink();
  if (href === null) {
    link?.remove();
    return;
  }
  if (!link) {
    link = document.createElement('link');
    link.rel = 'canonical';
    document.head.append(link);
  }
  link.setAttribute('href', href);
}

/**
 * Sets the tab title, description, canonical link, og:url and robots per route. The path comes
 * from the router, so pages pass only words. Cleanup restores the static index.html values.
 * shortcut: the head is set by client JS; social crawlers read only the static index.html, so
 * every share uses the root card. Move to per-route HTML (HTMLRewriter) if share cards matter.
 */
export function usePageMeta({ title, description, notFound = false }: PageMeta): void {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title = title === undefined || title === BASE ? BASE : `${title} — ${BASE}`;
    if (description !== undefined)
      setMeta('meta[name="description"]', { name: 'description' }, description);
    const url = notFound ? null : canonicalUrl(pathname);
    setCanonical(url);
    setMeta('meta[property="og:url"]', { property: 'og:url' }, url ?? initial?.ogUrl ?? null);
    setMeta(
      'meta[name="robots"]',
      { name: 'robots' },
      notFound || isNoindexPath(pathname) ? 'noindex' : null,
    );
    return () => {
      document.title = initial?.title ?? BASE;
      setMeta('meta[name="description"]', { name: 'description' }, initial?.description ?? null);
      setCanonical(initial?.canonical ?? null);
      setMeta('meta[property="og:url"]', { property: 'og:url' }, initial?.ogUrl ?? null);
      setMeta('meta[name="robots"]', { name: 'robots' }, null);
    };
  }, [title, description, notFound, pathname]);
}

/** Title only; app pages keep this call and get canonical and robots from the route. */
export function usePageTitle(title?: string): void {
  usePageMeta({ title });
}

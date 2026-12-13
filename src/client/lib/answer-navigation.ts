import { geoEngineSchema } from '../../shared/geo';

const answerOrigins = {
  '/app/overview': 'Overview',
  '/app/report': 'AI visibility report',
  '/app/observations': 'Answers',
  '/app/trends': 'Trends',
  '/app/sources': 'Sources',
  '/app/competitors': 'Competitors',
  '/app/diagnoses': 'Diagnoses',
} as const;

const actionOrigin = /^\/app\/playbook\/[a-z0-9_-]{1,100}$/iu;

export function answerQuery(params: URLSearchParams) {
  const query = new URLSearchParams();
  const days = params.get('days');
  if (days && ['7', '14', '30'].includes(days)) query.set('days', days);
  const engine = geoEngineSchema.safeParse(params.get('engine'));
  if (engine.success) query.set('engine', engine.data);
  for (const key of ['promptId', 'cursor']) {
    const value = params.get(key);
    if (value && value.length <= (key === 'cursor' ? 1024 : 100)) query.set(key, value);
  }
  return query.toString();
}

export function answerReturnTo(state: unknown): string | null {
  if (
    !state ||
    typeof state !== 'object' ||
    !('returnTo' in state) ||
    typeof state.returnTo !== 'string'
  )
    return null;
  const target = state.returnTo;
  if (target.length > 4096 || !target.startsWith('/') || target.startsWith('//')) return null;
  try {
    const url = new URL(target, 'https://workspace.local');
    return url.origin === 'https://workspace.local' &&
      (Object.hasOwn(answerOrigins, url.pathname) || actionOrigin.test(url.pathname))
      ? url.pathname + url.search
      : null;
  } catch {
    return null;
  }
}

export function answerParent(state: unknown, params: URLSearchParams) {
  const returnTo = answerReturnTo(state);
  if (returnTo) {
    const path = new URL(returnTo, 'https://workspace.local').pathname;
    return {
      to: returnTo,
      label: actionOrigin.test(path)
        ? 'Action brief'
        : answerOrigins[path as keyof typeof answerOrigins],
    };
  }
  const query = answerQuery(params);
  return { label: 'Answers', to: `/app/observations${query ? `?${query}` : ''}` };
}

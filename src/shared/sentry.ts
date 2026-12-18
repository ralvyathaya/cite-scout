import type { ErrorEvent, ExhaustiveDataCollection } from '@sentry/cloudflare';

export interface BrowserMonitoringConfig {
  dsn: string;
  environment: string;
  release?: string;
}

// Same rate for the browser and the Worker.
export const sentryTracesSampleRate = 0.1;

export const sentryDataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  databaseQueryData: false,
  stackFrameVariables: false,
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
} satisfies Partial<ExhaustiveDataCollection>;

export function scrubSentryError(event: ErrorEvent): ErrorEvent {
  delete event.user;
  if (event.request) {
    const { method, url } = event.request;
    event.request = { method, url: url?.split(/[?#]/u, 1)[0] };
  }
  return event;
}

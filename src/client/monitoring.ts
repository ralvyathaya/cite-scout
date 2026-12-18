import type { ErrorInfo } from 'react';
import type { BrowserMonitoringConfig } from '../shared/sentry';
import { fixtureRequested } from './lib/fixture-session';
import type * as SentryBrowser from './sentry';

type SentryModule = typeof SentryBrowser;

/**
 * Starts browser Sentry only when /api/public-config carries a DSN. Without one the
 * Sentry chunk is never downloaded and nothing is sent.
 */
export async function loadMonitoring(
  fetchConfig: typeof fetch = fetch,
  load: () => Promise<SentryModule> = () => import('./sentry'),
): Promise<SentryModule | undefined> {
  try {
    const response = await fetchConfig('/api/public-config');
    if (!response.ok) return;
    const { data } = (await response.json()) as { data?: { monitoring?: BrowserMonitoringConfig } };
    if (!data?.monitoring) return;
    const sentry = await load();
    sentry.initBrowserMonitoring(data.monitoring);
    return sentry;
  } catch {
    return;
  }
}

// Fixture mode makes no API calls, so it never starts monitoring either.
const monitoring =
  typeof window === 'undefined' || fixtureRequested()
    ? Promise.resolve(undefined)
    : loadMonitoring();

export function captureReactError(error: Error, info: ErrorInfo): void {
  void monitoring.then((sentry) => sentry?.captureRenderError(error, info));
}

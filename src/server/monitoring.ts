import type { CloudflareOptions } from '@sentry/cloudflare';
import {
  scrubSentryError,
  sentryDataCollection,
  sentryTracesSampleRate,
  type BrowserMonitoringConfig,
} from '../shared/sentry';

function monitoringContext(env: CloudflareBindings) {
  return {
    environment: env.DEPLOYMENT_ENV,
    release: env.SENTRY_RELEASE ?? env.CF_VERSION_METADATA?.id,
  };
}

/** Browser Sentry config sent by /api/public-config; undefined (Sentry off) without a valid DSN. */
export function browserMonitoring(env: CloudflareBindings): BrowserMonitoringConfig | undefined {
  const dsn = env.SENTRY_FRONTEND_DSN?.trim();
  if (!dsn || !URL.canParse(dsn)) return;

  // A browser DSN contains a public key only. Never expose legacy DSN passwords.
  const url = new URL(dsn);
  if (url.protocol !== 'https:' || !url.username || url.password || url.search || url.hash) return;
  return { dsn, ...monitoringContext(env) };
}

/** Ingest origin the browser may connect to (CSP connect-src); empty when browser Sentry is off. */
export function browserIngestOrigin(env: CloudflareBindings): string {
  const config = browserMonitoring(env);
  return config ? new URL(config.dsn).origin : '';
}

export function workerMonitoring(env: CloudflareBindings): CloudflareOptions {
  const dsn = env.SENTRY_DSN?.trim();
  return {
    ...monitoringContext(env),
    dsn,
    enabled: Boolean(dsn),
    tracesSampleRate: sentryTracesSampleRate,
    tracePropagationTargets: [],
    maxBreadcrumbs: 0,
    dataCollection: sentryDataCollection,
    beforeSend: scrubSentryError,
  };
}

import * as Sentry from '@sentry/react';
import type { ErrorInfo } from 'react';
import {
  scrubSentryError,
  sentryDataCollection,
  sentryTracesSampleRate,
  type BrowserMonitoringConfig,
} from '../shared/sentry';

// Loaded only through a dynamic import when the Worker sends a browser DSN. No Session Replay.
// SDK v11 has no sendDefaultPii; dataCollection turns off user info, cookies, headers and bodies.
export function initBrowserMonitoring(config: BrowserMonitoringConfig): void {
  Sentry.init({
    ...config,
    integrations: [Sentry.browserTracingIntegration()],
    tracesSampleRate: sentryTracesSampleRate,
    tracePropagationTargets: [/^\/api\//u],
    maxBreadcrumbs: 0,
    dataCollection: sentryDataCollection,
    beforeSend: scrubSentryError,
  });
}

export function captureRenderError(error: Error, info: ErrorInfo): void {
  Sentry.captureReactException(error, info);
}

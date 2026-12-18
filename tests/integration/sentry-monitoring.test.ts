import { describe, expect, it } from 'vitest';
import {
  browserIngestOrigin,
  browserMonitoring,
  workerMonitoring,
} from '../../src/server/monitoring';

const frontendDsn = 'https://public-key@o123.ingest.us.sentry.io/456';

function bindings(values: Record<string, string> = {}): CloudflareBindings {
  return { DEPLOYMENT_ENV: 'production', ...values } as unknown as CloudflareBindings;
}

describe('Sentry monitoring config', () => {
  it('is off without DSNs', () => {
    expect(browserMonitoring(bindings())).toBeUndefined();
    expect(browserMonitoring(bindings({ SENTRY_FRONTEND_DSN: '  ' }))).toBeUndefined();
    expect(browserIngestOrigin(bindings())).toBe('');
    expect(workerMonitoring(bindings()).enabled).toBe(false);
  });

  it('passes the frontend DSN to the browser when set', () => {
    expect(browserMonitoring(bindings({ SENTRY_FRONTEND_DSN: frontendDsn }))).toEqual({
      dsn: frontendDsn,
      environment: 'production',
    });
    expect(browserIngestOrigin(bindings({ SENTRY_FRONTEND_DSN: frontendDsn }))).toBe(
      'https://o123.ingest.us.sentry.io',
    );
  });

  it('never sends a DSN with a secret or plain http to the browser', () => {
    for (const dsn of [
      'https://public-key:secret@o123.ingest.us.sentry.io/456',
      'http://public-key@o123.ingest.us.sentry.io/456',
      'not a url',
    ]) {
      expect(browserMonitoring(bindings({ SENTRY_FRONTEND_DSN: dsn }))).toBeUndefined();
    }
  });

  it('enables the Worker SDK without PII and with 10% tracing when SENTRY_DSN is set', () => {
    const options = workerMonitoring(
      bindings({ SENTRY_DSN: 'https://worker-key@o123.ingest.us.sentry.io/789' }),
    );
    expect(options.enabled).toBe(true);
    expect(options.tracesSampleRate).toBe(0.1);
    expect(options.dataCollection).toMatchObject({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
    });
  });
});

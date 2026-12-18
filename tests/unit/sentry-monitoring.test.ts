import { describe, expect, it, vi } from 'vitest';
import { loadMonitoring } from '../../src/client/monitoring';

const frontendDsn = 'https://public-key@o123.ingest.us.sentry.io/456';

function configResponse(data: Record<string, unknown>) {
  return vi.fn(() => Promise.resolve(Response.json({ data })));
}

describe('browser monitoring loader', () => {
  it('does not load the Sentry chunk without a DSN', async () => {
    const load = vi.fn();
    expect(await loadMonitoring(configResponse({ turnstileSiteKey: 'x' }), load)).toBeUndefined();
    expect(load).not.toHaveBeenCalled();
  });

  it('stays off when the config request fails', async () => {
    const load = vi.fn();
    const failing = vi.fn(() => Promise.reject(new Error('offline')));
    expect(await loadMonitoring(failing, load)).toBeUndefined();
    expect(load).not.toHaveBeenCalled();
  });

  it('initialises Sentry with the DSN the Worker sends', async () => {
    const monitoring = { dsn: frontendDsn, environment: 'production' };
    const sentry = { initBrowserMonitoring: vi.fn(), captureRenderError: vi.fn() };
    const loaded = await loadMonitoring(configResponse({ monitoring }), () =>
      Promise.resolve(sentry),
    );
    expect(loaded).toBe(sentry);
    expect(sentry.initBrowserMonitoring).toHaveBeenCalledWith(monitoring);
  });
});

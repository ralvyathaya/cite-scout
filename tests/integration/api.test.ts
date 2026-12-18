import { env, exports } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { users } from '../../src/db/schema';
import worker from '../../src/server';
import { cookie, db, seed, withBindings } from './fixtures';

const ORIGIN = 'https://citescout.test';

function call(path: string, init?: RequestInit): Promise<Response> {
  return exports.default.fetch(new Request(`${ORIGIN}${path}`, init));
}

describe('public API surface', () => {
  it('exposes a health endpoint that leaks no bindings or secrets', async () => {
    const response = await call('/api/health');
    expect(response.status).toBe(200);

    const text = await response.clone().text();
    const body = await response.json<{ data: Record<string, unknown> }>();

    expect(body.data.status).toBe('ok');
    // The payload must not echo binding names, ids, or secret material.
    for (const leaked of [
      'DB',
      'database_id',
      'PERPLEXITY',
      'DODO_PAYMENTS',
      'BETTER_AUTH',
      'RESEND',
      'OPERATOR',
    ]) {
      expect(text).not.toContain(leaked);
    }
  });

  it('limits public configuration to safe readiness flags and the Turnstile site key', async () => {
    const response = await call('/api/public-config');
    expect(response.status).toBe(200);

    const text = await response.clone().text();
    const body = await response.json<{ data: Record<string, unknown> }>();

    expect(Object.keys(body.data).sort()).toEqual([
      'geoTrialAvailable',
      'googleOAuthAvailable',
      'integrationsEnabled',
      'mcpAvailable',
      'onboardingSuggestionsAvailable',
      'turnstileSiteKey',
    ]);
    expect(body.data.geoTrialAvailable).toBeTypeOf('boolean');
    expect(body.data.onboardingSuggestionsAvailable).toBeTypeOf('boolean');
    expect(text).not.toContain('GEO_TRIAL_KEY');
    expect(text).not.toContain('TURNSTILE_SECRET');
    expect(text).not.toContain(env.TURNSTILE_SECRET_KEY);
  });

  it('keeps Sentry off without DSNs: no browser config and no ingest host in CSP', async () => {
    const response = await call('/api/public-config');
    const body = await response.json<{ data: Record<string, unknown> }>();
    expect(body.data).not.toHaveProperty('monitoring');
    expect(response.headers.get('Content-Security-Policy')).not.toContain('sentry.io');
  });

  it('returns only a public browser DSN when monitoring is configured', async () => {
    const request = new Request(`${ORIGIN}/api/public-config`);
    const dsn = 'https://public-key@o123.ingest.us.sentry.io/456';
    const serverDsn = 'https://worker-key@o123.ingest.us.sentry.io/789';
    const config = withBindings({ SENTRY_DSN: serverDsn, SENTRY_FRONTEND_DSN: dsn });
    const response = await worker.fetch(request, config);
    const data = await response.json<{ data: Record<string, unknown> }>();
    expect(data.data.monitoring).toEqual({ dsn, environment: env.DEPLOYMENT_ENV });
    expect(JSON.stringify(data)).not.toContain(serverDsn);
    expect(response.headers.get('Content-Security-Policy')).toContain(
      'https://o123.ingest.us.sentry.io',
    );

    const privateDsn = 'https://public-key:secret-key@o123.ingest.us.sentry.io/456';
    const rejected = await worker.fetch(request, { ...config, SENTRY_FRONTEND_DSN: privateDsn });
    const rejectedData = await rejected.json<{ data: Record<string, unknown> }>();
    expect(rejectedData.data).not.toHaveProperty('monitoring');
  });

  it('returns a typed 404 envelope for unknown API routes', async () => {
    const response = await call('/api/does-not-exist');
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: { code: 'NOT_FOUND', message: 'Resource not found.' },
    });
  });

  it('sets hardening headers on API responses', async () => {
    const response = await call('/api/health');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(response.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(response.headers.get('x-request-id')).toBeTruthy();
  });
});

describe('authentication is required for every private resource', () => {
  const privateRoutes: [string, string][] = [
    ['GET', '/api/me'],
    ['GET', '/api/project'],
    ['GET', '/api/dashboard/overview'],
    ['GET', '/api/dashboard/responses'],
    ['GET', '/api/prompts'],
    ['POST', '/api/prompts'],
    ['GET', '/api/competitors'],
    ['POST', '/api/competitors'],
    ['GET', '/api/billing/status'],
    ['POST', '/api/billing/checkout'],
    ['POST', '/api/billing/portal'],
    ['POST', '/api/scans/trial'],
    ['POST', '/api/scans/today'],
    ['DELETE', '/api/account'],
  ];

  for (const [method, path] of privateRoutes) {
    it(`rejects anonymous ${method} ${path}`, async () => {
      const response = await call(path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'GET' || method === 'DELETE' ? undefined : '{}',
      });
      expect(response.status).toBe(401);
      const body = await response.json<{ error: { code: string } }>();
      expect(body.error.code).toBe('UNAUTHENTICATED');
    });
  }

  it('rejects an unauthenticated trial scan before touching the provider', async () => {
    const response = await call('/api/scans/trial', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: crypto.randomUUID(), promptIds: [crypto.randomUUID()] }),
    });
    expect(response.status).toBe(401);
  });
});

describe('authentication boundary hardening', () => {
  it('revokes only the signed-out session and still rejects a foreign origin', async () => {
    const first = await seed(0);
    const second = await seed(0);
    const firstCookie = await cookie(first.userId);
    const secondCookie = await cookie(second.userId);
    const signOut = (origin: string) =>
      call('/api/auth/sign-out', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: firstCookie },
        body: '{}',
      });
    const session = (value: string) => call('/api/me', { headers: { Cookie: value } });

    expect((await session(firstCookie)).status).toBe(200);
    expect((await signOut('https://attacker.example')).status).toBe(403);
    expect((await session(firstCookie)).status).toBe(200);
    const response = await signOut(new URL(env.APP_URL).origin);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
    expect((await session(firstCookie)).status).toBe(401);
    expect((await session(secondCookie)).status).toBe(200);
  });

  it('returns the name and only an https avatar image from /api/me', async () => {
    const me = async (image: string | null, name = 'Ada Lovelace') => {
      const { userId } = await seed(0);
      await db.update(users).set({ image, name }).where(eq(users.id, userId));
      const response = await call('/api/me', { headers: { Cookie: await cookie(userId) } });
      expect(response.status).toBe(200);
      const body = await response.json<{
        data: { user: { id: string; email: string; name: string | null; image: string | null } };
      }>();
      expect(body.data.user.id).toBe(userId);
      return body.data.user;
    };

    const google = 'https://lh3.googleusercontent.com/a/photo=s96-c';
    expect(await me(google)).toMatchObject({ name: 'Ada Lovelace', image: google });
    expect(await me(null, '')).toMatchObject({ name: null, image: null });
    expect((await me('http://example.test/a.png')).image).toBeNull();
    expect((await me('javascript:alert(1)')).image).toBeNull();
  });

  it('keeps malformed login JSON on the generic response path', async () => {
    const response = await call('/api/login/magic-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{broken',
    });
    expect(response.status).toBe(200);
  });
  it('never lets the native Better Auth magic-link route bypass Turnstile', async () => {
    const response = await call('/api/auth/sign-in/magic-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'someone@example.com' }),
    });
    expect(response.status).toBe(403);
    const body = await response.json<{ error: { code: string } }>();
    expect(body.error.code).toBe('TURNSTILE_REQUIRED');
  });

  it('returns a generic accepted response from the protected login endpoint', async () => {
    const response = await call('/api/login/magic-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'someone@example.com', turnstileToken: 'local-development' }),
    });
    expect(response.status).toBe(200);
    const body = await response.json<{ data: { accepted: boolean; message: string } }>();
    expect(body.data.accepted).toBe(true);
  });

  it('does not reveal whether an email exists', async () => {
    const first = await call('/api/login/magic-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
      body: JSON.stringify({
        email: 'definitely-new@example.com',
        turnstileToken: 'local-development',
      }),
    });
    const second = await call('/api/login/magic-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.11' },
      body: JSON.stringify({ email: 'also-new@example.com', turnstileToken: 'local-development' }),
    });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await first.text()).toBe(await second.text());
  });

  it('rejects an oversized login body instead of buffering it', async () => {
    const response = await call('/api/login/magic-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'a@example.com',
        turnstileToken: 'x',
        padding: 'z'.repeat(40_000),
      }),
    });
    // Either a validation failure or an explicit size rejection is acceptable; a
    // 200 with silently dropped data is not.
    expect([401, 403, 413, 422]).toContain(response.status);
  });
});

describe('operator endpoint is closed by default', () => {
  it('rejects a missing operator credential', async () => {
    const response = await call('/api/operator/billing/reconcile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: 'someone' }),
    });
    expect(response.status).toBe(401);
  });

  it('rejects an empty bearer token', async () => {
    const response = await call('/api/operator/billing/reconcile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' },
      body: JSON.stringify({ userId: 'someone' }),
    });
    expect(response.status).toBe(401);
  });

  it('rejects an incorrect operator credential', async () => {
    const response = await call('/api/operator/billing/reconcile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong-secret' },
      body: JSON.stringify({ userId: 'someone' }),
    });
    expect(response.status).toBe(401);
  });
});

describe('webhook endpoint rejects unverifiable deliveries', () => {
  it('rejects a delivery with no signature', async () => {
    const response = await call('/api/webhooks/dodo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'subscription.active' }),
    });
    expect(response.status).toBe(401);
  });

  it('rejects a delivery with a malformed signature', async () => {
    const response = await call('/api/webhooks/dodo', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'webhook-id': 'msg_1',
        'webhook-timestamp': String(Math.floor(Date.now() / 1000)),
        'webhook-signature': 'v1,not-a-signature',
      },
      body: JSON.stringify({ type: 'subscription.active' }),
    });
    expect(response.status).toBe(401);
  });
});

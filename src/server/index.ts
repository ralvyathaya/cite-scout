import * as Sentry from '@sentry/cloudflare';
import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import { createAuth } from './auth';
import { getConfig } from './config';
import { markSecurityHeaders } from '../integrations/brand-mark';
import { projectRoutes } from './routes/project';
import { competitorRoutes, promptRoutes } from './routes/dashboard';
import { billingRoutes } from './routes/billing';
import { handleDodoWebhook } from './routes/dodo-webhook';
import { loginRoutes } from './routes/login';
import { scanRoutes } from './routes/scans';
import { processDueScans } from './v2/scans';
import { v2Routes } from './v2/routes';
import { accountRoutes } from './routes/account';
import { operatorRoutes } from './routes/operator';
import { processGeoCollectors } from './v2/collectors';
import { processGeoAnalysis } from './v2/analysis';
import { processFirstReportEmails } from './v2/first-report-email';
import { processRetentionEmails } from './v2/digest-email';
import { emailPreferenceRoutes } from './routes/email-preferences';
import { publicGeoTrialAvailable } from './v2/geo-trial';
import { BodyTooLargeError } from './http';
import { feedbackRoutes } from './routes/feedback';
import { recordCronHeartbeat, statusRoutes } from './routes/status';
import { mcpTokenRoutes } from './routes/mcp-tokens';
import { purgeMcpOldRows } from './mcp/cleanup';
import { handleMcpRequest } from './mcp/handler';
import { browserIngestOrigin, browserMonitoring, workerMonitoring } from './monitoring';

interface AppEnv {
  Bindings: CloudflareBindings;
}

const app = new Hono<AppEnv>();

app.use('*', async (c, next) => {
  getConfig(c.env);
  await next();
});

// Apply the restricted image policy after the general security headers.
app.use('/api/v2/project/marks/*', async (c, next) => {
  await next();
  for (const [name, value] of Object.entries(markSecurityHeaders())) c.header(name, value);
});

app.use(
  '*',
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", 'https://challenges.cloudflare.com', 'https://cloud.umami.is'],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'https:'],
      connectSrc: [
        "'self'",
        'https://challenges.cloudflare.com',
        'https://cloud.umami.is',
        'https://api-gateway.umami.dev',
        // Browser Sentry ingest host, only when SENTRY_FRONTEND_DSN is set.
        (c) => browserIngestOrigin(c.env as CloudflareBindings),
      ],
      frameSrc: ['https://challenges.cloudflare.com'],
      fontSrc: ["'self'", 'data:'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"],
      formAction: ["'self'"],
    },
    referrerPolicy: 'strict-origin-when-cross-origin',
  }),
);

app.use('/api/*', async (c, next) => {
  const startedAt = performance.now();
  const requestId = c.req.header('cf-ray') ?? crypto.randomUUID();
  c.header('X-Request-ID', requestId);

  let status: number;
  let outcome = 'ok';

  try {
    await next();
    status = c.res.status;
  } catch (error) {
    // Rethrow after recording, so app.onError still shapes the response.
    logRequest(
      requestId,
      c.req.path,
      c.req.method,
      error instanceof BodyTooLargeError ? 413 : 500,
      startedAt,
      'error',
    );
    throw error;
  }

  if (status >= 500) outcome = 'error';
  else if (status >= 400) outcome = 'rejected';

  logRequest(requestId, c.req.path, c.req.method, status, startedAt, outcome);
});

function logRequest(
  requestId: string,
  route: string,
  method: string,
  status: number,
  startedAt: number,
  outcome: string,
): void {
  console.log(
    JSON.stringify({
      event: 'request_completed',
      route,
      method,
      status,
      outcome,
      request_id: requestId,
      duration_ms: Math.round(performance.now() - startedAt),
    }),
  );
}

app.get('/api/health', (c) => c.json({ data: { status: 'ok', service: 'citescout' } }));
app.route('/api/status', statusRoutes);
app.get('/api/public-config', (c) =>
  c.json({
    data: {
      turnstileSiteKey: c.env.TURNSTILE_SITE_KEY,
      googleOAuthAvailable: Boolean(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET),
      integrationsEnabled: getConfig(c.env).EXTERNAL_INTEGRATIONS_ENABLED === 'true',
      geoTrialAvailable: publicGeoTrialAvailable(c.env),
      mcpAvailable: getConfig(c.env).MCP_ENABLED === 'true',
      onboardingSuggestionsAvailable:
        getConfig(c.env).ONBOARDING_SUGGESTIONS_DAILY_CAP > 0 &&
        getConfig(c.env).ONBOARDING_SUGGESTIONS_TOTAL_BUDGET_USD > 0 &&
        typeof c.env.OPENAI_API_KEY === 'string' &&
        Boolean(c.env.OPENAI_API_KEY.trim()),
      monitoring: browserMonitoring(c.env),
    },
  }),
);
app.post('/api/auth/sign-in/magic-link', (c) =>
  c.json(
    { error: { code: 'TURNSTILE_REQUIRED', message: 'Use the protected login endpoint.' } },
    403,
  ),
);
app.all('/api/auth/*', (c) => createAuth(c.env).handler(c.req.raw));
app.get('/api/me', async (c) => {
  const session = await createAuth(c.env).api.getSession({ headers: c.req.raw.headers });
  if (!session)
    return c.json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } }, 401);
  // The avatar is drawn from users.image (set by Google sign-in). Only an https URL is passed on,
  // so a stored value can never become a data:, javascript: or mixed-content image source.
  const image = session.user.image;
  return c.json({
    data: {
      user: {
        id: session.user.id,
        email: session.user.email,
        name: session.user.name || null,
        image: typeof image === 'string' && image.startsWith('https://') ? image : null,
      },
      session: { expiresAt: session.session.expiresAt },
    },
  });
});
// Legacy reads remain available for old evidence links; writes cannot bypass v2 history/trial rules.
app.use('/api/*', async (c, next) => {
  if (
    /^\/api\/dashboard(\/|$)/.test(c.req.path) ||
    (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) &&
      /^\/api\/(project|prompts|competitors|scans)(\/|$)/.test(c.req.path))
  ) {
    const session = await createAuth(c.env).api.getSession({ headers: c.req.raw.headers });
    if (!session)
      return c.json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } }, 401);
    return c.json(
      { error: { code: 'USE_V2_FLOW', message: 'Use the buyer-question workflow.' } },
      409,
    );
  }
  await next();
});
app.route('/api/v2', v2Routes);
app.route('/api/project', projectRoutes);
app.route('/api/prompts', promptRoutes);
app.route('/api/competitors', competitorRoutes);
app.route('/api/billing', billingRoutes);
app.route('/api/login', loginRoutes);
app.route('/api/scans', scanRoutes);
app.route('/api/account', accountRoutes);
app.route('/api/feedback', feedbackRoutes);
app.route('/api/operator', operatorRoutes);
app.route('/api/mcp-tokens', mcpTokenRoutes);
app.route('/api/email', emailPreferenceRoutes);
app.all('/mcp', (c) => handleMcpRequest(c.req.raw, c.env, c.executionCtx));
app.post('/api/webhooks/dodo', (c) => handleDodoWebhook(c.req.raw, c.env));

app.notFound((c) => {
  if (c.req.path.startsWith('/api/')) {
    return c.json({ error: { code: 'NOT_FOUND', message: 'Resource not found.' } }, 404);
  }
  return c.text('Not found', 404);
});

app.onError((error, c) => {
  // Oversized request bodies are a client error, never a server fault.
  if (error instanceof BodyTooLargeError) {
    return c.json(
      { error: { code: 'BODY_TOO_LARGE', message: 'Request body is too large.' } },
      413,
    );
  }

  if (c.env.SENTRY_DSN?.trim()) Sentry.captureException(error);
  console.error(
    JSON.stringify({ event: 'request_failed', route: c.req.path, error_code: 'INTERNAL_ERROR' }),
  );
  return c.json(
    { error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' } },
    500,
  );
});

async function scheduled(controller: ScheduledController, env: CloudflareBindings): Promise<void> {
  console.log(
    JSON.stringify({
      event: 'cron_invoked',
      scheduled_time: new Date(controller.scheduledTime).toISOString(),
      cron: controller.cron,
    }),
  );
  const callLimit = Number(env.MAX_PROVIDER_CALLS_PER_CRON_INVOCATION);
  await processDueScans(
    env,
    env.GEO_SCANS_ENABLED === 'true' ? Math.floor(callLimit / 2) : callLimit,
    new Date(),
  );
  await processGeoCollectors(
    env,
    env.GEO_SCANS_ENABLED === 'true' ? Math.ceil(callLimit / 2) : callLimit,
    new Date(),
  );
  await processGeoAnalysis(env, 5, new Date());
  await processFirstReportEmails(env, new Date()).catch(() => undefined); // Never blocks the cron.
  await processRetentionEmails(env, new Date()).catch(() => undefined); // Weekly digest and alerts.
  await env.DB.prepare('DELETE FROM product_events WHERE received_at < ?')
    .bind(Date.now() - 90 * 86400000)
    .run();
  await purgeMcpOldRows(env.DB).catch(() => undefined); // Retention for MCP audit rows and dead tokens.
  // Last, so a tick that crashed earlier leaves the heartbeat stale and /api/status says delayed.
  await recordCronHeartbeat(env.DB).catch(() => undefined);
}

const handleScheduled: NonNullable<ExportedHandler<CloudflareBindings>['scheduled']> = scheduled;
const monitoredHandler = Sentry.withSentry(workerMonitoring, {
  fetch: app.fetch,
  scheduled: handleScheduled,
});

// Without SENTRY_DSN the Sentry wrapper is skipped entirely: same handlers as before.
export default {
  fetch(request: Request, env?: Parameters<typeof app.fetch>[1], context?: ExecutionContext) {
    if (context && env && 'SENTRY_DSN' in env && env.SENTRY_DSN?.trim()) {
      return monitoredHandler.fetch(request, env, context);
    }
    return app.fetch(request, env, context);
  },
  scheduled(controller: ScheduledController, env: CloudflareBindings, context?: ExecutionContext) {
    if (context && env.SENTRY_DSN?.trim()) {
      return monitoredHandler.scheduled(controller, env, context);
    }
    return scheduled(controller, env);
  },
} satisfies ExportedHandler<CloudflareBindings>;

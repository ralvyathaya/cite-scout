import { Hono } from 'hono';
import { z } from 'zod';
import { createAuth } from '../auth';
import { BodyTooLargeError, readJson, requireSession } from '../http';

/** Two random UUIDs without dashes (244 random bits). Only lets its holder turn emails off. */
export const newUnsubscribeToken = () =>
  `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll('-', '');
const tokenSchema = z.string().regex(/^[0-9a-f]{64}$/u);
const preferencesSchema = z
  .object({ weeklyDigest: z.boolean(), competitorAlerts: z.boolean() })
  .strict();

const unauthenticated = {
  error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' },
} as const;

const escapeHtml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

// A plain page with no script: the CSP blocks inline script, and the form posts to 'self'.
function page(title: string, body: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)} · CiteScout</title><style>body{margin:0;font-family:system-ui,sans-serif;background:#f7f7f8;color:#18181b}main{max-width:28rem;margin:4rem auto;padding:2rem;background:#fff;border:1px solid #e4e4e7;border-radius:12px}h1{font-size:1.25rem;margin:0 0 1rem}p{line-height:1.5}button{font:inherit;padding:.6rem 1rem;border:0;border-radius:8px;background:#18181b;color:#fff;cursor:pointer}button:focus-visible,a:focus-visible{outline:2px solid #2563eb;outline-offset:2px}a{color:#2563eb}</style></head><body><main><h1>${escapeHtml(title)}</h1>${body}</main></body></html>`;
}

const settingsLink = '<p><a href="/app/settings#account">Manage email settings</a></p>';
const noStore = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };

/** Mount at /api/email. Unsubscribe needs no sign-in; preferences do. */
export const emailPreferenceRoutes = new Hono<{ Bindings: CloudflareBindings }>();

// GET only shows a button, so link scanners that open the URL do not unsubscribe anyone.
emailPreferenceRoutes.get('/unsubscribe', (c) => {
  const token = tokenSchema.safeParse(c.req.query('token'));
  if (!token.success)
    return c.html(
      page(
        'This link does not work',
        `<p>This unsubscribe link is not complete. You can turn email updates off in Settings.</p>${settingsLink}`,
      ),
      400,
      noStore,
    );
  return c.html(
    page(
      'Stop CiteScout email updates?',
      `<p>This turns off the weekly summary and competitor alerts for your account. Sign-in links and billing emails still arrive.</p><form method="post" action="/api/email/unsubscribe?token=${escapeHtml(token.data)}"><button type="submit">Unsubscribe</button></form>${settingsLink}`,
    ),
    200,
    noStore,
  );
});

// One-click (RFC 8058) and the page's button both land here. Idempotent, and the answer is the
// same for an unknown token, so it reveals nothing about which tokens exist.
emailPreferenceRoutes.post('/unsubscribe', async (c) => {
  const token = tokenSchema.safeParse(c.req.query('token'));
  if (!token.success)
    return c.html(
      page(
        'This link does not work',
        `<p>This unsubscribe link is not complete.</p>${settingsLink}`,
      ),
      400,
      noStore,
    );
  await c.env.DB.prepare(
    'UPDATE email_preferences SET weekly_digest=0, competitor_alerts=0, updated_at=? WHERE unsubscribe_token=?',
  )
    .bind(Date.now(), token.data)
    .run();
  return c.html(
    page(
      'You are unsubscribed',
      `<p>You will no longer get the weekly summary or competitor alerts. You can turn them back on in Settings.</p>${settingsLink}`,
    ),
    200,
    noStore,
  );
});

emailPreferenceRoutes.get('/preferences', async (c) => {
  const session = await requireSession(c, createAuth(c.env));
  if (!session) return c.json(unauthenticated, 401);
  const row = await c.env.DB.prepare(
    'SELECT weekly_digest AS weeklyDigest, competitor_alerts AS competitorAlerts FROM email_preferences WHERE user_id=?',
  )
    .bind(session.user.id)
    .first<{ weeklyDigest: number; competitorAlerts: number }>();
  c.header('Cache-Control', 'no-store');
  // No row yet means both emails are on.
  return c.json({
    data: {
      weeklyDigest: row ? row.weeklyDigest === 1 : true,
      competitorAlerts: row ? row.competitorAlerts === 1 : true,
    },
  });
});

emailPreferenceRoutes.put('/preferences', async (c) => {
  const session = await requireSession(c, createAuth(c.env));
  if (!session) return c.json(unauthenticated, 401);
  let body: unknown;
  try {
    body = await readJson(c.req.raw, 1024);
  } catch (error) {
    if (error instanceof BodyTooLargeError)
      return c.json({ error: { code: 'BODY_TOO_LARGE', message: 'Request is too large.' } }, 413);
    throw error;
  }
  const input = preferencesSchema.safeParse(body);
  if (!input.success)
    return c.json(
      { error: { code: 'INVALID_INPUT', message: 'Send both email choices as on or off.' } },
      422,
    );
  const token = newUnsubscribeToken();
  await c.env.DB.prepare(
    `INSERT INTO email_preferences(user_id,weekly_digest,competitor_alerts,unsubscribe_token,updated_at)
    VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET weekly_digest=excluded.weekly_digest,
    competitor_alerts=excluded.competitor_alerts, updated_at=excluded.updated_at`,
  )
    .bind(
      session.user.id,
      Number(input.data.weeklyDigest),
      Number(input.data.competitorAlerts),
      token,
      Date.now(),
    )
    .run();
  c.header('Cache-Control', 'no-store');
  return c.json({ data: input.data });
});

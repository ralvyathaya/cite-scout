import { env as testEnv, exports } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteAccountData } from '../../src/server/account-deletion';
import {
  isoWeek,
  processCompetitorAlerts,
  processWeeklyDigests,
} from '../../src/server/v2/digest-email';
import { cookie } from './fixtures';
import { geoBindings, seedGeoEvidence, seedGeoSubscriber } from './geo-fixtures';

const origin = 'https://citescout.test';
const vars: Record<string, string> = {
  APP_ENV: 'test',
  APP_URL: origin,
  DEPLOYMENT_ENV: 'production',
  EXTERNAL_INTEGRATIONS_ENABLED: 'true',
  RESEND_API_KEY: 'synthetic-resend-key',
  RESEND_FROM_EMAIL: 'CiteScout <noreply@citescout.test>',
};
const env = geoBindings(vars);
const hour = 3_600_000;
const day = 24 * hour;
// 2026-12-14 is a Monday. Saved answers sit a few days before it.
const monday = new Date('2026-12-14T09:00:00Z');
const owners: string[] = [];

async function owner(at: Date) {
  const o = await seedGeoSubscriber(3, true, at);
  owners.push(o.userId);
  return o;
}

/** Fetch stub that answers like Resend. No real network call is ever made. */
function resend(status = 200) {
  return vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(() =>
      Promise.resolve(Response.json({ id: 'synthetic-email' }, { status })),
    );
}

interface SentEmail {
  headers: Headers;
  body: {
    to: string[];
    subject: string;
    text: string;
    html: string;
    headers: Record<string, string>;
  };
}
function sentTo(fetcher: ReturnType<typeof resend>, userId: string): SentEmail[] {
  return fetcher.mock.calls.flatMap(([, init]) => {
    if (typeof init?.body !== 'string') return [];
    const body = JSON.parse(init.body) as SentEmail['body'];
    return body.to.includes(`${userId}@example.test`)
      ? [{ headers: new Headers(init.headers), body }]
      : [];
  });
}

const call = (path: string, init?: RequestInit) =>
  exports.default.fetch(new Request(`${origin}${path}`, init));

async function setPreferences(userId: string, weeklyDigest: boolean, competitorAlerts: boolean) {
  const response = await call('/api/email/preferences', {
    method: 'PUT',
    headers: { cookie: await cookie(userId), 'content-type': 'application/json' },
    body: JSON.stringify({ weeklyDigest, competitorAlerts }),
  });
  expect(response.status).toBe(200);
}

const tokenFrom = (email: SentEmail) => {
  const match = /unsubscribe\?token=([0-9a-f]{64})/u.exec(email.body.text);
  if (!match?.[1]) throw new Error('Expected an unsubscribe link.');
  return match[1];
};

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('UNEXPECTED_NETWORK'));
});
afterEach(async () => {
  vi.restoreAllMocks();
  for (const id of owners) {
    await testEnv.DB.prepare('DELETE FROM subscriptions WHERE user_id=?').bind(id).run();
    await deleteAccountData(env, id);
  }
  owners.length = 0;
});

describe('weekly digest', () => {
  it('names the ISO week', () => {
    expect(isoWeek(monday)).toBe('2026-W51');
    expect(isoWeek(new Date('2027-01-01T00:00:00Z'))).toBe('2026-W53');
    expect(isoWeek(new Date('2026-01-01T00:00:00Z'))).toBe('2026-W01');
  });

  it('sends once per project per week on Monday, with unsubscribe headers and honest copy', async () => {
    const a = await owner(new Date(monday.getTime() - 10 * day));
    await seedGeoEvidence(env, a, 'perplexity', new Date(monday.getTime() - 9 * day), 'x', {
      presence: 'present',
    });
    await seedGeoEvidence(env, a, 'perplexity', new Date(monday.getTime() - 2 * day), 'x', {
      presence: 'absent',
    });
    const fetcher = resend();

    // Not on a Tuesday.
    await processWeeklyDigests(env, new Date(monday.getTime() + day));
    expect(sentTo(fetcher, a.userId)).toHaveLength(0);

    await processWeeklyDigests(env, monday);
    const sent = sentTo(fetcher, a.userId);
    expect(sent).toHaveLength(1);
    const [email] = sent;
    if (!email) throw new Error('Expected one digest.');
    expect(email.headers.get('Idempotency-Key')).toBe(`weekly-digest/${a.projectId}/2026-W51`);
    expect(email.body.subject).toBe('Your weekly CiteScout summary for OrbitCal');
    expect(email.body.text).toContain('Mention rate: 0% of 1 classified answers named OrbitCal');
    expect(email.body.text).toContain('compared with 100% the week before');
    expect(email.body.text).toContain('Perplexity 0% (down 100 points)');
    expect(email.body.text).toContain('Competitor recommended most often: Rival, in 100%');
    expect(email.body.text).toContain('does not promise rankings');
    expect(email.body.text).toContain('You get this weekly summary because');
    expect(email.body.text).toContain(`${origin}/app/settings#account`);
    expect(email.body.html).toContain(`href="${origin}/app/overview"`);
    const token = tokenFrom(email);
    expect(email.body.headers['List-Unsubscribe']).toBe(
      `<${origin}/api/email/unsubscribe?token=${token}>, <mailto:support@cite-scout.com?subject=unsubscribe>`,
    );
    expect(email.body.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');

    // A second tick the same week sends nothing; the token is stable for the user.
    await processWeeklyDigests(env, new Date(monday.getTime() + hour));
    expect(sentTo(fetcher, a.userId)).toHaveLength(1);
  });

  it('skips opted-out users and projects with no analysis in the last 7 days', async () => {
    const out = await owner(new Date(monday.getTime() - 10 * day));
    await seedGeoEvidence(env, out, 'perplexity', new Date(monday.getTime() - 2 * day));
    await setPreferences(out.userId, false, true);
    const stale = await owner(new Date(monday.getTime() - 20 * day));
    await seedGeoEvidence(env, stale, 'perplexity', new Date(monday.getTime() - 9 * day));
    const fetcher = resend();
    await processWeeklyDigests(env, monday);
    expect(sentTo(fetcher, out.userId)).toHaveLength(0);
    expect(sentTo(fetcher, stale.userId)).toHaveLength(0);
  });

  it.each([
    ['no key', { RESEND_API_KEY: '' }],
    ['integrations off', { EXTERNAL_INTEGRATIONS_ENABLED: 'false' }],
    ['staging', { DEPLOYMENT_ENV: 'staging' }],
  ])('sends nothing and claims nothing with %s', async (_, overrides) => {
    const a = await owner(new Date(monday.getTime() - 10 * day));
    await seedGeoEvidence(env, a, 'perplexity', new Date(monday.getTime() - 2 * day));
    const fetcher = resend();
    const config = geoBindings({ ...vars, ...overrides });
    expect(await processWeeklyDigests(config, monday)).toBe(0);
    expect(await processCompetitorAlerts(config, monday)).toBe(0);
    expect(fetcher).not.toHaveBeenCalled();
    const claims = await testEnv.DB.prepare(
      'SELECT COUNT(*) AS n FROM product_events WHERE project_id=?',
    )
      .bind(a.projectId)
      .first<{ n: number }>();
    expect(claims?.n).toBe(0);
  });
});

describe('competitor alert', () => {
  const now = new Date();

  it('fires once when a tracked competitor crosses the brand, then not again that day', async () => {
    const a = await owner(new Date(now.getTime() - 10 * hour));
    await seedGeoEvidence(env, a, 'perplexity', new Date(now.getTime() - 8 * hour), 'x', {
      presence: 'present',
    });
    await seedGeoEvidence(env, a, 'perplexity', new Date(now.getTime() - 3 * hour), 'x', {
      presence: 'absent',
    });
    const fetcher = resend();
    await processCompetitorAlerts(env, now);
    const sent = sentTo(fetcher, a.userId);
    expect(sent).toHaveLength(1);
    const [email] = sent;
    if (!email) throw new Error('Expected one alert.');
    expect(email.body.subject).toBe('Rival moved ahead of OrbitCal in AI answers');
    expect(email.body.text).toContain('Rival was recommended in 100%');
    expect(email.body.text).toContain('OrbitCal was named in 50%');
    expect(email.body.text).toContain('not a ranking');
    expect(email.body.html).toContain(`href="${origin}/app/competitors"`);
    expect(email.body.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');

    // A later run the same day that still shows the crossing sends nothing more.
    await seedGeoEvidence(env, a, 'perplexity', new Date(now.getTime() - hour), 'x', {
      presence: 'absent',
    });
    await processCompetitorAlerts(env, new Date(now.getTime() + 60_000));
    expect(sentTo(fetcher, a.userId)).toHaveLength(1);
  });

  it('stays quiet when the competitor was already ahead, and for opted-out users', async () => {
    const ahead = await owner(new Date(now.getTime() - 10 * hour));
    await seedGeoEvidence(env, ahead, 'perplexity', new Date(now.getTime() - 8 * hour), 'x', {
      presence: 'absent',
    });
    await seedGeoEvidence(env, ahead, 'perplexity', new Date(now.getTime() - 3 * hour), 'x', {
      presence: 'absent',
    });
    const out = await owner(new Date(now.getTime() - 10 * hour));
    await seedGeoEvidence(env, out, 'perplexity', new Date(now.getTime() - 8 * hour), 'x', {
      presence: 'present',
    });
    await seedGeoEvidence(env, out, 'perplexity', new Date(now.getTime() - 3 * hour), 'x', {
      presence: 'absent',
    });
    await setPreferences(out.userId, true, false);
    const fetcher = resend();
    await processCompetitorAlerts(env, now);
    expect(sentTo(fetcher, ahead.userId)).toHaveLength(0);
    expect(sentTo(fetcher, out.userId)).toHaveLength(0);
  });

  it('waits while the run still has work queued', async () => {
    const a = await owner(new Date(now.getTime() - 10 * hour));
    await seedGeoEvidence(env, a, 'perplexity', new Date(now.getTime() - 8 * hour), 'x', {
      presence: 'present',
    });
    const { run } = await seedGeoEvidence(
      env,
      a,
      'perplexity',
      new Date(now.getTime() - 3 * hour),
      'x',
      { presence: 'absent' },
    );
    await testEnv.DB.prepare("UPDATE geo_run_items SET status='submitted' WHERE run_id=?")
      .bind(run.id)
      .run();
    const fetcher = resend();
    await processCompetitorAlerts(env, now);
    expect(sentTo(fetcher, a.userId)).toHaveLength(0);
    await testEnv.DB.prepare("UPDATE geo_run_items SET status='succeeded' WHERE run_id=?")
      .bind(run.id)
      .run();
    await processCompetitorAlerts(env, now);
    expect(sentTo(fetcher, a.userId)).toHaveLength(1);
  });
});

describe('email preferences and unsubscribe', () => {
  it('Settings reads defaults, saves both toggles, and needs a session', async () => {
    const a = await owner(new Date());
    expect((await call('/api/email/preferences')).status).toBe(401);
    const headers = { cookie: await cookie(a.userId), 'content-type': 'application/json' };
    const read = async () =>
      (
        await (
          await call('/api/email/preferences', { headers })
        ).json<{
          data: { weeklyDigest: boolean; competitorAlerts: boolean };
        }>()
      ).data;
    expect(await read()).toEqual({ weeklyDigest: true, competitorAlerts: true });
    await setPreferences(a.userId, false, true);
    expect(await read()).toEqual({ weeklyDigest: false, competitorAlerts: true });
    const invalid = await call('/api/email/preferences', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ weeklyDigest: 'no', competitorAlerts: true }),
    });
    expect(invalid.status).toBe(422);
  });

  it('GET only shows a button; POST turns both emails off; account deletion removes the row', async () => {
    const a = await owner(new Date(monday.getTime() - 10 * day));
    await seedGeoEvidence(env, a, 'perplexity', new Date(monday.getTime() - 2 * day));
    const fetcher = resend();
    await processWeeklyDigests(env, monday);
    const [email] = sentTo(fetcher, a.userId);
    if (!email) throw new Error('Expected one digest.');
    const token = tokenFrom(email);
    vi.restoreAllMocks();
    const flags = () =>
      testEnv.DB.prepare(
        'SELECT weekly_digest AS w, competitor_alerts AS c FROM email_preferences WHERE user_id=?',
      )
        .bind(a.userId)
        .first<{ w: number; c: number }>();

    const shown = await call(`/api/email/unsubscribe?token=${token}`);
    expect(shown.status).toBe(200);
    const html = await shown.text();
    expect(html).toContain(`<form method="post" action="/api/email/unsubscribe?token=${token}">`);
    expect(html).not.toContain('<script');
    expect(shown.headers.get('content-security-policy')).toContain("form-action 'self'");
    expect(shown.headers.get('cache-control')).toBe('no-store');
    expect(await flags()).toEqual({ w: 1, c: 1 });

    // One-click POST as a mail client sends it, twice: idempotent.
    for (let i = 0; i < 2; i++) {
      const done = await call(`/api/email/unsubscribe?token=${token}`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: 'List-Unsubscribe=One-Click',
      });
      expect(done.status).toBe(200);
      expect(await done.text()).toContain('You are unsubscribed');
    }
    expect(await flags()).toEqual({ w: 0, c: 0 });

    // An unknown token gets the same answer; a malformed one is rejected.
    const unknown = await call(`/api/email/unsubscribe?token=${'0'.repeat(64)}`, {
      method: 'POST',
    });
    expect(unknown.status).toBe(200);
    expect((await call('/api/email/unsubscribe?token=nope', { method: 'POST' })).status).toBe(400);
    expect((await call('/api/email/unsubscribe')).status).toBe(400);

    await testEnv.DB.prepare('DELETE FROM subscriptions WHERE user_id=?').bind(a.userId).run();
    expect(await deleteAccountData(env, a.userId)).toBe(true);
    expect(await flags()).toBeNull();
  });
});

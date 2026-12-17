import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { processFirstReportEmails } from '../../src/server/v2/first-report-email';
import { seed, withBindings } from './fixtures';

const origin = 'https://citescout.test';
const vars: Record<string, string> = {
  APP_ENV: 'test',
  APP_URL: origin,
  DEPLOYMENT_ENV: 'production',
  EXTERNAL_INTEGRATIONS_ENABLED: 'true',
  RESEND_API_KEY: 'synthetic-resend-key',
  RESEND_FROM_EMAIL: 'CiteScout <noreply@citescout.test>',
};
const bindings = withBindings(vars);
const day = 86_400_000;

async function analysis(projectId: string, completedAt: number | null, state = 'completed') {
  await env.DB.prepare(
    `INSERT INTO geo_processing_attempts(id,project_id,request_id,kind,provider,input_hash,input_json,state,created_at,due_at,completed_at)
    VALUES (?,?,?,'analysis','synthetic',?,'{}',?,?,?,?)`,
  )
    .bind(
      crypto.randomUUID(),
      projectId,
      crypto.randomUUID(),
      crypto.randomUUID(),
      state,
      completedAt ?? Date.now(),
      completedAt ?? Date.now(),
      completedAt,
    )
    .run();
}

/** Fetch stub that answers like Resend. No real network call is ever made. */
function resend(status = 200) {
  return vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(() =>
      Promise.resolve(Response.json({ id: 'synthetic-email' }, { status })),
    );
}

/** Emails this stub sent to one project's owner. */
function sentTo(fetcher: ReturnType<typeof resend>, userId: string) {
  return fetcher.mock.calls.filter(([, init]) => {
    const body =
      typeof init?.body === 'string' ? (JSON.parse(init.body) as { to: string[] }) : null;
    return body?.to.includes(`${userId}@example.test`);
  });
}

async function claims(projectId: string) {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM product_events WHERE dedupe_key = ? AND name = 'first_report_email'",
  )
    .bind(`first-report-email:${projectId}`)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

describe('first report email', () => {
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('UNEXPECTED_NETWORK'));
  });
  afterEach(() => vi.restoreAllMocks());

  it('sends once when the first analysis completes, and a second tick sends nothing', async () => {
    const { userId, projectId } = await seed(0);
    await analysis(projectId, Date.now() - 60_000);
    const fetcher = resend();

    await processFirstReportEmails(bindings, new Date());
    const sent = sentTo(fetcher, userId);
    expect(sent).toHaveLength(1);
    const [url, init] = sent[0] ?? [];
    expect(url).toBe('https://api.resend.com/emails');
    expect(new Headers(init?.headers).get('Idempotency-Key')).toBe(`first-report/${projectId}`);
    if (typeof init?.body !== 'string') throw new Error('Expected an email JSON payload.');
    const body = JSON.parse(init.body) as Record<string, string>;
    expect(body.subject).toBe('Your first CiteScout report is ready');
    expect(body.text).toContain(`${origin}/app/overview`);
    expect(body.text).toContain('OrbitCal');
    expect(body.html).toContain(`href="${origin}/app/overview"`);
    expect(await claims(projectId)).toBe(1);

    // Second cron tick, and a later analysis for the same project: no second email.
    await analysis(projectId, Date.now());
    await processFirstReportEmails(bindings, new Date());
    expect(sentTo(fetcher, userId)).toHaveLength(1);
  });

  it('sends once when two ticks race for the same project', async () => {
    const { userId, projectId } = await seed(0);
    await analysis(projectId, Date.now());
    const fetcher = resend();
    await Promise.all([
      processFirstReportEmails(bindings, new Date()),
      processFirstReportEmails(bindings, new Date()),
    ]);
    expect(sentTo(fetcher, userId)).toHaveLength(1);
    expect(await claims(projectId)).toBe(1);
  });

  it.each([
    ['no key', { RESEND_API_KEY: '' }],
    ['a blank key', { RESEND_API_KEY: '   ' }],
    ['integrations off', { EXTERNAL_INTEGRATIONS_ENABLED: 'false' }],
    ['staging', { DEPLOYMENT_ENV: 'staging' }],
  ])('sends nothing and claims nothing with %s', async (_, overrides) => {
    const { projectId } = await seed(0);
    await analysis(projectId, Date.now());
    const fetcher = resend();
    const config = withBindings({ ...vars, ...overrides });
    await processFirstReportEmails(config, new Date());
    expect(fetcher).not.toHaveBeenCalled();
    expect(await claims(projectId)).toBe(0);
  });

  it('sends nothing when the key binding is missing', async () => {
    const { projectId } = await seed(0);
    await analysis(projectId, Date.now());
    const fetcher = resend();
    const config = { ...bindings };
    Reflect.deleteProperty(config, 'RESEND_API_KEY');
    await processFirstReportEmails(config, new Date());
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('skips projects with no finished analysis or a first report older than 7 days', async () => {
    const queued = await seed(0);
    await analysis(queued.projectId, null, 'queued');
    const old = await seed(0);
    await analysis(old.projectId, Date.now() - 8 * day);
    await analysis(old.projectId, Date.now());
    const fetcher = resend();
    await processFirstReportEmails(bindings, new Date());
    expect(sentTo(fetcher, queued.userId)).toHaveLength(0);
    expect(sentTo(fetcher, old.userId)).toHaveLength(0);
  });

  it('a failed send does not throw and is not retried on the next tick', async () => {
    const { userId, projectId } = await seed(0);
    await analysis(projectId, Date.now());
    const failing = resend(500);
    await expect(processFirstReportEmails(bindings, new Date())).resolves.toBeUndefined();
    expect(sentTo(failing, userId)).toHaveLength(1);
    expect(await claims(projectId)).toBe(1);
    await processFirstReportEmails(bindings, new Date());
    expect(sentTo(failing, userId)).toHaveLength(1);
  });
});

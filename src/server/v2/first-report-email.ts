import { sendFirstReportEmail } from '../../integrations/resend/email';
import { eventStatement } from './events';

/** Only projects whose first report is this recent. Must stay shorter than the 90-day product_events purge. */
const WINDOW_MS = 7 * 86_400_000;
const PER_TICK = 20;

interface Candidate {
  projectId: string;
  userId: string;
  brandName: string;
  email: string;
}

/**
 * Cron step after processGeoAnalysis: email "your first report is ready" once per project.
 * A report is ready when the project's first analysis completes. At most once: the product
 * event `first-report-email:<projectId>` is claimed first (INSERT OR IGNORE) and the email is
 * sent only when this tick won the claim. A failed send is logged and not retried.
 */
export async function processFirstReportEmails(env: CloudflareBindings, at = new Date()) {
  const apiKey = (env.RESEND_API_KEY as string | undefined)?.trim();
  if (!apiKey || env.EXTERNAL_INTEGRATIONS_ENABLED !== 'true' || env.DEPLOYMENT_ENV === 'staging')
    return;
  const since = at.getTime() - WINDOW_MS;
  const { results } = await env.DB.prepare(
    `SELECT p.id AS projectId, p.user_id AS userId, p.brand_name AS brandName, u.email AS email
    FROM geo_processing_attempts a
    JOIN projects p ON p.id = a.project_id
    JOIN users u ON u.id = p.user_id
    WHERE a.kind = 'analysis' AND a.state = 'completed' AND a.completed_at >= ?
      AND NOT EXISTS (SELECT 1 FROM geo_processing_attempts b WHERE b.project_id = a.project_id
        AND b.kind = 'analysis' AND b.state = 'completed' AND b.completed_at < ?)
      AND NOT EXISTS (SELECT 1 FROM product_events e WHERE e.dedupe_key = 'first-report-email:' || p.id)
    GROUP BY p.id
    LIMIT ?`,
  )
    .bind(since, since, PER_TICK)
    .all<Candidate>();

  for (const row of results) {
    const claim = await eventStatement(env, {
      name: 'first_report_email',
      dedupeKey: `first-report-email:${row.projectId}`,
      userId: row.userId,
      projectId: row.projectId,
      now: at,
    }).run();
    if (claim.meta.changes !== 1) continue;
    try {
      await sendFirstReportEmail({
        apiKey,
        from: env.RESEND_FROM_EMAIL,
        to: row.email,
        appUrl: env.APP_URL,
        projectId: row.projectId,
        brandName: row.brandName,
      });
    } catch {
      console.error(
        JSON.stringify({ event: 'first_report_email_failed', project_id: row.projectId }),
      );
    }
  }
}

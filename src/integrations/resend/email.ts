import { Resend } from 'resend';
import { feedbackRecipient, type FeedbackInput } from '../../shared/feedback';

export async function sendMagicLinkEmail(input: {
  apiKey: string;
  from: string;
  to: string;
  url: string;
}): Promise<void> {
  const resend = new Resend(input.apiKey);
  const escaped = input.url
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
  const { error } = await resend.emails.send({
    from: input.from,
    to: [input.to],
    subject: 'Your CiteScout sign-in link',
    html: `<p>Sign in to CiteScout:</p><p><a href="${escaped}">Open CiteScout</a></p><p>This single-use link expires shortly.</p>`,
    text: `Sign in to CiteScout: ${input.url}`,
  });
  if (error) throw new Error('EMAIL_DELIVERY_FAILED');
}

const escapeHtml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

/** One-time nudge after a project's first report is ready. Throws EMAIL_DELIVERY_FAILED. */
export async function sendFirstReportEmail(input: {
  apiKey: string;
  from: string;
  to: string;
  appUrl: string;
  projectId: string;
  brandName: string;
}): Promise<void> {
  const link = `${new URL(input.appUrl).origin}/app/overview`;
  const brand = input.brandName.trim() || 'your brand';
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
    headers: {
      Authorization: `Bearer ${input.apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `first-report/${input.projectId}`,
    },
    body: JSON.stringify({
      from: input.from,
      to: [input.to],
      subject: 'Your first CiteScout report is ready',
      html: `<p>Your first CiteScout report for ${escapeHtml(brand)} is ready.</p><p>See how AI assistants answer your buyers' questions, which sources they cite, and what to fix first.</p><p><a href="${escapeHtml(link)}">Open your report</a></p><p>We send this email once.</p>`,
      text: [
        `Your first CiteScout report for ${brand} is ready.`,
        '',
        "See how AI assistants answer your buyers' questions, which sources they cite, and what to fix first.",
        '',
        `Open your report: ${link}`,
        '',
        'We send this email once.',
      ].join('\n'),
    }),
  });
  if (!response.ok) throw new Error('EMAIL_DELIVERY_FAILED');
}

export interface RetentionEmailInput {
  apiKey: string;
  from: string;
  to: string;
  appUrl: string;
  unsubscribeToken: string;
}

interface RetentionContent {
  idempotencyKey: string;
  subject: string;
  /** Paragraphs as plain text. They are escaped for the HTML part. */
  lines: string[];
  link: { label: string; path: string };
  /** Why the reader gets this email, shown above the stop links. */
  reason: string;
}

/**
 * Recurring emails carry one-click unsubscribe headers (RFC 8058) and a plain text part, so mail
 * providers treat them as wanted updates. Throws EMAIL_DELIVERY_FAILED.
 */
async function sendRetentionEmail(input: RetentionEmailInput, content: RetentionContent) {
  const origin = new URL(input.appUrl).origin;
  const link = `${origin}${content.link.path}`;
  const settings = `${origin}/app/settings#account`;
  const unsubscribe = `${origin}/api/email/unsubscribe?token=${encodeURIComponent(input.unsubscribeToken)}`;
  const footer = `${content.reason} Turn it off in Settings: ${settings} or unsubscribe from these emails: ${unsubscribe}`;
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
    headers: {
      Authorization: `Bearer ${input.apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': content.idempotencyKey,
    },
    body: JSON.stringify({
      from: input.from,
      to: [input.to],
      subject: content.subject,
      headers: {
        'List-Unsubscribe': `<${unsubscribe}>, <mailto:support@cite-scout.com?subject=unsubscribe>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
      html: [
        ...content.lines.map((line) => `<p>${escapeHtml(line)}</p>`),
        `<p><a href="${escapeHtml(link)}">${escapeHtml(content.link.label)}</a></p>`,
        `<p style="color:#666;font-size:12px">${escapeHtml(content.reason)} <a href="${escapeHtml(settings)}">Turn it off in Settings</a> or <a href="${escapeHtml(unsubscribe)}">unsubscribe</a>.</p>`,
      ].join(''),
      text: [...content.lines, `${content.link.label}: ${link}`, footer].join('\n\n'),
    }),
  });
  if (!response.ok) throw new Error('EMAIL_DELIVERY_FAILED');
}

/** Monday summary of one project's last 7 days. The lines come from saved analysis only. */
export function sendWeeklyDigestEmail(
  input: RetentionEmailInput & {
    projectId: string;
    week: string;
    brandName: string;
    lines: string[];
  },
): Promise<void> {
  const brand = input.brandName.trim() || 'your brand';
  return sendRetentionEmail(input, {
    idempotencyKey: `weekly-digest/${input.projectId}/${input.week}`,
    subject: `Your weekly CiteScout summary for ${brand}`,
    lines: input.lines,
    link: { label: 'Open your overview', path: '/app/overview' },
    reason: 'You get this weekly summary because email updates are on for your CiteScout account.',
  });
}

/** Sent when a tracked competitor moves ahead of the brand in saved answers. */
export function sendCompetitorAlertEmail(
  input: RetentionEmailInput & {
    projectId: string;
    day: string;
    brandName: string;
    competitorName: string;
    lines: string[];
  },
): Promise<void> {
  const brand = input.brandName.trim() || 'your brand';
  return sendRetentionEmail(input, {
    idempotencyKey: `competitor-alert/${input.projectId}/${input.day}`,
    subject: `${input.competitorName} moved ahead of ${brand} in AI answers`,
    lines: input.lines,
    link: { label: 'See your competitors', path: '/app/competitors' },
    reason: 'You get this alert because competitor alerts are on for your CiteScout account.',
  });
}

export async function sendFeedbackEmail(input: {
  apiKey: string;
  from: string;
  appUrl: string;
  userId: string;
  feedback: FeedbackInput;
}): Promise<void> {
  const { feedback } = input;
  const origin = new URL(input.appUrl).origin;
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
    headers: {
      Authorization: `Bearer ${input.apiKey}`,
      'Content-Type': 'application/json',
      // shortcut: Resend deduplicates for 24h; persist receipts if retries must survive longer.
      'Idempotency-Key': `feedback/${input.userId}/${feedback.requestId}`,
    },
    body: JSON.stringify({
      from: input.from,
      to: [feedbackRecipient],
      ...(feedback.email ? { reply_to: feedback.email } : {}),
      subject: `CiteScout feedback: ${feedback.kind} (${new URL(origin).hostname})`,
      text: [
        `Category: ${feedback.kind}`,
        `Page: ${origin}${feedback.page}`,
        `Account: ${input.userId}`,
        `Reply email: ${feedback.email ?? 'Not provided'}`,
        '',
        feedback.message,
      ].join('\n'),
    }),
  });
  if (!response.ok) throw new Error('EMAIL_DELIVERY_FAILED');
  const result: unknown = await response.json();
  if (
    !result ||
    typeof result !== 'object' ||
    !('id' in result) ||
    typeof result.id !== 'string' ||
    !result.id
  )
    throw new Error('EMAIL_DELIVERY_FAILED');
}

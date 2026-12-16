import type { GeoAllowance, GeoRunHistory, GeoSettings } from '../../../shared/geo';
import { scheduledCheckReason } from '../../lib/monitoring-activity';

// In-app notifications are derived from data the workspace already loads (/geo/runs,
// /geo/allowance, /geo/settings). Read and dismissed state lives in this browser only, per project:
// there is no notifications table, so another browser starts with everything unread.

export type NotificationTone = 'success' | 'danger' | 'warning' | 'info' | 'neutral';

export interface WorkspaceNotification {
  /** Stable per event and state: a run that finishes gets a new id, so it is unread again. */
  id: string;
  title: string;
  detail: string;
  /** When it happened. Null for a current condition such as a paused schedule. */
  date: string | null;
  to?: string;
  tone: NotificationTone;
  badge?: string;
  /** Still changing (a run in progress): shown, never counted as unread. */
  live?: boolean;
}

export interface NotificationSources {
  history?: GeoRunHistory | null;
  allowance?: GeoAllowance | null;
  settings?: GeoSettings | null;
  now?: Date;
}

/** Share of the daily or monthly allowance that counts as "almost used". */
export const QUOTA_WARNING_SHARE = 0.8;
export const NOTIFICATION_LIMIT = 8;

function runNotification(run: GeoRunHistory['runs'][number]): WorkspaceNotification {
  const to = `/app/overview?geoRun=${encodeURIComponent(run.id)}`;
  const saved = `${String(run.successfulCount)}/${String(run.totalCount)} answers saved`;
  const base = { date: run.completedAt ?? run.createdAt, to };
  if (run.completedAt === null)
    return run.status === 'partial'
      ? {
          ...base,
          id: `run:${run.id}:review`,
          title: 'Monitoring needs review',
          detail: '',
          tone: 'warning',
          badge: 'Needs review',
        }
      : {
          ...base,
          id: `run:${run.id}:running`,
          title: 'Monitoring in progress',
          detail: '',
          tone: 'info',
          badge: 'Running',
          live: true,
        };
  if (run.status === 'failed')
    return {
      ...base,
      id: `run:${run.id}:failed`,
      title: 'Monitoring failed',
      detail: saved,
      tone: 'danger',
      badge: 'Failed',
    };
  if (run.status === 'partial')
    return {
      ...base,
      id: `run:${run.id}:partial`,
      title: 'Monitoring partially completed',
      detail: saved,
      tone: 'warning',
      badge: 'Partial',
    };
  return {
    ...base,
    id: `run:${run.id}:completed`,
    title: 'Monitoring completed',
    detail: saved,
    tone: 'success',
  };
}

function quotaNotification(
  period: 'day' | 'month',
  used: number,
  limit: number,
  now: Date,
): WorkspaceNotification | null {
  if (!Number.isFinite(used) || !(limit > 0) || used < limit * QUOTA_WARNING_SHARE) return null;
  const full = used >= limit;
  const when = period === 'day' ? 'today' : 'this month';
  const stamp = now.toISOString().slice(0, period === 'day' ? 10 : 7);
  return {
    id: `quota:${period}:${stamp}:${full ? 'full' : 'near'}`,
    title: full
      ? `${period === 'day' ? 'Daily' : 'Monthly'} checks used up`
      : `${period === 'day' ? 'Daily' : 'Monthly'} checks almost used`,
    detail: `${used.toLocaleString('en-US')} of ${limit.toLocaleString('en-US')} checks used ${when}`,
    date: null,
    to: '/app/billing',
    tone: full ? 'danger' : 'warning',
    badge: full ? 'Limit reached' : 'Almost used',
  };
}

export function deriveNotifications({
  history,
  allowance,
  settings,
  now = new Date(),
}: NotificationSources): WorkspaceNotification[] {
  const conditions: WorkspaceNotification[] = [];
  if (settings?.configured && !settings.dailyEnabled)
    conditions.push({
      id: `paused:${String(settings.revision)}`,
      title: 'Daily monitoring is paused',
      detail: 'Scheduled checks will not run until you turn them on again.',
      date: null,
      to: '/app/settings',
      tone: 'neutral',
      badge: 'Paused',
    });
  // Older or partial responses can lack fields; a missing one means "no notice", never a crash.
  if (allowance?.limits && allowance.reason !== 'PAID_ACCESS_REQUIRED') {
    const day = quotaNotification('day', allowance.today, allowance.limits.projectDaily, now);
    const month = quotaNotification('month', allowance.month, allowance.limits.projectMonthly, now);
    // The monthly notice wins when both apply: it is the one that lasts.
    const quota = month ?? day;
    if (quota) conditions.push(quota);
  }
  const runs = Array.isArray(history?.runs) ? history.runs : [];
  const outcomes = Array.isArray(history?.dailyOutcomes) ? history.dailyOutcomes : [];
  const events = [
    ...runs.map(runNotification),
    ...outcomes
      .filter((outcome) => outcome.status === 'skipped')
      .map((outcome): WorkspaceNotification => {
        const reason = scheduledCheckReason(outcome.reason);
        return {
          id: `skipped:${outcome.date}`,
          title: 'Scheduled check skipped',
          date: outcome.lastAttemptAt,
          detail: reason.label,
          to: reason.to,
          tone: 'warning',
          badge: 'Skipped',
        };
      }),
  ].sort((left, right) => (right.date ?? '').localeCompare(left.date ?? ''));
  return [...conditions, ...events];
}

export interface NotificationState {
  read: string[];
  dismissed: string[];
}

const MAX_REMEMBERED = 200;
const storageKey = (projectId: string) => `citescout:notifications:v1:${projectId}`;
const strings = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

export function readNotificationState(projectId: string): NotificationState {
  try {
    const raw = localStorage.getItem(storageKey(projectId));
    const value = raw ? (JSON.parse(raw) as Record<string, unknown> | null) : null;
    return { read: strings(value?.read), dismissed: strings(value?.dismissed) };
  } catch {
    return { read: [], dismissed: [] };
  }
}

export function saveNotificationState(projectId: string, state: NotificationState) {
  try {
    localStorage.setItem(
      storageKey(projectId),
      JSON.stringify({
        read: state.read.slice(-MAX_REMEMBERED),
        dismissed: state.dismissed.slice(-MAX_REMEMBERED),
      }),
    );
  } catch {
    // Read state stays in memory for this visit.
  }
}

const add = (list: string[], ids: string[]) => [
  ...list.filter((id) => !ids.includes(id)),
  ...ids.filter((id, index) => ids.indexOf(id) === index),
];

export function setRead(state: NotificationState, ids: string[], read: boolean): NotificationState {
  return {
    ...state,
    read: read ? add(state.read, ids) : state.read.filter((id) => !ids.includes(id)),
  };
}

export function dismissNotification(state: NotificationState, id: string): NotificationState {
  return { read: add(state.read, [id]), dismissed: add(state.dismissed, [id]) };
}

/** Current conditions first, then the latest events, without dismissed ones. */
export function visibleNotifications(
  items: WorkspaceNotification[],
  state: NotificationState,
  limit = NOTIFICATION_LIMIT,
) {
  return items.filter((item) => !state.dismissed.includes(item.id)).slice(0, limit);
}

export const isUnread = (item: WorkspaceNotification, state: NotificationState) =>
  !item.live && !state.read.includes(item.id);

export function unreadCount(items: WorkspaceNotification[], state: NotificationState) {
  return items.filter((item) => isUnread(item, state)).length;
}

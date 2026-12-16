import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeoAllowance, GeoRunHistory, GeoSettings } from '../../src/shared/geo';
import {
  deriveNotifications,
  dismissNotification,
  readNotificationState,
  saveNotificationState,
  setRead,
  unreadCount,
  visibleNotifications,
} from '../../src/client/pages/v2/workspace-notifications';

const now = new Date('2026-12-16T03:00:00Z');
const run = (
  id: string,
  status: string,
  completedAt: string | null,
  createdAt = '2026-12-15T09:00:00Z',
): GeoRunHistory['runs'][number] => ({
  id,
  trigger: 'scheduled',
  status,
  createdAt,
  completedAt,
  successfulCount: 6,
  totalCount: 8,
});
const allowance = (today: number, month: number): GeoAllowance => ({
  enabled: true,
  reason: null,
  today,
  month,
  globalToday: 0,
  limits: { projectDaily: 15, projectMonthly: 450, globalDaily: 1000 },
  cooldownSeconds: 300,
});
const settings = (dailyEnabled: boolean, configured = true): GeoSettings => ({
  projectId: 'p1',
  revision: 4,
  configured,
  engines: ['perplexity'],
  dailyEnabled,
  languageCode: 'en',
  locationCode: 2840,
  device: 'desktop',
});

describe('deriveNotifications', () => {
  it('turns finished, failed, partial and running runs into notifications, newest first', () => {
    const items = deriveNotifications({
      history: {
        runs: [
          run('a', 'completed', '2026-12-13T09:00:00Z'),
          run('b', 'failed', '2026-12-14T09:00:00Z'),
          run('c', 'partial', '2026-12-15T09:00:00Z'),
          run('d', 'running', null, '2026-12-16T02:00:00Z'),
        ],
        dailyOutcomes: [],
      },
      now,
    });
    expect(items.map((item) => [item.id, item.title, item.badge])).toEqual([
      ['run:d:running', 'Monitoring in progress', 'Running'],
      ['run:c:partial', 'Monitoring partially completed', 'Partial'],
      ['run:b:failed', 'Monitoring failed', 'Failed'],
      ['run:a:completed', 'Monitoring completed', undefined],
    ]);
    expect(items[0]?.live).toBe(true);
    expect(items[1]?.detail).toBe('6/8 answers saved');
    expect(items[2]?.to).toBe('/app/overview?geoRun=b');
  });

  it('lists skipped scheduled checks with their reason', () => {
    const [item] = deriveNotifications({
      history: {
        runs: [],
        dailyOutcomes: [
          {
            date: '2026-12-15',
            status: 'skipped',
            reason: 'GEO_QUOTA_EXCEEDED',
            runId: null,
            firstAttemptAt: '2026-12-15T01:00:00Z',
            lastAttemptAt: '2026-12-15T02:00:00Z',
          },
          {
            date: '2026-12-14',
            status: 'admitted',
            reason: null,
            runId: 'r',
            firstAttemptAt: '2026-12-14T01:00:00Z',
            lastAttemptAt: '2026-12-14T01:00:00Z',
          },
        ],
      },
    });
    expect(item).toMatchObject({ id: 'skipped:2026-12-15', badge: 'Skipped', tone: 'warning' });
    expect(item?.detail).toBeTruthy();
  });

  it('warns when the daily or monthly allowance is almost or fully used', () => {
    expect(deriveNotifications({ allowance: allowance(11, 100), now })).toEqual([]);
    expect(deriveNotifications({ allowance: allowance(12, 100), now })[0]).toMatchObject({
      id: 'quota:day:2026-12-16:near',
      title: 'Daily checks almost used',
      detail: '12 of 15 checks used today',
      to: '/app/billing',
    });
    expect(deriveNotifications({ allowance: allowance(15, 100), now })[0]).toMatchObject({
      id: 'quota:day:2026-12-16:full',
      title: 'Daily checks used up',
      tone: 'danger',
    });
    // The monthly notice replaces the daily one when both apply.
    const both = deriveNotifications({ allowance: allowance(15, 450), now });
    expect(both.map((item) => item.id)).toEqual(['quota:month:2026-12:full']);
  });

  it('skips the allowance notice for workspaces without a paid plan', () => {
    const blocked = { ...allowance(15, 450), enabled: false, reason: 'PAID_ACCESS_REQUIRED' };
    expect(deriveNotifications({ allowance: blocked, now })).toEqual([]);
  });

  it('shows paused daily monitoring only for configured settings', () => {
    expect(deriveNotifications({ settings: settings(true) })).toEqual([]);
    expect(deriveNotifications({ settings: settings(false, false) })).toEqual([]);
    const [paused] = deriveNotifications({ settings: settings(false) });
    expect(paused).toMatchObject({ id: 'paused:4', badge: 'Paused', date: null });
  });

  it('ignores responses that lack the expected fields', () => {
    expect(
      deriveNotifications({
        history: {} as GeoRunHistory,
        allowance: {} as GeoAllowance,
        settings: {} as GeoSettings,
      }),
    ).toEqual([]);
  });

  it('puts current conditions before events', () => {
    const items = deriveNotifications({
      history: { runs: [run('a', 'completed', '2026-12-15T09:00:00Z')], dailyOutcomes: [] },
      settings: settings(false),
      allowance: allowance(13, 0),
      now,
    });
    expect(items.map((item) => item.id)).toEqual([
      'paused:4',
      'quota:day:2026-12-16:near',
      'run:a:completed',
    ]);
  });
});

describe('notification read state', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const items = deriveNotifications({
    history: {
      runs: [
        run('a', 'completed', '2026-12-13T09:00:00Z'),
        run('b', 'failed', '2026-12-14T09:00:00Z'),
        run('d', 'running', null, '2026-12-16T02:00:00Z'),
      ],
      dailyOutcomes: [],
    },
  });

  it('counts unread items but never a run that is still in progress', () => {
    expect(unreadCount(items, { read: [], dismissed: [] })).toBe(2);
    expect(unreadCount(items, setRead({ read: [], dismissed: [] }, ['run:b:failed'], true))).toBe(
      1,
    );
  });

  it('marks unread again and dismisses without showing the item', () => {
    let state = setRead({ read: [], dismissed: [] }, ['run:a:completed', 'run:b:failed'], true);
    state = setRead(state, ['run:a:completed'], false);
    expect(state.read).toEqual(['run:b:failed']);
    state = dismissNotification(state, 'run:a:completed');
    expect(visibleNotifications(items, state).map((item) => item.id)).toEqual([
      'run:d:running',
      'run:b:failed',
    ]);
    expect(unreadCount(visibleNotifications(items, state), state)).toBe(0);
  });

  it('keeps state per project in localStorage and ignores damaged values', () => {
    saveNotificationState('p1', { read: ['x'], dismissed: ['y'] });
    expect(readNotificationState('p1')).toEqual({ read: ['x'], dismissed: ['y'] });
    expect(readNotificationState('p2')).toEqual({ read: [], dismissed: [] });
    store.set('citescout:notifications:v1:p3', '{"read":[1,"z"],"dismissed":null}');
    expect(readNotificationState('p3')).toEqual({ read: ['z'], dismissed: [] });
    store.set('citescout:notifications:v1:p4', 'not json');
    expect(readNotificationState('p4')).toEqual({ read: [], dismissed: [] });
  });

  it('limits how many ids it remembers', () => {
    const ids = Array.from({ length: 250 }, (_, index) => `id-${String(index)}`);
    saveNotificationState('p1', { read: ids, dismissed: [] });
    const saved = readNotificationState('p1');
    expect(saved.read).toHaveLength(200);
    expect(saved.read[0]).toBe('id-50');
  });
});

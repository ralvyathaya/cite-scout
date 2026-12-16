import { useState } from 'react';
import {
  Bell,
  CheckCheck,
  CircleAlert,
  CircleCheck,
  CircleDot,
  CirclePause,
  LoaderCircle,
  MailCheck,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { Link } from 'react-router';
import type { GeoAllowance, GeoRunHistory, GeoSettings } from '../../../shared/geo';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';
import { cn } from '../../lib/utils';
import { useResource } from './api';
import {
  deriveNotifications,
  dismissNotification,
  isUnread,
  readNotificationState,
  saveNotificationState,
  setRead,
  unreadCount,
  visibleNotifications,
  type NotificationState,
  type NotificationTone,
} from './workspace-notifications';

// Layout, read state and the unread filter are adapted from the Arc UI notification center
// (uiarc.dev, MIT, (c) 2026 Elia Kuratli), rebuilt on this app's Radix popover and tokens.

const runDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const toneIcon: Record<NotificationTone, { Icon: LucideIcon; className: string }> = {
  success: { Icon: CircleCheck, className: 'text-success' },
  danger: { Icon: CircleAlert, className: 'text-danger' },
  warning: { Icon: TriangleAlert, className: 'text-warning' },
  info: { Icon: LoaderCircle, className: 'animate-spin text-info motion-reduce:animate-none' },
  neutral: { Icon: CirclePause, className: 'text-muted-foreground' },
};
const toneBadge = {
  success: 'success',
  danger: 'destructive',
  warning: 'warning',
  info: 'info',
  neutral: 'secondary',
} as const;
const empty: NotificationState = { read: [], dismissed: [] };

export function WorkspaceNotifications({ projectId }: { projectId?: string }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'all' | 'unread'>('all');
  const [state, setState] = useState(() => (projectId ? readNotificationState(projectId) : empty));
  // Loaded with the shell so the bell can show unread items before it is opened.
  const history = useResource<GeoRunHistory>(
    projectId ? '/geo/runs' : null,
    (data) => Array.isArray(data.runs) && data.runs.some((run) => run.completedAt === null),
  );
  const allowance = useResource<GeoAllowance>(projectId ? '/geo/allowance' : null);
  const settings = useResource<GeoSettings>(projectId ? '/geo/settings' : null);

  const items = visibleNotifications(
    deriveNotifications({
      history: history.data,
      allowance: allowance.data,
      settings: settings.data,
    }),
    state,
  );
  const unread = unreadCount(items, state);
  const shown = view === 'unread' ? items.filter((item) => isUnread(item, state)) : items;

  function update(next: NotificationState) {
    setState(next);
    if (projectId) saveNotificationState(projectId, next);
  }
  function openChange(next: boolean) {
    setOpen(next);
    if (!next) return;
    void history.reload();
    void allowance.reload();
    void settings.reload();
  }

  const status = history.loading && !history.data;
  const failed = !items.length && Boolean(history.error);

  return (
    <Popover open={open} onOpenChange={openChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="relative w-11 text-muted-foreground sm:w-9"
          aria-label={unread ? `Notifications, ${String(unread)} unread` : 'Notifications'}
        >
          <Bell className="size-4" aria-hidden="true" />
          <AnimatePresence initial={false}>
            {unread > 0 && (
              <m.span
                key="count"
                aria-hidden="true"
                initial={{ scale: 0.5, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.5, opacity: 0 }}
                transition={{ type: 'spring', visualDuration: 0.25, bounce: 0.3 }}
                className="absolute top-1 right-1 text-meta grid h-[1.125rem] min-w-[1.125rem] place-items-center rounded-full bg-primary px-1 leading-none font-semibold text-primary-foreground tabular-nums ring-2 ring-background sm:top-0.5 sm:right-0.5"
              >
                {unread > 9 ? '9+' : unread}
              </m.span>
            )}
          </AnimatePresence>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        collisionPadding={12}
        aria-label="Notifications"
        className="workspace-theme flex max-h-[min(32rem,var(--radix-popover-content-available-height))] w-[22rem] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden p-0"
      >
        <div className="flex shrink-0 items-center gap-2 border-b py-2 pr-2 pl-4">
          <h2 className="text-sm font-semibold">Notifications</h2>
          {unread > 0 && (
            <Badge size="sm" variant="info">
              {unread} new
            </Badge>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="ml-auto text-muted-foreground"
            disabled={!unread}
            onClick={() => {
              update(
                setRead(
                  state,
                  items.map((item) => item.id),
                  true,
                ),
              );
            }}
          >
            <CheckCheck aria-hidden="true" />
            Mark all read
          </Button>
        </div>
        <div
          role="group"
          aria-label="Show notifications"
          className="m-2 mb-0 grid shrink-0 grid-cols-2 gap-1 rounded-md bg-surface-subtle p-0.5"
        >
          {(['all', 'unread'] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={view === option}
              onClick={() => {
                setView(option);
              }}
              className="min-h-8 rounded-[5px] text-xs font-medium text-text-secondary transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-xs"
            >
              {option === 'all' ? 'All' : `Unread${unread ? ` (${String(unread)})` : ''}`}
            </button>
          ))}
        </div>
        {status || failed || !shown.length ? (
          <p role="status" className="p-4 text-sm text-muted-foreground">
            {status
              ? 'Loading monitoring activity…'
              : failed
                ? 'Monitoring activity is unavailable.'
                : view === 'unread' && items.length
                  ? 'You are all caught up.'
                  : 'No monitoring activity yet.'}
          </p>
        ) : (
          <ul className="min-h-0 overflow-y-auto overscroll-contain py-1">
            <AnimatePresence initial={false}>
              {shown.map((item) => {
                const fresh = isUnread(item, state);
                const { Icon, className } = toneIcon[item.tone];
                const text = (
                  <>
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <span className={cn('font-medium', fresh ? 'text-foreground' : '')}>
                        {item.title}
                      </span>
                      {item.badge && (
                        <Badge size="sm" variant={toneBadge[item.tone]} dot={item.live}>
                          {item.badge}
                        </Badge>
                      )}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {item.date && (
                        <time dateTime={item.date}>{runDate.format(new Date(item.date))}</time>
                      )}
                      {item.date && item.detail && ' · '}
                      {item.detail}
                    </span>
                    {fresh && <span className="sr-only">Unread</span>}
                  </>
                );
                return (
                  <m.li
                    key={item.id}
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                    className="overflow-hidden"
                  >
                    <div
                      className={cn(
                        'group relative mx-1 flex items-start gap-3 rounded-md px-3 py-2.5 text-sm text-text-secondary transition-colors hover:bg-surface-subtle',
                        fresh && 'bg-info-bg/40',
                      )}
                    >
                      <Icon
                        className={cn('mt-0.5 size-4 shrink-0', className)}
                        aria-hidden="true"
                      />
                      {item.to ? (
                        <Link
                          to={item.to}
                          onClick={() => {
                            update(setRead(state, [item.id], true));
                            setOpen(false);
                          }}
                          className="min-w-0 flex-1 rounded-sm after:absolute after:inset-0 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          {text}
                        </Link>
                      ) : (
                        <div className="min-w-0 flex-1">{text}</div>
                      )}
                      {fresh && (
                        <span
                          aria-hidden="true"
                          className="mt-1.5 size-2 shrink-0 rounded-full bg-primary group-focus-within:hidden group-hover:hidden [@media(hover:none)]:hidden"
                        />
                      )}
                      <div className="relative z-10 -my-1 flex shrink-0 items-center gap-0.5 [@media(hover:hover)]:hidden [@media(hover:hover)]:group-focus-within:flex [@media(hover:hover)]:group-hover:flex">
                        {!item.live && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-8 text-muted-foreground"
                            aria-label={
                              fresh
                                ? `Mark as read: ${item.title}`
                                : `Mark as unread: ${item.title}`
                            }
                            title={fresh ? 'Mark as read' : 'Mark as unread'}
                            onClick={() => {
                              update(setRead(state, [item.id], fresh));
                            }}
                          >
                            {fresh ? (
                              <MailCheck aria-hidden="true" />
                            ) : (
                              <CircleDot aria-hidden="true" />
                            )}
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-8 text-muted-foreground"
                          aria-label={`Dismiss: ${item.title}`}
                          title="Dismiss"
                          onClick={() => {
                            update(dismissNotification(state, item.id));
                          }}
                        >
                          <X aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  </m.li>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

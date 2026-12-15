import { CircleAlert, CircleCheck, CirclePause, Inbox, type LucideIcon } from 'lucide-react';
import type * as React from 'react';
import { Skeleton } from '@/client/components/ui/skeleton';
import { cn } from '@/client/lib/utils';

export type StateBlockVariant = 'empty' | 'loading' | 'paused' | 'error' | 'success';

const icons: Record<Exclude<StateBlockVariant, 'loading'>, { icon: LucideIcon; color: string }> = {
  empty: { icon: Inbox, color: 'text-muted-foreground' },
  paused: { icon: CirclePause, color: 'text-warning' },
  error: { icon: CircleAlert, color: 'text-danger' },
  success: { icon: CircleCheck, color: 'text-success' },
};

export interface StateBlockProps {
  variant: StateBlockVariant;
  /** Required for every variant except loading, where it is announced to screen readers only. */
  title?: React.ReactNode;
  /** One sentence. */
  description?: React.ReactNode;
  /** Caller-supplied action, usually a primary Button. Not shown while loading. */
  primaryAction?: React.ReactNode;
  /** Caller-supplied action, usually a secondary or ghost Button. Not shown while loading. */
  secondaryAction?: React.ReactNode;
  /** Skeleton rows for the loading variant. */
  rows?: number;
  className?: string;
}

function StateBlock({
  variant,
  title,
  description,
  primaryAction,
  secondaryAction,
  rows = 3,
  className,
}: StateBlockProps) {
  if (variant === 'loading') {
    return (
      <div
        role="status"
        aria-busy="true"
        data-slot="state-block"
        data-variant="loading"
        className={cn('flex w-full flex-col gap-2', className)}
      >
        <span className="sr-only">{title ?? 'Loading'}</span>
        {Array.from({ length: Math.max(1, rows) }, (_, index) => (
          <Skeleton key={index} className="h-10 w-full" />
        ))}
      </div>
    );
  }

  const { icon: Icon, color } = icons[variant];
  const hasActions = Boolean(primaryAction ?? secondaryAction);
  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      data-slot="state-block"
      data-variant={variant}
      className={cn('flex flex-col items-center gap-2 px-4 py-10 text-center', className)}
    >
      <Icon aria-hidden="true" className={cn('size-5', color)} strokeWidth={1.75} />
      {title ? <p className="text-section-title text-foreground">{title}</p> : null}
      {description ? <p className="max-w-md text-body text-text-secondary">{description}</p> : null}
      {hasActions ? (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          {primaryAction}
          {secondaryAction}
        </div>
      ) : null}
    </div>
  );
}

export { StateBlock };

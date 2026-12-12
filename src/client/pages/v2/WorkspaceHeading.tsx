import type { ReactNode } from 'react';

export function WorkspaceHeading({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <header className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 max-w-3xl space-y-1.5">
        <h1 className="break-words">{title}</h1>
        {description && (
          <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
        )}
      </div>
      {children}
    </header>
  );
}

export function WorkspaceMetric({
  label,
  value,
  description,
  compact = false,
  accent = false,
}: {
  label: string;
  value: ReactNode;
  description?: string;
  compact?: boolean;
  accent?: boolean;
}) {
  return (
    <div
      className={`min-w-0 rounded-lg border ${compact ? 'p-2.5 sm:p-4' : 'p-4'} ${accent ? 'border-primary/25 bg-primary/5' : 'bg-card'}`}
    >
      <p className={`text-muted-foreground ${compact ? 'text-[11px] sm:text-xs' : 'text-xs'}`}>
        {label}
      </p>
      <p
        className={`mt-1.5 break-words leading-tight font-semibold tabular-nums ${compact ? 'text-lg sm:mt-2 sm:text-[26px]' : 'text-[26px]'}`}
      >
        {value}
      </p>
      {description && (
        <p className={`mt-2 text-xs text-muted-foreground ${compact ? 'hidden sm:block' : ''}`}>
          {description}
        </p>
      )}
    </div>
  );
}

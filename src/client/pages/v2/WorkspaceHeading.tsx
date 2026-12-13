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
    <div className={`min-w-0 bg-card ${compact ? 'p-2.5 sm:px-5 sm:py-3.5' : 'p-4'}`}>
      <p className={`text-muted-foreground ${compact ? 'text-[11px] sm:text-xs' : 'text-xs'}`}>
        {label}
      </p>
      <p
        className={`mt-1 break-words leading-tight font-semibold tracking-tight tabular-nums ${accent ? 'text-primary' : ''} ${compact ? 'text-lg sm:text-2xl' : 'text-2xl'}`}
      >
        {value}
      </p>
      {description && (
        <p className={`mt-1 text-xs text-muted-foreground ${compact ? 'hidden sm:block' : ''}`}>
          {description}
        </p>
      )}
    </div>
  );
}

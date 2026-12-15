import type * as React from 'react';
import { cn } from '@/client/lib/utils';

export type KpiTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

const toneClasses: Record<KpiTone, string> = {
  neutral: 'text-muted-foreground',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  info: 'text-info',
};

export interface KpiProps {
  label: React.ReactNode;
  /** The measured value from existing props. null/undefined/'' renders an em dash. */
  value?: React.ReactNode;
  /** Short reason shown under the em dash when value is missing, e.g. "No scans yet". */
  missingReason?: React.ReactNode;
  /** Change or status next to the value, e.g. "+4 pts" or "Stale". */
  delta?: React.ReactNode;
  deltaTone?: KpiTone;
  footnote?: React.ReactNode;
  className?: string;
}

function isMissing(value: React.ReactNode): boolean {
  return value === null || value === undefined || value === false || value === '';
}

function Kpi({
  label,
  value,
  missingReason,
  delta,
  deltaTone = 'neutral',
  footnote,
  className,
}: KpiProps) {
  const missing = isMissing(value);
  return (
    <div data-slot="kpi" className={cn('flex min-w-0 flex-col gap-1', className)}>
      <dt className="text-meta text-muted-foreground">{label}</dt>
      <dd className="flex flex-col gap-1">
        <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          {missing ? (
            <span data-slot="kpi-value" className="text-kpi text-foreground tabular-nums">
              <span aria-hidden="true">—</span>
              <span className="sr-only">Not available</span>
            </span>
          ) : (
            <span data-slot="kpi-value" className="text-kpi text-foreground tabular-nums">
              {value}
            </span>
          )}
          {!missing && delta !== undefined && delta !== null ? (
            <span
              data-slot="kpi-delta"
              className={cn('text-meta tabular-nums', toneClasses[deltaTone])}
            >
              {delta}
            </span>
          ) : null}
        </span>
        {missing && missingReason ? (
          <span data-slot="kpi-reason" className="text-meta text-muted-foreground">
            {missingReason}
          </span>
        ) : null}
        {footnote ? (
          <span data-slot="kpi-footnote" className="text-meta text-muted-foreground">
            {footnote}
          </span>
        ) : null}
      </dd>
    </div>
  );
}

/** A "value / total" KPI value: the total is shown smaller and muted next to the value. */
function KpiRatio({ value, total }: { value: React.ReactNode; total: React.ReactNode }) {
  return (
    <>
      {value}
      <span className="text-section-title font-normal text-muted-foreground"> / {total}</span>
    </>
  );
}

export interface KpiStripProps extends React.ComponentProps<'dl'> {
  children: React.ReactNode;
}

/** One row of Kpi items split by dividers; two per row under 768px. */
function KpiStrip({ className, children, ...props }: KpiStripProps) {
  return (
    <dl
      data-slot="kpi-strip"
      className={cn(
        'grid grid-cols-2 gap-x-4 gap-y-5 md:flex md:gap-0 md:divide-x md:divide-border md:*:flex-1 md:*:px-5 md:*:first:pl-0 md:*:last:pr-0',
        className,
      )}
      {...props}
    >
      {children}
    </dl>
  );
}

export { Kpi, KpiRatio, KpiStrip };

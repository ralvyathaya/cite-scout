import type { ReactNode } from 'react';
import { PageHeader } from '../../components/app/PageHeader';

export function WorkspaceHeading({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return <PageHeader title={title} description={description} actions={children} />;
}

export function WorkspaceMetric({
  label,
  value,
  description,
  compact = false,
}: {
  label: string;
  value: ReactNode;
  description?: string;
  compact?: boolean;
  /** Kept for callers; KPI values stay neutral in app UI v2. */
  accent?: boolean;
}) {
  return (
    <div className={`min-w-0 ${compact ? 'p-3 sm:px-5 sm:py-4' : 'p-4'}`}>
      <p className="text-meta text-muted-foreground">{label}</p>
      <p
        className={`mt-1 break-words text-foreground tabular-nums ${compact ? 'text-section-title sm:text-kpi' : 'text-kpi'}`}
      >
        {value}
      </p>
      {description && (
        <p className={`mt-1 text-meta text-muted-foreground ${compact ? 'hidden sm:block' : ''}`}>
          {description}
        </p>
      )}
    </div>
  );
}

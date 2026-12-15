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
      <p className="text-meta text-muted-foreground">{label}</p>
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

import { CheckCircle2, Circle, CircleMinus, TriangleAlert } from 'lucide-react';
import type { ObservationInsight } from '@/domain/insights';
import { Badge } from '@/client/components/ui/badge';
import { cn } from '@/client/lib/utils';

export type Classification =
  'displaced' | 'recommended' | 'mentioned' | 'negative' | 'absent' | 'unknown';

function normalize(classification: string | null): Classification {
  if (
    classification === 'displaced' ||
    classification === 'recommended' ||
    classification === 'mentioned' ||
    classification === 'negative' ||
    classification === 'absent'
  ) {
    return classification;
  }
  return 'unknown';
}

const classificationStyles: Record<Classification, string> = {
  displaced: 'border-warning-border bg-warning-bg text-warning',
  recommended: 'border-success-border bg-success-bg text-success',
  mentioned: 'border-border bg-surface-hover text-text-secondary',
  negative: 'border-danger-border bg-danger-bg text-danger',
  absent: 'border-danger-border bg-background text-danger',
  unknown: 'border-border bg-surface-subtle text-muted-foreground',
};

const classificationLabels: Record<Classification, string> = {
  displaced: 'Displaced by Competitor',
  recommended: 'Recommended',
  mentioned: 'Mentioned',
  negative: 'Negative',
  absent: 'Absent',
  unknown: 'Not yet scanned',
};

/** Single source of truth for brand-status presentation across the app. */
export function StatusBadge({
  classification,
  className,
  unknownLabel,
}: {
  classification: string | null;
  className?: string;
  unknownLabel?: string;
}) {
  const key = normalize(classification);
  const Icon =
    key === 'recommended'
      ? CheckCircle2
      : key === 'displaced' || key === 'negative'
        ? TriangleAlert
        : key === 'absent'
          ? CircleMinus
          : Circle;
  return (
    <Badge variant="outline" className={cn(classificationStyles[key], className)}>
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      {key === 'unknown' ? (unknownLabel ?? classificationLabels[key]) : classificationLabels[key]}
    </Badge>
  );
}

export function ObservationSignal({
  insight,
  attemptStatus,
}: {
  insight: ObservationInsight;
  attemptStatus?: string | null;
}) {
  return (
    <div className="space-y-1.5">
      <StatusBadge
        classification={insight.status}
        unknownLabel={
          attemptStatus === 'failed'
            ? 'No successful observation'
            : attemptStatus === 'reserved'
              ? 'Observation pending'
              : undefined
        }
      />
      {insight.explanation && (
        <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
          {insight.explanation}
        </p>
      )}
      {insight.context === 'negative' && (
        <p className="text-xs text-danger">Negative brand context detected</p>
      )}
      {insight.status !== 'unknown' && attemptStatus === 'failed' && (
        <p className="text-xs text-muted-foreground">
          Latest attempt failed; showing the last stored answer.
        </p>
      )}
    </div>
  );
}

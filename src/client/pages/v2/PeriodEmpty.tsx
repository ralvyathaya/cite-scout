import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { StateBlock } from '../../components/app';
import type { GeoEngine, GeoObservationPage } from '../../../shared/geo';
import { useResource } from './api';

const DAY = 86_400_000;
// Views and reports accept 7, 14 or 30 days; the server rejects longer periods.
const longestPeriod = 30;
const formatUtc = new Intl.DateTimeFormat('en', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});

/**
 * Empty state for a period with no saved answers. It reads the newest saved answer for the same
 * engine and prompt without a period, so it can tell "nothing saved yet" apart from "only older
 * answers". It never starts a check and never counts the older answer in the current view.
 */
export function PeriodEmpty({
  days,
  engine,
  promptId,
  path,
  className,
  nextStep,
}: {
  days: string;
  engine?: GeoEngine;
  promptId?: string;
  /** Page the "last 30 days" link opens, such as `/app/report`. */
  path: string;
  className?: string;
  /** Shown when nothing was ever saved for this scope. */
  nextStep?: ReactNode;
}) {
  const scope = new URLSearchParams();
  if (engine) scope.set('engine', engine);
  if (promptId) scope.set('promptId', promptId);
  const latest = useResource<GeoObservationPage>('/geo/observations?' + scope.toString());
  const [now] = useState(() => Date.now());
  const newest = latest.data?.observations[0];
  const limit = `Views cover at most the last ${String(longestPeriod)} days.`;
  if (latest.loading)
    return <StateBlock variant="loading" title="Checking older saved answers…" rows={1} />;
  if (!newest)
    return (
      <StateBlock
        variant="empty"
        className={className}
        title={latest.error ? `No saved answers in the last ${days} days` : 'No saved answers yet'}
        description={
          latest.error
            ? `${limit} Older answers could not be checked.`
            : 'No check has saved an answer for this scope. Run a check from Overview or Prompts.'
        }
        primaryAction={latest.error ? undefined : nextStep}
      />
    );
  const capturedAt = Date.parse(newest.capturedAt);
  const widen = Number(days) < longestPeriod && now - capturedAt <= longestPeriod * DAY;
  const wider = new URLSearchParams(scope);
  wider.set('days', String(longestPeriod));
  return (
    <StateBlock
      variant="empty"
      className={className}
      title={`No saved answers in the last ${days} days`}
      description={
        <>
          The latest saved answer for this scope is from{' '}
          <time dateTime={newest.capturedAt}>{formatUtc.format(capturedAt)} UTC</time>. {limit}{' '}
          Older answers are not counted in this period.
        </>
      }
      primaryAction={
        widen ? (
          <Link className="workspace-text-action text-sm" to={path + '?' + wider.toString()}>
            Show the last {longestPeriod} days
          </Link>
        ) : (
          <Link
            className="workspace-text-action text-sm"
            to={'/app/observations/' + encodeURIComponent(newest.id)}
          >
            Open the latest saved answer
          </Link>
        )
      }
    />
  );
}

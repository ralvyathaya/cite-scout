import { useId, useRef, useState } from 'react';
import { ArrowRight, CircleHelp } from 'lucide-react';
import { Link, useNavigate, useOutletContext } from 'react-router';
import { Button } from '../../components/ui/button';
import { WorkspaceModal } from './WorkspaceControls';
import { api } from './api';
import { useTrialStatus, trialRunPath, trialSummary } from './geo-trial';
import type { GeoTrial } from '../../../shared/geo-trial';
import type { WorkspaceContext } from './Workspace';

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function TrialStatus({
  variant = 'overview',
  trial,
}: {
  variant?: 'overview' | 'billing';
  trial?: ReturnType<typeof useTrialStatus>;
}) {
  const { data, reload } = useOutletContext<WorkspaceContext>();
  const ownResource = useTrialStatus(!trial && Boolean(data.project));
  const resource = trial ?? ownResource;
  const [mutation, setMutation] = useState<'start' | 'stop' | null>(null);
  const [message, setMessage] = useState('');
  const [stopOpen, setStopOpen] = useState(false);
  const inFlight = useRef(false);
  const navigate = useNavigate();
  const titleId = useId();
  const status = resource.data;
  if (
    !status?.state ||
    (!['eligible', 'active', 'expired', 'stopped'].includes(status.state) &&
      !['capacity', 'paused', 'unverified'].includes(status.reason ?? ''))
  )
    return null;

  const available = status.state === 'eligible';
  const active = status.state === 'active';
  const ended = status.state === 'expired' || status.state === 'stopped';
  const run = status.followUpRunId ?? status.baselineRunId;
  const title = available
    ? 'Start your 7-day trial'
    : active
      ? 'Your ChatGPT Search trial'
      : ended
        ? 'Your ChatGPT Search trial ended'
        : 'ChatGPT Search trial';

  async function change(action: 'start' | 'stop') {
    if (inFlight.current) return;
    inFlight.current = true;
    setMessage('');
    setMutation(action);
    try {
      const updated = await api<GeoTrial>(`/geo/trial/${action}`, {});
      await Promise.all([resource.reload(), reload()]);
      if (action === 'stop') setStopOpen(false);
      if (action === 'start' && updated.state === 'active')
        await navigate(trialRunPath(updated.baselineRunId));
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Could not update your trial. Try again.',
      );
    } finally {
      inFlight.current = false;
      setMutation(null);
    }
  }

  return (
    <section
      aria-labelledby={titleId}
      className="min-w-0 rounded-xl border bg-card px-4 py-4 sm:px-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <h2 id={titleId} className="text-base font-semibold leading-snug">
            {title}
          </h2>
          {available && <p className="max-w-2xl text-sm text-muted-foreground">{trialSummary}</p>}
          {active && (
            <div className="space-y-1 text-sm text-muted-foreground">
              <p>
                <strong className="font-medium text-foreground tabular-nums">
                  {status.checksUsed} of {status.checksLimit}
                </strong>{' '}
                checks used
                {status.expiresAt && (
                  <>
                    {' '}
                    · Ends{' '}
                    <time dateTime={status.expiresAt}>
                      {dateTime.format(new Date(status.expiresAt))}
                    </time>
                  </>
                )}
              </p>
              {status.reason === 'paused' ? (
                <p>New checks are paused. You can still open saved answers.</p>
              ) : status.followUpAt && !status.followUpRunId ? (
                <p>
                  Follow-up scheduled for{' '}
                  <time dateTime={status.followUpAt}>
                    {dateTime.format(new Date(status.followUpAt))}
                  </time>
                  .
                </p>
              ) : status.followUpState === 'unavailable' ? (
                <p>A follow-up could not be scheduled for these checks.</p>
              ) : null}
            </div>
          )}
          {ended && (
            <p className="text-sm text-muted-foreground">
              Your saved answers and reports are still available.
            </p>
          )}
          {variant === 'billing' && (ended || active) && (
            <p className="text-xs text-muted-foreground">
              This trial uses ChatGPT Search. See the engines listed on each plan before choosing a
              subscription.
            </p>
          )}
          {!available && !active && !ended && (
            <p role="status" className="text-sm text-muted-foreground">
              {status.reason === 'capacity'
                ? 'Today’s trial places are filled. Check again tomorrow.'
                : status.reason === 'unverified'
                  ? 'Verify your email to start a trial.'
                  : 'New trial checks are currently paused.'}
            </p>
          )}
        </div>
        {available && (
          <Button disabled={mutation !== null} onClick={() => void change('start')}>
            {mutation === 'start' ? 'Starting trial…' : 'Start free trial'}
            <ArrowRight aria-hidden />
          </Button>
        )}
        {run && (
          <Button variant="outline" asChild>
            <Link to={trialRunPath(run)}>
              {status.followUpRunId ? 'View follow-up' : 'View first check'}
            </Link>
          </Button>
        )}
        {ended && variant === 'billing' && (
          <Button variant="outline" asChild>
            <Link to="/app/overview">Open Overview</Link>
          </Button>
        )}
      </div>
      {active && variant === 'billing' && (
        <div className="mt-3">
          <WorkspaceModal
            title="End your trial?"
            description="Pending checks may stop. Saved answers and reports will still be available, and this trial cannot be restarted."
            open={stopOpen}
            onOpenChange={setStopOpen}
            trigger={
              <Button variant="ghost" size="sm">
                <CircleHelp aria-hidden /> End trial
              </Button>
            }
            footer={
              <>
                <Button
                  variant="outline"
                  onClick={() => {
                    setStopOpen(false);
                  }}
                  disabled={mutation !== null}
                >
                  Keep trial
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => void change('stop')}
                  disabled={mutation !== null}
                >
                  {mutation === 'stop' ? 'Ending trial…' : 'End trial'}
                </Button>
              </>
            }
          >
            {message && (
              <p role="alert" className="text-sm text-destructive">
                {message}
              </p>
            )}
          </WorkspaceModal>
        </div>
      )}
      {message && !stopOpen && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {message}
        </p>
      )}
    </section>
  );
}

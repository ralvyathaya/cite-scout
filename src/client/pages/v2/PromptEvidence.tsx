import { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '../../components/ui/button';
import { EngineIcon } from '../../components/EngineIcon';
import { StateBlock } from '../../components/app';
import { summarizeVisibility, type ReportTrends } from '../../lib/executive-report';
import { geoSurfaces, type GeoObservation, type GeoObservationPage } from '../../../shared/geo';
import { AnswerEvidence } from './GeoWorkspace';
import { WorkspaceMetric } from './WorkspaceHeading';
import { useResource } from './api';

const captureLabels = {
  complete: 'Complete',
  partial: 'Partial',
  no_feature: 'No AI feature',
};

export function PromptEvidence({ promptId, returnTo }: { promptId: string; returnTo: string }) {
  const scope = 'days=30&promptId=' + encodeURIComponent(promptId);
  const trends = useResource<ReportTrends>('/geo/trends?' + scope);
  const answers = useResource<GeoObservationPage>('/geo/observations?' + scope);
  const [selected, setSelected] = useState<GeoObservation | null>(null);
  const answerHeading = useRef<HTMLHeadingElement>(null);
  const answersHeading = useRef<HTMLHeadingElement>(null);
  const metrics = summarizeVisibility(trends.data?.samples ?? []);
  const days = new Map<string, { count: number; total: number }>();
  for (const sample of trends.data?.samples ?? []) {
    if (sample.metric !== 'mention') continue;
    const point = days.get(sample.day) ?? { count: 0, total: 0 };
    point.count += sample.value;
    point.total++;
    days.set(sample.day, point);
  }

  if (selected) {
    const path = '/app/observations/' + encodeURIComponent(selected.id) + '?' + scope;
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap justify-between gap-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setSelected(null);
              requestAnimationFrame(() => answersHeading.current?.focus());
            }}
          >
            <ArrowLeft aria-hidden /> Back to prompt
          </Button>
          <Link to={path} state={{ returnTo }} className="workspace-text-action text-sm">
            Open full answer <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
        <h3 ref={answerHeading} tabIndex={-1} className="sr-only">
          Selected answer
        </h3>
        <AnswerEvidence observation={selected} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section aria-label="Prompt visibility over the last 30 days" className="space-y-3">
        <h3 className="text-sm">Visibility · Last 30 days</h3>
        {trends.loading ? (
          <p role="status" className="text-sm text-muted-foreground">
            Loading trends…
          </p>
        ) : trends.error ? (
          <p role="alert" className="text-sm text-muted-foreground">
            Trends are unavailable.
          </p>
        ) : (
          <div className="workspace-metrics grid grid-cols-1 min-[440px]:grid-cols-3">
            {metrics.map(({ metric, label, count, eligible }) => (
              <WorkspaceMetric
                key={metric}
                label={label}
                value={eligible ? String(count) + ' / ' + String(eligible) : '—'}
                description={eligible ? 'Eligible daily samples' : 'No eligible samples'}
                compact
              />
            ))}
          </div>
        )}
        {days.size > 0 && (
          <div className="rounded-lg border p-3">
            <h4 className="mb-2 text-sm font-medium">Brand mentions by sample date</h4>
            <ul className="max-h-44 space-y-2 overflow-y-auto">
              {[...days]
                .sort(([left], [right]) => right.localeCompare(left))
                .map(([day, sample]) => (
                  <li
                    key={day}
                    className="grid grid-cols-[auto_1fr_auto] items-center gap-3 text-xs"
                  >
                    <time dateTime={day}>{day}</time>
                    <progress
                      className="h-2 w-full accent-primary"
                      aria-label={'Brand mentions on ' + day}
                      value={sample.count}
                      max={sample.total}
                    />
                    <span className="tabular-nums">
                      {sample.count}/{sample.total}
                    </span>
                  </li>
                ))}
            </ul>
          </div>
        )}
      </section>
      <section aria-label="Recent saved answers" className="space-y-2 border-t pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 ref={answersHeading} tabIndex={-1} className="text-sm">
            Recent saved answers
          </h3>
          <Link to={'/app/observations?' + scope} className="workspace-text-action text-sm">
            All answers <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
        {answers.loading ? (
          <p role="status" className="text-sm text-muted-foreground">
            Loading answers…
          </p>
        ) : answers.error ? (
          <p role="alert" className="text-sm text-muted-foreground">
            Saved answers are unavailable.
          </p>
        ) : answers.data?.observations.length ? (
          <ul className="divide-y">
            {answers.data.observations.slice(0, 8).map((answer) => (
              <li key={answer.id}>
                <button
                  type="button"
                  className="flex min-h-12 w-full items-center gap-2 rounded-md px-2 py-2 text-left hover:bg-muted"
                  onClick={() => {
                    setSelected(answer);
                    requestAnimationFrame(() => answerHeading.current?.focus());
                  }}
                >
                  <EngineIcon engine={answer.engine} tile />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">
                      {geoSurfaces[answer.engine].label}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      <time dateTime={answer.capturedAt}>
                        {new Date(answer.capturedAt).toLocaleString()}
                      </time>
                      {' · '}
                      {captureLabels[answer.capture.quality]}
                    </span>
                  </span>
                  <ArrowRight className="size-4 shrink-0" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <StateBlock
            variant="empty"
            title="No saved answers for this prompt yet"
            description="Answers show here after the next monitoring check."
            className="py-6"
            primaryAction={
              <Button asChild variant="outline" size="sm">
                <Link to="/app/overview">Go to Overview</Link>
              </Button>
            }
          />
        )}
      </section>
    </div>
  );
}

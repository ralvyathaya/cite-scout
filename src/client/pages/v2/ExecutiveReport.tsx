import { ArrowLeft, Download, Printer, RotateCcw } from 'lucide-react';
import { Link, useOutletContext, useSearchParams } from 'react-router';
import { BrandLogo } from '../../components/BrandLogo';
import { BrandAvatar } from '../../components/brand-icons';
import { Button } from '../../components/ui/button';
import { geoEngineSchema, geoSurfaces, type GeoObservationPage } from '../../../shared/geo';
import type { GeoAnalysis } from '../../../shared/geo-analysis';
import type { GeoAction, GeoSourceOpportunity } from '../../../shared/geo-actions';
import { answerQuery } from '../../lib/answer-navigation';
import {
  executiveReportCsv,
  reportActions,
  reportCompetitors,
  summarizeVisibility,
  type ReportTrends,
} from '../../lib/executive-report';
import { downloadCsv } from '../../lib/trend-report';
import { useResource } from './api';
import { fixtureMode } from './geo-fixture-mode';
import { WorkspaceHeading } from './WorkspaceHeading';
import { Kpi, KpiRatio, KpiStrip, StateBlock } from '../../components/app';
import type { WorkspaceContext } from './Workspace';
import { useGuideMilestone } from './workspace-guide';
import { actionSummary } from './action-copy';
import { PeriodEmpty } from './PeriodEmpty';
import './executive-report.css';

const formatUtc = new Intl.DateTimeFormat('en', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});
const section = 'report-section min-w-0';
const muted = 'text-body text-text-secondary';
const proofLink = 'text-body font-medium text-primary underline-offset-4 hover:underline';
const heading = 'text-section-title text-foreground';
const priorities = { 1: 'High', 2: 'Medium', 3: 'Low' };

export function ExecutiveReport() {
  const {
    data: { project },
  } = useOutletContext<WorkspaceContext>();
  const [params] = useSearchParams();
  const scope = new URLSearchParams(answerQuery(params));
  scope.delete('cursor');
  const days = scope.get('days') ?? '7';
  scope.set('days', days);
  const engine = geoEngineSchema.safeParse(scope.get('engine')).data;
  const promptId = scope.get('promptId') ?? undefined;
  const query = scope.toString();
  const trends = useResource<ReportTrends>('/geo/trends?' + query);
  const latest = useResource<GeoObservationPage>('/geo/observations?' + query);
  const sources = useResource<GeoSourceOpportunity[]>('/geo/sources?' + query);
  const actions = useResource<GeoAction[]>('/geo/actions');
  const analyses = useResource<GeoAnalysis[]>('/geo/analyses');
  const metrics = summarizeVisibility(trends.data?.samples ?? []);
  const asOf = Date.parse(trends.data?.asOf ?? '');
  const from = asOf - Number(days) * 86_400_000;
  const validPeriod = Number.isFinite(asOf);
  const tasks = reportActions(actions.error ? [] : (actions.data ?? []), {
    from,
    to: asOf,
    engine,
    promptId,
  });
  const comparisons = reportCompetitors(
    trends.data?.samples ?? [],
    analyses.error ? [] : (analyses.data ?? []),
  );
  const competitors = [...(project?.competitors ?? [])]
    .flatMap(({ id, name, canonicalDomain }) => {
      const result = comparisons.competitors.get(id);
      return result ? [{ id, name, canonicalDomain, result }] : [];
    })
    .sort((a, b) => b.result.recommended - a.result.recommended || a.name.localeCompare(b.name));
  const referenced = (sources.error ? [] : (sources.data ?? []))
    .filter((source) => source.answerReferences > 0)
    .sort((a, b) => b.answerReferences - a.answerReferences || a.domain.localeCompare(b.domain))
    .slice(0, 3);
  const newest = latest.error
    ? undefined
    : latest.data?.observations.find(({ capturedAt }) => {
        const timestamp = Date.parse(capturedAt);
        return timestamp >= from && timestamp <= asOf;
      });
  const brand = project?.brandName ?? 'Workspace';
  const prompt = project?.questions.find(({ id }) => id === promptId)?.text;
  const simulated = fixtureMode().enabled;
  const pending =
    trends.loading || latest.loading || sources.loading || actions.loading || analyses.loading;
  const incomplete = latest.error ?? sources.error ?? actions.error ?? analyses.error;
  const canExport = Boolean(validPeriod && trends.data?.captures && !trends.error);
  const hasAnswerData =
    metrics.some((metric) => metric.eligible > 0) ||
    latest.data?.observations.some(({ capturedAt, capture }) => {
      const timestamp = Date.parse(capturedAt);
      return timestamp >= from && timestamp <= asOf && Boolean(capture.answerText.trim());
    });
  useGuideMilestone(
    project && !simulated && canExport && !pending && !incomplete && hasAnswerData ? 5 : null,
  );
  const visibility = metrics[0];
  const reportPath = '/app/report?' + query;
  const answerPath = (id: string) => '/app/observations/' + encodeURIComponent(id) + '?' + query;
  const answerOrigin = { returnTo: reportPath };
  function reload() {
    void trends.reload();
    void latest.reload();
    void sources.reload();
    void actions.reload();
    void analyses.reload();
  }
  function exportCsv() {
    if (!canExport || !trends.data || !metrics.some(({ eligible }) => eligible)) return;
    downloadCsv(
      'citescout-visibility-report.csv',
      executiveReportCsv({
        brand,
        days,
        from: new Date(from).toISOString(),
        trends: trends.data,
        origin: location.origin,
        engine,
        simulated,
      }),
    );
  }
  return (
    <article aria-label="Executive report" className="executive-report space-y-4">
      <div className="report-controls flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="ghost">
          <Link to={'/app/overview?' + query}>
            <ArrowLeft aria-hidden />
            Back to Overview
          </Link>
        </Button>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={exportCsv}
            disabled={!canExport || !metrics.some(({ eligible }) => eligible)}
          >
            <Download aria-hidden /> Export CSV
          </Button>
          <Button
            type="button"
            onClick={() => {
              window.print();
            }}
            disabled={!canExport || pending}
          >
            <Printer aria-hidden /> Print / Save PDF
          </Button>
        </div>
      </div>
      <header className="report-cover">
        <div className="report-cover-heading">
          <div className="min-w-0">
            <WorkspaceHeading title="AI visibility report" />
            <div className="mt-3 flex min-w-0 items-center gap-2.5">
              {project && (
                <BrandAvatar name={brand} domain={project.canonicalDomain} entityId={project.id} />
              )}
              <div className="min-w-0">
                <p className="break-words text-base font-semibold">{brand}</p>
                {project?.canonicalDomain && (
                  <p className={muted + ' break-words'}>{project.canonicalDomain}</p>
                )}
              </div>
            </div>
          </div>
          <BrandLogo className="report-brand shrink-0" />
        </div>
        {simulated && (
          <p className="mt-3 text-xs font-medium text-muted-foreground">
            Sample report · simulated results
          </p>
        )}
        <dl className="report-cover-meta">
          <div>
            <dt className="text-meta text-muted-foreground">Period</dt>
            <dd className="text-body text-foreground">Last {days} days</dd>
          </div>
          <div>
            <dt className="text-meta text-muted-foreground">Engines</dt>
            <dd className="text-body text-foreground">
              {engine ? geoSurfaces[engine].label : 'All captured engines'}
            </dd>
          </div>
          <div>
            <dt className="text-meta text-muted-foreground">Report as of</dt>
            <dd className="text-body text-foreground">
              {validPeriod ? (
                <time dateTime={trends.data?.asOf}>{formatUtc.format(asOf)} UTC</time>
              ) : (
                'Unavailable'
              )}
            </dd>
          </div>
          {promptId && (
            <div className="sm:col-span-full">
              <dt className="text-meta text-muted-foreground">Prompt</dt>
              <dd className="break-words text-body text-foreground">
                {prompt ?? 'Selected prompt'}
              </dd>
            </div>
          )}
        </dl>
      </header>
      {trends.loading && <StateBlock variant="loading" title="Loading scoped report…" />}
      {(trends.error ?? incomplete) && (
        <div
          role="status"
          className={section + ' flex flex-wrap items-center justify-between gap-3'}
        >
          <p className={muted}>
            {trends.error
              ? 'Visibility data could not be loaded.'
              : 'Some supporting data could not be loaded. Affected sections are marked below.'}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={reload}
            className="report-controls"
          >
            <RotateCcw aria-hidden />
            Retry
          </Button>
        </div>
      )}
      {!trends.error && trends.data && (
        <>
          <section
            className={section + ' report-summary space-y-3'}
            aria-labelledby="report-summary"
          >
            <h2 id="report-summary" className={heading}>
              Executive summary
            </h2>
            {!trends.data.captures ? (
              <PeriodEmpty
                days={days}
                engine={engine}
                promptId={promptId}
                path="/app/report"
                className="py-6"
                nextStep={
                  <Button asChild variant="outline" className="report-controls">
                    <Link to={'/app/overview?' + query}>Review monitoring</Link>
                  </Button>
                }
              />
            ) : (
              <>
                {visibility?.eligible ? (
                  <p className="report-summary-lead">
                    Your brand was mentioned in{' '}
                    <strong className="font-medium text-foreground">
                      {visibility.count} of {visibility.eligible}
                    </strong>{' '}
                    eligible daily samples.
                  </p>
                ) : (
                  <p className="report-summary-lead">
                    Saved answers are available. There are no eligible daily samples for brand
                    mentions in this scope yet.
                  </p>
                )}
                <p className={muted}>
                  {trends.data.captures} saved answers · {trends.data.classifiedCaptures} usable
                  classifications.{' '}
                  {newest && (
                    <>
                      Latest capture{' '}
                      <time dateTime={newest.capturedAt}>
                        {formatUtc.format(Date.parse(newest.capturedAt))} UTC
                      </time>
                      .
                    </>
                  )}
                </p>
                {newest && (
                  <Link className={proofLink} to={answerPath(newest.id)} state={answerOrigin}>
                    Open latest saved answer
                  </Link>
                )}
                <KpiStrip className="report-metrics border-t pt-4">
                  {metrics.map(({ metric, label, count, eligible }) => (
                    <Kpi
                      key={metric}
                      label={label}
                      value={eligible ? <KpiRatio value={count} total={eligible} /> : null}
                      footnote={eligible ? 'Eligible daily samples' : undefined}
                      missingReason="No eligible samples"
                    />
                  ))}
                  <Kpi
                    label="Opportunities"
                    value={actions.error || actions.loading ? null : tasks.length}
                    footnote="Open tasks with scoped evidence"
                  />
                </KpiStrip>
              </>
            )}
          </section>
          {trends.data.captures > 0 && (
            <>
              <div className="grid gap-4 lg:grid-cols-2">
                <section className={section + ' space-y-2'} aria-labelledby="report-competitors">
                  <h2 id="report-competitors" className={heading}>
                    Competitor recommendations
                  </h2>
                  {analyses.loading ? (
                    <p role="status" className={muted}>
                      Loading comparisons…
                    </p>
                  ) : analyses.error ? (
                    <p className={muted}>Competitor comparisons are unavailable.</p>
                  ) : !competitors.length ? (
                    <p className={muted}>
                      No comparable recommendations for tracked competitors in the available
                      analyses.
                    </p>
                  ) : (
                    <ul className="divide-y">
                      {competitors.map(({ id, name, canonicalDomain, result }) => (
                        <li
                          key={id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2"
                        >
                          <div className="flex min-w-0 items-start gap-2.5">
                            <BrandAvatar name={name} domain={canonicalDomain} entityId={id} />
                            <div className="min-w-0">
                              <p className="break-words font-medium">{name}</p>
                              <p className={muted}>
                                {result.recommended} of {result.eligible} answers recommend {name}
                                {'.'} {result.brandRecommended} of the same answers recommend your
                                brand.
                              </p>
                            </div>
                          </div>
                          <Link
                            className={proofLink}
                            to={answerPath(result.evidenceId)}
                            state={answerOrigin}
                          >
                            View answer
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                  {!analyses.loading &&
                    !analyses.error &&
                    comparisons.coverage < comparisons.expected && (
                      <p className={muted}>
                        Comparisons cover {comparisons.coverage} of {comparisons.expected}{' '}
                        recommendation samples. Some older analyses may be outside the available
                        history.
                      </p>
                    )}
                </section>
                <section className={section + ' space-y-2'} aria-labelledby="report-sources">
                  <h2 id="report-sources" className={heading}>
                    Referenced sources
                  </h2>
                  {sources.loading ? (
                    <p role="status" className={muted}>
                      Loading sources…
                    </p>
                  ) : sources.error ? (
                    <p className={muted}>Source references are unavailable.</p>
                  ) : !referenced.length ? (
                    <p className={muted}>No answer references were found in this scope.</p>
                  ) : (
                    <ul className="divide-y">
                      {referenced.map((source) => {
                        const sourceScope = new URLSearchParams(scope);
                        sourceScope.set('q', source.url);
                        return (
                          <li key={source.url} className="py-2">
                            <Link
                              className={proofLink + ' block break-words'}
                              to={'/app/sources?' + sourceScope.toString()}
                            >
                              {source.title ?? source.domain}
                            </Link>
                            <p className={muted}>
                              {source.domain} · Referenced in {source.answerReferences}{' '}
                              {source.answerReferences === 1 ? 'answer' : 'answers'}
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </div>
              <section className={section + ' space-y-2'} aria-labelledby="report-actions">
                <h2 id="report-actions" className={heading}>
                  Priority actions
                </h2>
                {actions.loading ? (
                  <p role="status" className={muted}>
                    Loading recommendations…
                  </p>
                ) : actions.error ? (
                  <p className={muted}>Playbook actions are unavailable.</p>
                ) : !tasks.length ? (
                  <p className={muted}>
                    No open Playbook actions with evidence in the selected scope.
                  </p>
                ) : (
                  <ol className="divide-y">
                    {tasks.slice(0, 3).map(({ action, evidence }) => (
                      <li key={action.id} className="space-y-1.5 py-3">
                        <p>
                          <Link
                            className={proofLink}
                            to={'/app/playbook/' + encodeURIComponent(action.id)}
                          >
                            {action.title}
                          </Link>
                        </p>
                        <p className={muted}>
                          {priorities[action.priority]} priority · {actionSummary(action.reason)}
                        </p>
                        <Link
                          className={proofLink}
                          to={answerPath(evidence.observationId)}
                          state={answerOrigin}
                        >
                          Review supporting answer
                        </Link>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </>
          )}
          <footer className={section + ' space-y-2'} aria-labelledby="report-method">
            <h2 id="report-method" className={heading}>
              Method and limitations
            </h2>
            {validPeriod && (
              <p className={muted}>
                {formatUtc.format(from)} UTC to {formatUtc.format(asOf)} UTC.
              </p>
            )}
            <p className={muted}>{trends.data.method}</p>
            <p className={muted}>
              Website references count answers with a reference to the brand domain. Search results
              alone do not count. Small samples describe the saved answers and do not establish a
              ranking or the effect of a change. Evidence links require workspace access.
            </p>
          </footer>
        </>
      )}
    </article>
  );
}

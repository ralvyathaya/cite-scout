import { useState } from 'react';
import { ArrowRight, CheckCircle2, FileSearch, RefreshCw } from 'lucide-react';
import { Link, Navigate, useOutletContext, useSearchParams } from 'react-router';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Kpi, KpiRatio, KpiStrip, StateBlock } from '../../components/app';
import { api, useResource } from './api';
import { RunProgress, type WorkspaceContext } from './Workspace';
import type { V2ObservationPayload, V2QuestionsPayload } from '../../../shared/v2';
import type { GeoSettings } from '../../../shared/geo';
import { GeoOverview } from './GeoWorkspace';
import { WorkspaceHeading } from './WorkspaceHeading';
import { usesLegacyMonitoring } from '../../lib/monitoring-activity';
import { notify } from '../../lib/notify';

const box = 'min-w-0 rounded-lg border bg-card p-4 sm:p-5';
const time = (at: string | null) =>
  at
    ? new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    : 'No saved check';

export function V2Overview() {
  const { data } = useOutletContext<WorkspaceContext>();
  const settings = useResource<GeoSettings>('/geo/settings');
  if (settings.loading)
    return <StateBlock variant="loading" title="Loading monitoring configuration…" />;
  return !usesLegacyMonitoring(data, settings.data?.configured) ? (
    <GeoOverview monitoringSettings={settings} />
  ) : (
    <>
      {settings.error && (
        <p role="alert" className="text-sm text-destructive">
          {settings.error.message}
        </p>
      )}
      <LegacyOverview configurationAvailable={!settings.error} />
    </>
  );
}

function LegacyOverview({ configurationAvailable }: { configurationAvailable: boolean }) {
  const context = useOutletContext<WorkspaceContext>();
  const { data } = context;
  const rows = useResource<V2QuestionsPayload>(data.project ? '/questions' : null, true);
  const [selected, setSelected] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const [busy, setBusy] = useState(false);
  const questions = rows.data?.questions.filter((q) => q.enabled && !q.archivedAt) ?? [];
  const selectedRow =
    questions.find((q) => q.id === selected) ?? questions.find((q) => q.latest) ?? questions[0];
  const proof = useResource<V2ObservationPayload>(
    selectedRow?.latest ? `/observations/${selectedRow.latest.id}` : null,
  );
  if (!data.project) return <Navigate to="/app/onboarding" replace />;
  const summary = rows.data?.summary;
  let reason: string | null = null;
  if (!configurationAvailable)
    reason = 'Monitoring configuration is unavailable. Reload before starting a paid check.';
  else if (!data.scansEnabled) reason = 'Monitoring is paused. Saved answers remain available.';
  else if (!data.canScan && data.trial?.state !== 'eligible') {
    reason =
      data.trial?.state === 'waiting'
        ? 'Your trial follow-up is scheduled automatically.'
        : 'Monitoring access is inactive. Review your plan in Settings.';
  } else if (data.usage.today >= data.usage.dailyLimit) reason = 'Daily observation limit reached.';
  else if (data.usage.month >= data.usage.monthlyLimit)
    reason = 'Monthly observation limit reached.';
  else if (questions.length === 0) reason = 'Add an active prompt before monitoring.';
  const runId = params.get('run') ?? sessionStorage.getItem('citescout-run');
  const observation = proof.data?.observation;
  const excerpt =
    observation?.capture?.textParts[0]?.text ??
    observation?.capture?.text ??
    observation?.legacyText;
  const inspect = questions.filter((q) => q.needsAttention || q.delta?.changed);
  async function start() {
    setBusy(true);
    try {
      const result = await api<{ runId: string }>('/scans', {
        mode: data.canScan ? 'today' : 'baseline',
      });
      sessionStorage.setItem('citescout-run', result.runId);
      setParams({ run: result.runId });
      notify('info', 'Monitoring check requested');
      await Promise.all([rows.reload(), context.reload()]);
    } catch (e) {
      notify('error', 'Could not start monitoring', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <WorkspaceHeading title="Overview" />
        <div className="max-w-sm space-y-2">
          <Button
            onClick={() => void start()}
            disabled={busy || rows.loading || Boolean(reason)}
            aria-describedby="monitor-status"
          >
            <RefreshCw className={`size-4 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
            {busy ? 'Requesting check…' : 'Monitor Prompts'}
          </Button>
          <p id="monitor-status" className="text-meta text-muted-foreground">
            {reason ??
              (data.canScan
                ? 'Perplexity · daily checks within your usage allowance.'
                : 'Start your 14-day Perplexity pilot. This is your one free trial.')}
          </p>
        </div>
      </div>
      {rows.error && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-danger-border bg-danger-bg px-3 py-2 text-body text-danger">
          <p role="alert">{rows.error.message}</p>
          <Button variant="outline" size="sm" onClick={() => void rows.reload()}>
            Retry saved answers
          </Button>
        </div>
      )}
      {runId && <RunProgress id={runId} />}
      <div className="flex flex-wrap items-center justify-between gap-2 text-meta text-muted-foreground">
        <span>Latest saved check per active prompt · Perplexity Agent API</span>
        <span>Last capture: {time(summary?.to ?? null)}</span>
      </div>
      {rows.loading ? (
        <StateBlock variant="loading" title="Loading your observations…" rows={2} />
      ) : (
        <KpiStrip>
          <Kpi
            label="Brand match"
            value={
              summary?.available
                ? `${String(Math.round((summary.brandMatched / summary.available) * 100))}%`
                : null
            }
            footnote={
              summary
                ? `${String(summary.brandMatched)} of ${String(summary.available)} available answers`
                : 'Answer summary unavailable'
            }
          />
          <Kpi
            label="Answer coverage"
            value={summary ? <KpiRatio value={summary.available} total={summary.tracked} /> : null}
            footnote="Active prompts with a saved answer"
          />
          <Kpi
            label="Comparable changes"
            value={summary ? <KpiRatio value={summary.changed} total={summary.comparable} /> : null}
            footnote="Changes among comparable prompt pairs"
          />
          <Kpi
            label="Observation allowance"
            value={<KpiRatio value={data.usage.month} total={data.usage.monthlyLimit} />}
            footnote={`This month · ${String(data.usage.today)} / ${String(data.usage.dailyLimit)} today`}
          />
        </KpiStrip>
      )}
      <div className="grid gap-4">
        <section
          className="min-w-0 overflow-hidden rounded-lg border bg-card"
          aria-labelledby="legacy-priority-title"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5">
            <h2 id="legacy-priority-title" className="text-section-title text-foreground">
              Changes worth investigating
            </h2>
            <Link to="/app/questions" className="text-meta text-primary hover:underline">
              All prompts →
            </Link>
          </div>
          <table
            className="overview-priority-table w-full table-fixed text-left text-sm"
            aria-labelledby="legacy-priority-title"
          >
            <thead className="border-t">
              <tr>
                <th scope="col" className="w-[38%] px-4 py-2.5">
                  Finding
                </th>
                <th scope="col" className="w-[32%] px-4 py-2.5">
                  Evidence
                </th>
                <th scope="col" className="w-[16%] px-4 py-2.5">
                  Status
                </th>
                <th scope="col" className="w-[14%] px-4 py-2.5">
                  Action
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.loading || rows.error || !inspect.length ? (
                <tr>
                  <td colSpan={4} className="p-4">
                    {rows.loading ? (
                      <StateBlock variant="loading" title="Loading changes…" rows={2} />
                    ) : rows.error ? (
                      <p className="text-text-secondary">
                        Changes are unavailable. Reload to try again.
                      </p>
                    ) : (
                      <div className="flex gap-3">
                        <CheckCircle2
                          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                        <div>
                          <p className="font-medium text-foreground">
                            {summary?.available
                              ? 'No flagged changes in the latest checks'
                              : 'Your baseline starts here'}
                          </p>
                          <p className="mt-1 text-body text-text-secondary">
                            {summary?.available
                              ? 'Inspect saved answers below. Comparable changes need matching measurement context.'
                              : 'Monitor your prompts to capture answers and start building an evidence history.'}
                          </p>
                        </div>
                      </div>
                    )}
                  </td>
                </tr>
              ) : (
                inspect.slice(0, 4).map((q) => (
                  <tr key={q.id} className="border-t align-top">
                    <th scope="row" className="break-words px-4 py-2.5 font-medium">
                      {q.text}
                    </th>
                    <td
                      data-label="Evidence"
                      className="break-words px-4 py-2.5 text-muted-foreground"
                    >
                      {q.delta?.summary ??
                        q.latestAttempt?.failureCode ??
                        (q.stale
                          ? 'Saved answer is stale. Inspect its capture date.'
                          : 'Review the saved check.')}
                    </td>
                    <td data-label="Status" className="px-4 py-2.5">
                      <Badge variant="warning" className="rounded-sm">
                        Needs review
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5">
                      <Link
                        to={`/app/questions/${q.id}${q.latest ? `?observation=${q.latest.id}` : ''}`}
                        className="workspace-text-action text-xs"
                      >
                        View check
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          <details className="border-t px-4 py-3 text-meta text-muted-foreground">
            <summary className="cursor-pointer font-medium text-foreground">
              How these summaries work
            </summary>
            <p className="mt-2">
              Summaries use literal brand matching in the latest saved answers. Failed checks are
              excluded from answer coverage. Comparable changes require matching measurement
              context.
            </p>
          </details>
        </section>
        <section className={`${box} space-y-4`}>
          <h2 className="text-section-title text-foreground">Monitoring & usage</h2>
          <div className="space-y-3 text-sm">
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">Current engine</span>
              <span>Perplexity Agent API</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">Schedule</span>
              <span>
                {data.canScan ? 'Daily' : data.trial ? `Trial · ${data.trial.state}` : 'Inactive'}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">Daily usage resets</span>
              <span>{time(data.usage.resetAt)}</span>
            </div>
          </div>
          <Link
            to="/app/settings#monitoring"
            className="inline-flex items-center gap-2 text-meta text-primary hover:underline"
          >
            Configure monitoring <ArrowRight className="size-3" aria-hidden="true" />
          </Link>
        </section>
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-[1fr_1.15fr]">
        <section className={`${box} space-y-4`}>
          <div className="flex justify-between gap-2">
            <h2 className="text-section-title text-foreground">What to inspect next</h2>
            <span className="text-meta text-muted-foreground tabular-nums">
              {questions.length} active prompts
            </span>
          </div>
          {rows.error ? (
            <p className="text-body text-text-secondary">
              Saved prompts are unavailable. Reload to try again.
            </p>
          ) : (
            !rows.loading &&
            !questions.length && (
              <StateBlock
                variant="empty"
                title="No prompts yet"
                description="Add the questions your buyers ask AI."
                className="py-6"
                primaryAction={
                  <Button asChild size="sm">
                    <Link to="/app/questions">Add prompts</Link>
                  </Button>
                }
              />
            )
          )}
          <div className="-mx-2 divide-y">
            {questions.slice(0, 8).map((q) => (
              <div
                key={q.id}
                className={`rounded-md px-2 py-3 ${selectedRow?.id === q.id ? 'bg-surface-selected [&_.text-muted-foreground]:text-text-secondary' : 'hover:bg-surface-subtle'}`}
              >
                <button
                  type="button"
                  className="w-full text-left text-body font-medium text-foreground hover:text-primary"
                  onClick={() => {
                    setSelected(q.id);
                  }}
                  aria-pressed={selectedRow?.id === q.id}
                >
                  {q.text}
                </button>
                <p className="mt-1 text-meta text-muted-foreground">
                  {q.latest
                    ? q.latest.brandMatched
                      ? 'Brand match found'
                      : 'No literal brand match in saved answer'
                    : 'No saved answer yet'}
                </p>
                {q.latest && (
                  <Link
                    className="mt-1 inline-block text-meta text-primary hover:underline"
                    to={`/app/questions/${q.id}?observation=${q.latest.id}`}
                  >
                    {q.previousId ? 'Compare checks' : 'Inspect saved answer'}
                  </Link>
                )}
              </div>
            ))}
          </div>
        </section>
        <section className={`${box} space-y-4`} aria-label="Original observation evidence">
          <div className="flex items-center gap-2">
            <FileSearch className="size-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-section-title text-foreground">Original answer evidence</h2>
          </div>
          {proof.error && (
            <p role="alert" className="text-sm text-destructive">
              {proof.error.message}
            </p>
          )}
          {proof.loading ? (
            <StateBlock variant="loading" title="Loading original evidence…" rows={2} />
          ) : observation ? (
            <>
              <div>
                <p className="text-meta text-muted-foreground">Observed prompt</p>
                <p className="mt-1 whitespace-pre-wrap text-body text-foreground">
                  {observation.context?.text ?? observation.questionText}
                </p>
                <p className="mt-3 text-meta text-muted-foreground">
                  Perplexity Agent API · {time(observation.capturedAt)}
                </p>
                <p className="mt-1 text-meta text-muted-foreground">
                  {observation.capture
                    ? `Model: ${observation.capture.model} · Original saved response`
                    : 'Historical answer · original model metadata unavailable'}
                </p>
              </div>
              {excerpt ? (
                <blockquote className="whitespace-pre-wrap break-words border-l-2 border-border-strong pl-4 text-body text-text-secondary">
                  {excerpt.slice(0, 600)}
                  {excerpt.length > 600 && '…'}
                </blockquote>
              ) : (
                <p className="text-body text-text-secondary">
                  No answer text is available in this saved observation.
                </p>
              )}
              <p className="text-meta text-muted-foreground">
                Original excerpt, not a generated summary. Open the full answer to inspect returned
                sources and citation linkage.
              </p>
              <Button variant="outline" size="sm" asChild>
                <Link to={`/app/questions/${observation.questionId}?observation=${observation.id}`}>
                  View full answer & raw JSON <ArrowRight className="size-3" aria-hidden="true" />
                </Link>
              </Button>
            </>
          ) : (
            <StateBlock
              variant="empty"
              title={selectedRow ? 'No answer evidence yet' : 'No prompt selected'}
              description={
                selectedRow
                  ? 'This prompt has no saved answer yet. Monitor prompts to capture original evidence.'
                  : 'Select an active prompt after completing project setup.'
              }
              className="py-6"
            />
          )}
        </section>
      </div>
    </section>
  );
}

import { Fragment, useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  Link,
  Navigate,
  useNavigate,
  useOutletContext,
  useParams,
  useSearchParams,
  useLocation,
} from 'react-router';
import {
  ArrowRight,
  FileSearch,
  RefreshCw,
  MapPin,
  Info,
  ChevronDown,
  Download,
  Search,
  SlidersHorizontal,
  Globe,
  Target,
  X,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Button } from '../../components/ui/button';
import { Kpi, KpiStrip, StateBlock } from '../../components/app';
import { notify } from '../../lib/notify';
import type { BillingSelection } from '../../../shared/plans';
import { PricingPlans } from '../../components/PricingPlans';
import { FeedbackButton } from '../../components/FeedbackButton';
import { billingSelection, subscriptionLabel } from '../../lib/billing-selection';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import { Badge } from '../../components/ui/badge';
import { Dialog, DialogContent, DialogTitle } from '../../components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';
import {
  Tooltip as ControlTooltip,
  TooltipContent,
  TooltipTrigger,
} from '../../components/ui/tooltip';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select';
import { ApiError, api, useResource } from './api';
import { fixtureMode } from './geo-fixture-mode';
import { WorkspaceHeading } from './WorkspaceHeading';
import { TrialStatus } from './TrialStatus';
import { useTrialStatus } from './geo-trial';
import { useGuideMilestone } from './workspace-guide';
import { isPlaybookListState } from './playbook-navigation';
import { WorkspaceModal, ChoiceButtons, ChoiceList, ActiveFilters } from './WorkspaceControls';
import { GeoFollowUpDialog } from './GeoFollowUpDialog';
import { CancelFlow } from './CancelFlow';
import { MarketSettings } from './MarketSettings';
import { PeriodEmpty } from './PeriodEmpty';
import { actionCopy, actionSummary, contentBriefFor } from './action-copy';
import { AnswerMarkdown } from '../../components/AnswerMarkdown';
import { EngineIcon } from '../../components/EngineIcon';
import { BrandAvatar } from '../../components/brand-icons';
import { AnswerSources, SafeSource, SourceIcon } from '../../components/SourceIdentity';
import { answerParent, answerQuery } from '../../lib/answer-navigation';
import { scheduledCheckReason } from '../../lib/monitoring-activity';
import { downloadTrendReport, type TrendSample } from '../../lib/trend-report';
import { reportActions, summarizeVisibility } from '../../lib/executive-report';
import type { Billing, WorkspaceContext } from './Workspace';
import {
  geoRoundFit,
  geoSurfaces,
  optionalGeoEngines,
  type GeoAllowance,
  type GeoEngine,
  type GeoObservation,
  type GeoObservationPage,
  type GeoRun,
  type GeoRunHistory,
  type GeoSettings,
  type GeoSettingsInput,
} from '../../../shared/geo';
import type { DecisionModel, GeoAnalysis, GeoPageCheck } from '../../../shared/geo-analysis';
import type { GeoAction, GeoActionDetail, GeoActionPatch } from '../../../shared/geo-actions';
import type {
  GeoEngineMentions,
  GeoMetric,
  GeoPinMeasurement,
} from '../../../shared/geo-measurement';

const box = 'min-w-0 break-words rounded-lg border bg-card p-4 sm:p-5';
const small = 'text-xs leading-relaxed text-muted-foreground';
const metricLink =
  'min-w-0 rounded-md px-3 py-2 hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-ring lg:flex-1 lg:rounded-none lg:px-5 lg:first:pl-0';
const engines = Object.keys(geoSurfaces) as GeoEngine[];
const time = (value: string | null) =>
  value
    ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    : 'Not reported';
const shortDate = (value: string) =>
  new Date(value).toLocaleDateString(undefined, { dateStyle: 'medium' });
const shortTime = (value: string) =>
  new Date(value).toLocaleTimeString(undefined, { timeStyle: 'short' });
const words = (value: string) => value.replaceAll('_', ' ');
function CaptureBadge({ quality }: { quality: GeoObservation['capture']['quality'] }) {
  return (
    <Badge
      variant={quality === 'complete' ? 'success' : quality === 'partial' ? 'warning' : 'secondary'}
    >
      {quality === 'no_feature' ? 'No AI feature' : quality === 'complete' ? 'Complete' : 'Partial'}
    </Badge>
  );
}
function relativeTime(value: string, compact = false) {
  const minutes = Math.round((Date.parse(value) - Date.now()) / 60_000);
  if (Math.abs(minutes) < 1) return 'Just now';
  const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  const hours = Math.round(minutes / 60);
  if (compact) {
    const amount =
      Math.abs(minutes) < 60 ? minutes : Math.abs(hours) < 24 ? hours : Math.round(hours / 24);
    const unit = Math.abs(minutes) < 60 ? 'm' : Math.abs(hours) < 24 ? 'h' : 'd';
    return amount < 0 ? `${String(-amount)}${unit} ago` : `In ${String(amount)}${unit}`;
  }
  if (Math.abs(minutes) < 60) return formatter.format(minutes, 'minute');
  return Math.abs(hours) < 24
    ? formatter.format(hours, 'hour')
    : formatter.format(Math.round(hours / 24), 'day');
}
const allowanceReasons: Record<string, string> = {
  GEO_SCANS_DISABLED: 'New monitoring checks are paused. Saved answers remain readable.',
  PAID_ACCESS_REQUIRED: 'Paid plan required for new checks',
  PAID_STARTS_NEXT_UTC_DAY:
    'Paid monitoring starts next UTC day. Your trial follow-up remains available.',
  GEO_BUDGET_REQUIRED:
    'New checks are temporarily unavailable. Contact support to enable monitoring.',
  GEO_QUOTA_EXCEEDED: 'Monitoring allowance reached. Review Usage or wait for the UTC reset.',
  GEO_COST_UNKNOWN: 'New checks are temporarily unavailable. Contact support before trying again.',
  GEO_PRODUCTION_COST_POLICY_REQUIRED:
    'New checks are temporarily unavailable. Contact support before trying again.',
  GEO_SPEND_CAP_EXCEEDED:
    'New checks are temporarily unavailable. Contact support before trying again.',
};
const supportReasons = new Set([
  'GEO_BUDGET_REQUIRED',
  'GEO_COST_UNKNOWN',
  'GEO_PRODUCTION_COST_POLICY_REQUIRED',
  'GEO_SPEND_CAP_EXCEEDED',
]);
const allowanceReason = (reason: string | null | undefined) =>
  reason
    ? (allowanceReasons[reason] ??
      'Monitoring is unavailable. Contact support for help. Your saved answers remain readable.')
    : 'New checks are unavailable. Saved evidence remains readable.';
export interface GeoCapabilities {
  engines: Partial<
    Record<
      GeoEngine,
      {
        enabled?: boolean;
        available: boolean;
        reason: string | null;
        collector?: string;
        requestedModel?: string | null;
        nextStep?: string | null;
      }
    >
  >;
  classifier: {
    available: boolean;
    model: DecisionModel;
    reason: string | null;
    needsReview: true;
  };
  pageChecks: { available: boolean; reason: string | null };
}
interface GeoTrends {
  version: string;
  asOf: string;
  samples: TrendSample[];
  engineMentions?: GeoEngineMentions[];
  captures: number;
  classifiedCaptures: number;
  method: string;
}
function ErrorNotice({ error }: { error: Error | null }) {
  const message = error instanceof ApiError ? allowanceReasons[error.code] : undefined;
  return error ? (
    <p
      role="alert"
      className="rounded-lg border border-danger-border bg-danger-bg p-3 text-sm text-danger"
    >
      {message ?? allowanceReasons[error.message] ?? error.message}
    </p>
  ) : null;
}
function Empty({ children }: { children: ReactNode }) {
  return <StateBlock variant="empty" description={children} className="py-6" />;
}
function useMutation() {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  async function run(work: () => Promise<unknown>, errorTitle?: string) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (reason) {
      const failure = reason instanceof Error ? reason : new Error('Request failed.');
      if (errorTitle) {
        const code = failure instanceof ApiError ? failure.code : '';
        const message = allowanceReasons[code] ?? failure.message;
        notify('error', errorTitle, message);
      } else setError(failure);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run };
}
function Choice({
  label,
  value,
  set,
  options,
}: {
  label: string;
  value: string;
  set: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="min-w-0 space-y-1">
      <span className={small}>{label}</span>
      <Select value={value} onValueChange={set}>
        <SelectTrigger aria-label={label} className="w-full min-w-36">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="workspace-theme max-w-[calc(100vw-2rem)]">
          {options.map((option) => (
            <SelectItem
              key={option.value}
              value={option.value}
              className="max-w-xl whitespace-normal break-words"
            >
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
function useEvidenceFilter() {
  const [params, setParams] = useSearchParams();
  const engineValue = params.get('engine');
  const engine = engines.find((value) => value === engineValue);
  const requestedDays = params.get('days') ?? '7';
  const days = ['7', '14', '30'].includes(requestedDays) ? requestedDays : '7';
  const promptId = params.get('promptId') ?? '';
  const query = new URLSearchParams({ days });
  if (engine) query.set('engine', engine);
  if (promptId) query.set('promptId', promptId);
  function set(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value === 'all' || !value) next.delete(key);
    else next.set(key, value);
    next.delete('cursor');
    next.delete('observation');
    setParams(next);
  }
  return { engine, days, promptId, query: query.toString(), params, set, setParams };
}
function EvidenceFilters({ filter }: { filter: ReturnType<typeof useEvidenceFilter> }) {
  const { data } = useOutletContext<WorkspaceContext>();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({
    engine: filter.engine ?? 'all',
    promptId: filter.promptId || 'all',
  });
  const engineOptions = [
    { value: 'all', label: 'All engines' },
    ...engines.map((value) => ({ value, label: geoSurfaces[value].label })),
  ];
  const promptOptions = [
    { value: 'all', label: 'All prompts' },
    ...(data.project?.questions ?? []).map((q) => ({ value: q.id, label: q.text })),
  ];
  function changeOpen(value: boolean) {
    if (value) setDraft({ engine: filter.engine ?? 'all', promptId: filter.promptId || 'all' });
    setOpen(value);
  }
  function apply() {
    const next = new URLSearchParams(filter.params);
    for (const [key, value] of Object.entries(draft)) {
      if (value === 'all') next.delete(key);
      else next.set(key, value);
    }
    next.delete('cursor');
    next.delete('observation');
    filter.setParams(next);
    setOpen(false);
  }
  return (
    <div className="space-y-2" aria-label="Evidence filters">
      <div className="flex flex-wrap items-center gap-2">
        <ChoiceButtons
          label="Period"
          className="max-[379px]:gap-0 max-[379px]:p-0.5 max-[379px]:[&_button]:px-2"
          value={filter.days}
          onChange={(value) => {
            filter.set('days', value);
          }}
          options={['7', '14', '30'].map((value) => ({ value, label: `${value} days` }))}
        />
        <WorkspaceModal
          title="Filters"
          trigger={
            <Button variant="outline" className="max-[379px]:size-11 max-[379px]:px-0">
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              <span className="max-[379px]:sr-only">Filters</span>
            </Button>
          }
          open={open}
          onOpenChange={changeOpen}
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setDraft({ engine: 'all', promptId: 'all' });
                }}
              >
                Reset
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setOpen(false);
                }}
              >
                Cancel
              </Button>
              <Button onClick={apply}>Apply filters</Button>
            </>
          }
        >
          <ChoiceList
            label="Engine"
            value={draft.engine}
            onChange={(engine) => {
              setDraft({ ...draft, engine });
            }}
            options={engineOptions}
          />
          <ChoiceList
            label="Prompt"
            value={draft.promptId}
            onChange={(promptId) => {
              setDraft({ ...draft, promptId });
            }}
            options={promptOptions}
            searchable
          />
        </WorkspaceModal>
      </div>
      <ActiveFilters
        items={[
          ...(filter.engine
            ? [
                {
                  key: 'engine',
                  label: geoSurfaces[filter.engine].label,
                  onRemove: () => {
                    filter.set('engine', 'all');
                  },
                },
              ]
            : []),
          ...(filter.promptId
            ? [
                {
                  key: 'promptId',
                  label:
                    promptOptions.find((option) => option.value === filter.promptId)?.label ??
                    'Selected prompt',
                  onRemove: () => {
                    filter.set('promptId', 'all');
                  },
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}
function ScopeLabel({ filter }: { filter: ReturnType<typeof useEvidenceFilter> }) {
  return (
    <p className={`min-w-0 break-words ${small}`}>
      Last {filter.days} days · {filter.engine ? geoSurfaces[filter.engine].label : 'All engines'}
    </p>
  );
}
const pendingRun = (run: GeoRun) => run.completedAt === null;
function GeoRunProgress({ id, onComplete }: { id: string; onComplete?: () => void }) {
  const run = useResource<GeoRun>(`/geo/runs/${encodeURIComponent(id)}`, pendingRun);
  const refreshed = useRef(false);
  // Refresh once after the durable run settles; polling continues to retain every partial result.
  const done = run.data && !pendingRun(run.data);
  const savedCount = run.data?.items.filter((item) => item.status === 'succeeded').length ?? 0;
  useEffect(() => {
    if (done && !refreshed.current) {
      refreshed.current = true;
      onComplete?.();
    }
  }, [done, onComplete]);
  return (
    <section className={`${box} space-y-3`} aria-live="polite">
      <ErrorNotice error={run.error} />
      {run.data ? (
        <>
          <h2 className="text-section-title text-foreground">
            {savedCount} of {run.data.items.length} observations saved · {run.data.status}
          </h2>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className={small}>
              {run.data.trigger} run · {time(run.data.createdAt)}
            </p>
            {savedCount > 0 && (
              <Button variant="outline" size="sm" asChild>
                <Link to="/app/observations">View saved answers</Link>
              </Button>
            )}
          </div>
          {run.data.items.some((item) => item.status === 'submission_uncertain') && (
            <p role="status" className="text-sm">
              Some checks need support to confirm whether they ran.
            </p>
          )}
          {done && savedCount < run.data.items.length && (
            // Settled with missing answers: say what happened and what to do; nothing retries.
            <p role="status" className="text-sm">
              {savedCount === 0
                ? 'No answers were saved in this check.'
                : `${String(run.data.items.length - savedCount)} of ${String(run.data.items.length)} checks did not save an answer.`}{' '}
              A check that reached the AI engine still counts toward today’s checks. Nothing retries
              automatically. Open Check details for the reason, then start a new check when you are
              ready.
            </p>
          )}
          <details className="space-y-3">
            <summary className="cursor-pointer text-sm">Check details</summary>
            <ul className="divide-y">
              {run.data.items.map((item) => (
                <li key={item.id} className="py-3 text-sm first:pt-0 last:pb-0">
                  <span className="font-medium">{geoSurfaces[item.engine].label}</span> ·{' '}
                  {words(item.status)}
                  <p className={small}>{item.context.promptText}</p>
                  {item.terminalReason && (
                    <p className="mt-1 text-sm text-warning">{item.terminalReason}</p>
                  )}
                  {item.status === 'submission_uncertain' && (
                    <p className={small}>
                      An operator must reconcile this submission before recovery. Another paid
                      submission will not be started automatically.
                    </p>
                  )}
                  {['pending', 'submitting', 'submitted'].includes(item.status) && (
                    <p className={small}>
                      Next eligible attempt: {time(item.dueAt)} · attempts {item.attemptsUsed}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </details>
        </>
      ) : (
        !run.error && <StateBlock variant="loading" title="Loading monitoring run…" rows={2} />
      )}
    </section>
  );
}
export function GeoMonitor({
  promptIds,
  selectedEngines,
  onComplete,
  heading,
  headerActions,
  promptActions,
  navigation,
  children,
  compact = false,
  emptyWorkspace = false,
  checkingWorkspace = false,
  trialStatus,
  dataError,
  retryData,
  monitoringSettings,
}: {
  promptIds?: string[];
  selectedEngines?: GeoEngine[];
  onComplete?: () => void;
  heading?: ReactNode;
  headerActions?: ReactNode;
  promptActions?: ReactNode;
  navigation?: ReactNode;
  children?: ReactNode;
  compact?: boolean;
  emptyWorkspace?: boolean;
  checkingWorkspace?: boolean;
  trialStatus?: ReactNode;
  dataError?: Error | null;
  retryData?: () => void;
  monitoringSettings?: ReturnType<typeof useResource<GeoSettings>>;
}) {
  const { data } = useOutletContext<WorkspaceContext>();
  const localSettings = useResource<GeoSettings>(monitoringSettings ? null : '/geo/settings');
  const settings = monitoringSettings ?? localSettings;
  const allowance = useResource<GeoAllowance>('/geo/allowance');
  const capabilities = useResource<GeoCapabilities>('/geo/capabilities');
  const history = useResource<GeoRunHistory>('/geo/runs', (value) =>
    value.runs.some((run) => run.completedAt === null),
  );
  const mutation = useMutation();
  const runRequest = useRef<{ scope: string; id: string } | null>(null);
  const [params, setParams] = useSearchParams();
  const locationState: unknown = useLocation().state;
  function updateRunParams(next: URLSearchParams) {
    setParams(
      next,
      isPlaybookListState(locationState) ? { replace: true, state: locationState } : undefined,
    );
  }
  const scopeEngines = selectedEngines ?? settings.data?.engines ?? [];
  const engineCount = `${String(scopeEngines.length)} ${scopeEngines.length === 1 ? 'engine' : 'engines'}`;
  const unavailable = scopeEngines.find((engine) => !capabilities.data?.engines[engine]?.available);
  const unselected = scopeEngines.find((engine) => !settings.data?.engines.includes(engine));
  const active = data.project?.questions.filter((q) => q.enabled && !q.archivedAt) ?? [];
  const promptLimit = data.promptLimit ?? data.plan?.promptLimit;
  const overLimit = promptLimit !== undefined && active.length > promptLimit;
  const inactivePrompt = Boolean(
    promptIds?.some((id) => !active.some((prompt) => prompt.id === id)),
  );
  const promptCount = promptIds?.length ?? active.length;
  const noPrompts = !promptCount;
  // One check = one prompt on one engine; the server admits the whole check or none of it.
  const checksNeeded = promptCount * scopeEngines.length;
  const dailyLimit = allowance.data?.limits.projectDaily ?? 0;
  const leftToday = Math.max(0, dailyLimit - (allowance.data?.today ?? 0));
  const checkFit = allowance.data
    ? geoRoundFit(checksNeeded, checksNeeded, dailyLimit, allowance.data.today)
    : 'fits';
  const checkNeed = `${String(promptCount)} ${promptCount === 1 ? 'prompt' : 'prompts'} × ${engineCount} = ${String(checksNeeded)} ${checksNeeded === 1 ? 'check' : 'checks'}`;
  const schedule = allowance.data?.schedule;
  const scheduleWarning =
    settings.data?.dailyEnabled && schedule && schedule.checksPerRound > 0
      ? schedule.fit === 'over_daily_limit'
        ? `Daily schedule needs ${String(schedule.checksPerRound)} checks per round (${String(schedule.activePrompts)} prompts × ${String(schedule.engines.length)} engines), but your plan allows ${String(dailyLimit)} per day. Scheduled checks are skipped until you pause prompts or remove engines${schedule.engines.includes('claude_web_search') ? ', such as the optional Claude engine' : ''}.`
        : schedule.fit === 'over_remaining_today'
          ? `Today’s scheduled round still needs ${String(schedule.pendingToday)} checks and ${String(schedule.remainingToday)} are left today. It is skipped today and tries again after the UTC reset.`
          : null
      : null;
  const quotaReason =
    checkFit === 'over_daily_limit'
      ? `This check needs ${checkNeed}. Your plan allows ${String(dailyLimit)} per day. Choose fewer prompts or engines.`
      : checkFit === 'over_remaining_today'
        ? `This check needs ${checkNeed}. ${String(leftToday)} of ${String(dailyLimit)} are left today. Choose fewer prompts or engines, or wait for the UTC reset.`
        : null;
  const monitoringError = settings.error ?? allowance.error ?? capabilities.error;
  const reason =
    settings.loading || allowance.loading || capabilities.loading
      ? 'Checking monitoring availability…'
      : monitoringError
        ? 'Monitoring availability could not be loaded.'
        : !settings.data?.configured
          ? 'Save monitoring engines and configuration in Settings.'
          : overLimit
            ? `Your plan allows ${String(promptLimit)} active prompts. Pause prompts before starting another check.`
            : noPrompts
              ? 'Add an active prompt before monitoring.'
              : !allowance.data?.enabled
                ? allowanceReason(allowance.data?.reason)
                : !scopeEngines.length
                  ? 'Choose at least one configured engine.'
                  : unselected
                    ? `${geoSurfaces[unselected].label} is not selected in current monitoring settings.`
                    : unavailable
                      ? `${geoSurfaces[unavailable].label} is currently unavailable. Review your selected engines in Settings.`
                      : inactivePrompt
                        ? 'This scope includes an inactive or historical prompt. Choose active prompts for a fresh check.'
                        : quotaReason;
  const quotaBlocked = quotaReason !== null && reason === quotaReason;
  const allowanceBlocked =
    settings.data?.configured && !noPrompts && !overLimit && allowance.data?.enabled === false;
  const planRequired = reason === allowanceReasons.PAID_ACCESS_REQUIRED;
  const showMonitorStatus = reason !== null || !headerActions || scheduleWarning !== null;
  const supportRequired = allowanceBlocked && supportReasons.has(allowance.data?.reason ?? '');
  const promptBlocked =
    settings.data?.configured &&
    (overLimit ||
      noPrompts ||
      (allowance.data?.enabled && !unselected && !unavailable && inactivePrompt));

  const runId = params.get('geoRun') ?? history.data?.runs[0]?.id;
  const selectedRun = history.data?.runs.find((run) => run.id === runId);
  const showRun =
    params.has('geoRun') ||
    selectedRun?.completedAt === null ||
    selectedRun?.status === 'failed' ||
    selectedRun?.status === 'partial';
  const runDetails = runId && (
    <details
      className="space-y-3 rounded-lg border bg-card p-3"
      open={showRun || params.get('geoRun') ? true : undefined}
    >
      <summary className="cursor-pointer text-sm font-medium">
        {selectedRun
          ? `${selectedRun.trigger} check · ${String(selectedRun.successfulCount)}/${String(selectedRun.totalCount)} observations · ${selectedRun.status}`
          : 'Monitoring run details'}
      </summary>
      <GeoRunProgress
        key={runId}
        id={runId}
        onComplete={() => {
          void allowance.reload();
          void history.reload();
          onComplete?.();
        }}
      />
    </details>
  );
  const monitoringDetails = (
    <WorkspaceModal
      title="Monitoring details"
      trigger={
        headerActions || promptActions ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Monitoring details"
            title="Monitoring details"
            className="text-muted-foreground"
          >
            <Info className="size-4" aria-hidden="true" />
          </Button>
        ) : (
          <Button variant="outline" size="sm">
            Monitoring details
          </Button>
        )
      }
      wide
    >
      <div className="mt-3 space-y-3">
        {!showRun && runDetails}
        {allowance.data && (
          <p className={small}>
            <span className="font-medium text-foreground">Checks used</span> ·{' '}
            {allowance.data.today} / {allowance.data.limits.projectDaily} today ·{' '}
            {allowance.data.month} / {allowance.data.limits.projectMonthly} this month
          </p>
        )}
        {allowance.data && scopeEngines.length > 0 && (
          <p className={small}>
            <span className="font-medium text-foreground">This check</span> · {checkNeed} ·{' '}
            {leftToday} left today
          </p>
        )}
        {schedule && settings.data?.dailyEnabled && (
          <p className={small}>
            <span className="font-medium text-foreground">Daily round</span> ·{' '}
            {schedule.checksPerRound} checks ({schedule.activePrompts} prompts ×{' '}
            {schedule.engines.length} engines) · plan allows {dailyLimit} per day
          </p>
        )}
        <p className={small}>
          Saved observations include captures without an AI answer; failed requests are excluded.
          Classification coverage counts complete, usable classifications. View filters do not
          change the prompts and configured engines used for a new check.
        </p>
        <div className="grid items-start gap-3 md:grid-cols-2">
          <section className="rounded-lg border bg-card px-4 py-3">
            <h3 className="text-sm font-medium">Monitoring setup</h3>
            {scopeEngines.length ? (
              <ul className="mt-3 flex flex-wrap gap-2">
                {scopeEngines.map((engine) => (
                  <li key={engine} className="flex items-center gap-1.5 text-xs">
                    <EngineIcon engine={engine} className="size-4" />
                    {geoSurfaces[engine].label}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={`mt-3 ${small}`}>No engines selected</p>
            )}
            <ol className="mt-4 space-y-4 text-sm">
              <li className="space-y-2">
                <p className="font-medium">1. Choose answer engines</p>
                <p className={small}>
                  Select up to four engines. Daily monitoring is{' '}
                  {settings.data?.dailyEnabled ? 'enabled' : 'disabled'}; availability reflects
                  configuration, with live access checked by your first capture.
                </p>
                <Link
                  to="/app/settings#monitoring"
                  className="inline-block text-xs text-primary hover:underline"
                >
                  Configure engines
                </Link>
              </li>
              <li className="space-y-2">
                <p className="font-medium">2. Set buyer prompts</p>
                <p className={small}>
                  {active.length} active prompts. Use the same neutral questions for the baseline
                  and follow-up.
                </p>
                <Link
                  to="/app/questions"
                  className="inline-block text-xs text-primary hover:underline"
                >
                  Review prompts
                </Link>
              </li>
              <li className="space-y-2">
                <p className="font-medium">3. Capture and review</p>
                <p className={small}>
                  Monitor Prompts creates fresh observations. Review original answers and diagnoses
                  before accepting a playbook task.
                </p>
                <Link
                  to="/app/observations"
                  className="inline-block text-xs text-primary hover:underline"
                >
                  Inspect captured answers
                </Link>
              </li>
            </ol>
          </section>
          <section className="space-y-3 rounded-lg border bg-card px-4 py-3">
            <h3 className="text-sm font-medium">
              Recent checks · daily schedule {settings.data?.dailyEnabled ? 'enabled' : 'disabled'}
            </h3>
            <p className={small}>
              Latest ten runs and seven daily outcomes · UTC schedule. Opening a saved check does
              not start a provider call.
            </p>
            {history.data?.dailyOutcomes.map((outcome) => (
              <div key={outcome.date} className="border-t pt-3 text-sm">
                Daily {outcome.date} · {outcome.status}
                <p className={small}>Last admission attempt {time(outcome.lastAttemptAt)}</p>
                {outcome.reason && (
                  <p className="mt-1 text-warning">{scheduledCheckReason(outcome.reason).label}</p>
                )}
              </div>
            ))}
            {history.data?.runs.map((run) => (
              <Button
                key={run.id}
                variant="outline"
                className="h-auto w-full justify-start whitespace-normal text-left"
                onClick={() => {
                  const next = new URLSearchParams(params);
                  next.set('geoRun', run.id);
                  updateRunParams(next);
                }}
              >
                {run.trigger} · {time(run.createdAt)} · {run.successfulCount}/{run.totalCount}{' '}
                observations · {run.status}
              </Button>
            ))}
            {history.data && !history.data.runs.length && !history.data.dailyOutcomes.length && (
              <StateBlock
                variant="empty"
                title="No checks yet"
                description="Each monitoring check shows here with its saved answers."
                className="py-6"
              />
            )}
          </section>
        </div>
      </div>
    </WorkspaceModal>
  );
  const activation = !trialStatus && emptyWorkspace && history.data?.runs.length === 0 && !runId;
  const loadingActivation = (checkingWorkspace || (emptyWorkspace && history.loading)) && !runId;
  const error = dataError ?? monitoringError ?? history.error;
  const hasResult = history.data?.runs.some((run) => run.successfulCount > 0);
  useGuideMilestone(
    hasResult ? 3 : settings.data?.configured ? 2 : activation ? 1 : null,
    activation,
  );
  const billing = useResource<Billing>(activation && planRequired ? '/api/billing/status' : null);
  const salesClosed =
    planRequired &&
    billing.data &&
    (billing.data.plansEnabled === false ||
      billing.data.checkoutOptions?.some((option) => option.available) === false);
  function retry() {
    if (settings.error) void settings.reload();
    if (capabilities.error) void capabilities.reload();
    if (allowance.error) void allowance.reload();
    if (history.error) void history.reload();
    if (dataError) retryData?.();
  }
  const start = (
    <Button
      disabled={mutation.busy || Boolean(reason)}
      title={data.plan && !reason ? `Uses ${checkNeed}` : undefined}
      aria-describedby={!activation && showMonitorStatus ? 'geo-monitor-status' : undefined}
      onClick={() =>
        void mutation.run(async () => {
          // A retry of the same scope keeps its request id, so a lost response replays the saved
          // run instead of starting a second paid check. A new id is made only after a success.
          const scope = JSON.stringify({ engines: scopeEngines, promptIds: promptIds ?? null });
          if (runRequest.current?.scope !== scope)
            runRequest.current = { scope, id: crypto.randomUUID() };
          const run = await api<GeoRun>('/geo/runs', {
            requestId: runRequest.current.id,
            engines: scopeEngines,
            ...(promptIds?.length ? { promptIds } : {}),
          });
          runRequest.current = null;
          const next = new URLSearchParams(params);
          next.set('geoRun', run.id);
          updateRunParams(next);
          notify('info', 'Monitoring check requested');
          await allowance.reload();
          await history.reload();
        }, 'Could not start monitoring')
      }
    >
      <RefreshCw className={`size-4 ${mutation.busy ? 'animate-spin' : ''}`} aria-hidden="true" />
      {mutation.busy ? 'Requesting check…' : 'Monitor Prompts'}
    </Button>
  );
  const recovery = planRequired
    ? { to: '/app/billing', label: 'View plans' }
    : quotaBlocked
      ? { to: '/app/questions', label: 'Pause prompts' }
      : allowanceBlocked
        ? { to: '/app/billing', label: 'Review monitoring usage' }
        : promptBlocked
          ? { to: '/app/questions', label: 'Review prompts' }
          : { to: '/app/settings#monitoring', label: 'Review monitoring settings' };
  const recoveryLink = (primary: boolean) =>
    supportRequired ? (
      <FeedbackButton className="h-auto justify-start p-0 text-sm font-medium text-primary underline-offset-4 hover:underline">
        Contact support about monitoring
      </FeedbackButton>
    ) : primary ? (
      <Button asChild>
        <Link to={recovery.to}>
          {recovery.label}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </Button>
    ) : quotaBlocked ? (
      <span className="flex flex-wrap gap-x-4 gap-y-1">
        <Link to={recovery.to} className="workspace-text-action text-xs">
          {recovery.label} <ArrowRight className="size-3.5" aria-hidden />
        </Link>
        <Link to="/app/settings#monitoring" className="workspace-text-action text-xs">
          Remove engines <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </span>
    ) : (
      <Link to={recovery.to} className="workspace-text-action text-xs">
        {recovery.label} <ArrowRight className="size-3.5" aria-hidden />
      </Link>
    );
  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {headerActions || promptActions ? (
          <div className="flex min-w-0 items-center gap-1">
            {heading}
            {monitoringDetails}
          </div>
        ) : (
          heading
        )}
        {!activation && !loadingActivation && (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {headerActions ?? promptActions}
            {!trialStatus && (planRequired ? recoveryLink(true) : start)}
          </div>
        )}
      </div>
      {navigation}
      {trialStatus}
      {error && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-danger-border bg-danger-bg px-3 py-2 text-sm">
          <p role="alert" className="text-danger">
            {error.message}
          </p>
          <Button variant="outline" size="sm" onClick={retry}>
            Retry loading data
          </Button>
        </div>
      )}
      {loadingActivation && <StateBlock variant="loading" title="Loading monitoring history…" />}
      {activation && (
        <section
          className="workspace-start"
          aria-labelledby="start-monitoring-heading"
          tabIndex={-1}
        >
          <div className="min-w-0 space-y-4">
            <div className="flex flex-wrap gap-2">
              {scopeEngines.map((engine) => (
                <EngineIcon key={engine} engine={engine} className="size-4" />
              ))}
            </div>
            <h2 id="start-monitoring-heading" className="text-page-title text-foreground">
              Get started with monitoring
            </h2>
            <p className="text-body text-text-secondary">
              See which AI answers mention{' '}
              <strong className="font-medium text-foreground">{data.project?.brandName}</strong> and
              which pages they cite.
            </p>
            <p id="geo-monitor-status" className="text-sm" role="status">
              {billing.loading
                ? 'Checking plan availability…'
                : salesClosed
                  ? 'Your project is saved. New subscriptions are paused. Contact support@cite-scout.com to get early access.'
                  : (reason ?? 'Run your first check to save AI answers for your active prompts.')}
            </p>
            {!reason && data.plan && allowance.data && (
              // The first check states its engines and cost before the click that starts it.
              <p className="text-sm text-text-secondary" aria-label="First check cost">
                {scopeEngines.map((engine) => geoSurfaces[engine].label).join(', ')} · This check
                uses {checkNeed} · {leftToday} of {dailyLimit} left today
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              {salesClosed
                ? null
                : reason &&
                    !billing.loading &&
                    !settings.loading &&
                    !capabilities.loading &&
                    !allowance.loading &&
                    !error
                  ? recoveryLink(true)
                  : !reason && start}
            </div>
          </div>
          <section className="min-w-0 rounded-lg border bg-card" aria-label="Active prompts">
            <div className="flex items-center justify-between gap-2 border-b px-4 py-3 text-sm">
              <h3 className="font-medium">Active prompts · {active.length}</h3>
              <Link
                to="/app/questions"
                className="text-xs font-medium text-primary hover:underline"
              >
                Manage prompts
              </Link>
            </div>
            <ol className="divide-y text-sm">
              {active.slice(0, 3).map((prompt, index) => (
                <li key={prompt.id} className="flex gap-3 px-4 py-3">
                  <span className="text-muted-foreground tabular-nums">{index + 1}</span>
                  <span className="line-clamp-2 break-words">{prompt.text}</span>
                </li>
              ))}
            </ol>
            {!active.length && (
              <p className="p-4 text-sm text-muted-foreground">
                Add a question your buyers would ask.
              </p>
            )}
          </section>
        </section>
      )}
      {!trialStatus && !activation && !loadingActivation && showMonitorStatus && (
        <div
          className={`flex flex-wrap items-start justify-between gap-x-6 gap-y-2 ${compact ? 'px-1 py-1' : 'border-t pt-3'}`}
        >
          <div className="min-w-0 flex-1 basis-72">
            <p id="geo-monitor-status" className={small}>
              {!reason &&
                !data.plan &&
                `${String(promptCount)} active ${promptCount === 1 ? 'prompt' : 'prompts'} · `}
              {reason ??
                (data.plan
                  ? `This check uses ${checkNeed} · ${String(leftToday)} of ${String(dailyLimit)} left today`
                  : compact
                    ? `${engineCount} · 5 min cooldown per prompt and engine`
                    : `Fresh check · ${engineCount} selected · five-minute prompt/engine cooldown`)}
            </p>
            {scheduleWarning && (
              <p role="status" className="mt-1 text-xs text-warning">
                {scheduleWarning}
              </p>
            )}
            {reason &&
              !planRequired &&
              !monitoringError &&
              !settings.loading &&
              !capabilities.loading &&
              !allowance.loading &&
              recoveryLink(false)}
          </div>
        </div>
      )}
      {showRun && runDetails}
      {!activation && !loadingActivation && !(trialStatus && emptyWorkspace) && children}
      {!headerActions && !promptActions && monitoringDetails}
    </div>
  );
}
function ObservationProof({
  observation,
  full = false,
}: {
  observation: GeoObservation;
  full?: boolean;
}) {
  const [viewedAt] = useState(() => Date.now());
  const mutation = useMutation();
  const run = useResource<GeoRun>(`/geo/runs/${encodeURIComponent(observation.runId)}`);
  const { context, capture } = observation;
  async function download() {
    const raw = await api<unknown>(`/geo/observations/${encodeURIComponent(observation.id)}/raw`);
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(raw, null, 2)], { type: 'application/json' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `geo-observation-${observation.id.replace(/[^a-zA-Z0-9_-]/g, '')}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }
  return (
    <section
      id="original-evidence"
      className={`${box} min-w-0 scroll-mt-20 space-y-4`}
      aria-label="Original observation evidence"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title text-foreground">Original answer evidence</h2>
        <CaptureBadge quality={capture.quality} />
      </div>
      <div>
        <p className="text-meta text-muted-foreground">Prompt sent to provider</p>
        <p className="mt-1 whitespace-pre-wrap break-words text-sm">{context.promptText}</p>
        <p className={`mt-3 ${small}`}>
          {geoSurfaces[observation.engine].label} · requested{' '}
          {run.loading ? 'loading…' : run.data ? time(run.data.createdAt) : 'time unavailable'} ·
          captured {time(observation.capturedAt)}
        </p>
        <details className={small}>
          <summary className="cursor-pointer font-medium">Capture details</summary>
          <p className="mt-2">
            Surface: {words(context.surface)} · Collector: {words(context.collector)} · Model:{' '}
            {capture.modelReported
              ? (capture.model ?? 'Missing model metadata')
              : 'Not reported by this surface'}
          </p>
        </details>
      </div>
      {run.error && (
        <p className={small}>
          Run provenance could not load: {run.error.message} Original capture remains readable;
          request time is not inferred from capture time.
        </p>
      )}
      {capture.answerText ? (
        <blockquote
          className={`border-l-2 border-border-strong py-1 pl-4 text-text-secondary ${full ? '' : 'max-h-64 overflow-auto'}`}
          tabIndex={full ? undefined : 0}
          aria-label={full ? undefined : 'Saved answer preview'}
        >
          <AnswerMarkdown text={capture.answerText} />
        </blockquote>
      ) : (
        <Empty>
          {capture.quality === 'no_feature'
            ? 'The provider returned no answer feature. This is not evidence of brand absence.'
            : 'Answer text is unavailable. The stored provider envelope remains inspectable.'}
        </Empty>
      )}
      <p className={small}>
        Original saved answer, not a generated summary.{' '}
        {capture.quality === 'partial'
          ? 'Parsing is partial; incomplete evidence is not counted as brand absence.'
          : 'Each saved answer represents one check.'}
        {viewedAt - Date.parse(observation.capturedAt) > 86400000 &&
          ' This saved observation is older than 24 hours; it remains historical evidence.'}
      </p>
      {full && (
        <>
          <section
            id="answer-sources"
            tabIndex={-1}
            className="scroll-mt-20 space-y-3 outline-none"
          >
            <h3 className="text-section-title text-foreground">Sources and reference strength</h3>
            <details>
              <summary className="cursor-pointer text-xs font-medium">About these results</summary>
              <p className={`mt-2 ${small}`}>
                API results may differ from consumer AI apps. Brand mentions do not establish
                recommendations or rankings. Returned search results, answer references, element
                references and verified inline references remain distinct. Reference linkage does
                not establish factual support.
              </p>
            </details>
            {!capture.sources.length && <Empty>No source records returned with this answer.</Empty>}
            {capture.sources.map((source) => (
              <div key={source.id} className="border-t pt-3 text-sm">
                <div className="flex min-w-0 items-start gap-2">
                  <SourceIcon url={source.url} />
                  <SafeSource url={source.url}>{source.title ?? source.url}</SafeSource>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {source.referenceLevel === 'retrieved'
                    ? 'Returned search result · citation use unverified'
                    : source.referenceLevel === 'answer'
                      ? 'Displayed answer reference · no verified text span'
                      : source.referenceLevel === 'element'
                        ? 'Answer element reference · no verified text span'
                        : 'Verified inline reference'}
                  {source.spans?.length
                    ? ` · ${String(source.spans.length)} provider-linked spans`
                    : ''}
                </p>
              </div>
            ))}
          </section>
          <details className="border-t pt-3">
            <summary className="cursor-pointer text-sm font-medium">
              Frozen context and capture provenance
            </summary>
            <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-xs [&_dt]:text-muted-foreground">
              <dt>Run</dt>
              <dd className="break-all">{observation.runId}</dd>
              <dt>Prompt version</dt>
              <dd className="break-all">{observation.promptVersionId}</dd>
              <dt>Context / settings</dt>
              <dd>
                {context.contextVersion} / {context.settingsRevision}
              </dd>
              <dt>Language / location</dt>
              <dd>
                {context.languageCode} / {context.locationCode}
                {!geoSurfaces[observation.engine].supportsLocale &&
                  ' · collector does not support locale selection'}
              </dd>
              <dt>Device</dt>
              <dd>
                {context.device}
                {!geoSurfaces[observation.engine].supportsDevice &&
                  ' · collector does not support device selection'}
              </dd>
              <dt>Collector version</dt>
              <dd>{context.collectorVersion}</dd>
              <dt>Instruction</dt>
              <dd>{context.instructionVersion}</dd>
              <dt>Provider request</dt>
              <dd className="break-all">{capture.providerRequestId ?? 'Not reported'}</dd>
              <dt>Reported cost</dt>
              <dd>
                {capture.reportedCost === null
                  ? 'Unknown'
                  : `$${capture.reportedCost.toFixed(6)} USD`}
              </dd>
              <dt>Token usage</dt>
              <dd>
                {capture.inputTokens ?? 'Unknown'} input / {capture.outputTokens ?? 'Unknown'}{' '}
                output
              </dd>
              <dt>Frozen brand</dt>
              <dd>
                {context.brand.name} · {context.brand.domain ?? 'No domain'}
              </dd>
              <dt>Frozen competitors</dt>
              <dd>{context.competitors.map((c) => c.name).join(', ') || 'None'}</dd>
            </dl>
            <p className={`mt-3 ${small}`}>
              Parsed provider JSON retained with the immutable capture; not a byte-for-byte HTTP
              archive. Brand and competitor context is used after capture; this neutral prompt is
              the query that was sent.
            </p>
          </details>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {!full && (
          <Button variant="outline" size="sm" asChild>
            <Link to={`/app/observations/${encodeURIComponent(observation.id)}`}>
              View full answer & provenance
              <ArrowRight className="size-3" aria-hidden="true" />
            </Link>
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={mutation.busy}
          onClick={() => void mutation.run(download, 'Could not download the original answer')}
        >
          Download original response JSON
        </Button>
      </div>
    </section>
  );
}
const metricLabels: Record<GeoMetric, string> = {
  mention: 'Brand mentioned',
  recommendation: 'Brand recommended',
  owned_answer_reference: 'Website referenced',
  owned_inline_reference: 'Website cited inline',
  overview_occurrence: 'AI answer available',
};
const axisDate = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const chartPanel = `${box} flex flex-col gap-3`;
const chartPlaceholder =
  'flex min-h-32 flex-1 flex-col items-center justify-center gap-2 px-4 py-4 text-center';

function TrendChart({
  trends,
  actions,
  observations,
  filter,
}: {
  trends: GeoTrends;
  actions: GeoAction[];
  observations: GeoObservation[];
  filter: ReturnType<typeof useEvidenceFilter>;
}) {
  const location = useLocation();
  const onTrendsPage = location.pathname === '/app/trends';
  const requestedMetric = filter.params.get('metric');
  const [metric, setMetric] = useState<GeoMetric>(() =>
    requestedMetric && Object.hasOwn(metricLabels, requestedMetric)
      ? (requestedMetric as GeoMetric)
      : 'mention',
  );
  const [tableView, setTableView] = useState(onTrendsPage && filter.params.get('view') === 'table');
  const [selectedSeries, setSelectedSeries] = useState('');
  const [metricOpen, setMetricOpen] = useState(false);
  const [dateLabels, setDateLabels] = useState('summary');
  const [viewedAt] = useState(() => Date.now());
  const [reports, setReports] = useState<Record<string, ComparisonReport>>({});
  const saveReport = useCallback((key: string, report: ComparisonReport) => {
    setReports((previous) => ({ ...previous, [key]: report }));
  }, []);
  const scopedActions = actions.filter((action) =>
    action.scopes.some(
      ({ context }) =>
        (!filter.engine || context.engine === filter.engine) &&
        (!filter.promptId || context.promptId === filter.promptId),
    ),
  );
  const actionReports = scopedActions.map((action) => reports[comparisonKey(action)]);
  const comparisons = scopedActions.flatMap((action) =>
    (reports[comparisonKey(action)]?.data ?? [])
      .filter(
        (pin) =>
          Date.parse(pin.recordedAt) >= viewedAt - Number(filter.days) * 86400000 &&
          pin.cohorts.some(
            ({ scope: { context } }) =>
              (!filter.engine || context.engine === filter.engine) &&
              (!filter.promptId || context.promptId === filter.promptId),
          ),
      )
      .map((pin) => ({ action, pin })),
  );
  const samples = trends.samples.filter((sample) => sample.metric === metric);
  const seriesCounts = new Map<string, number>();
  for (const sample of samples)
    seriesCounts.set(sample.cohort, (seriesCounts.get(sample.cohort) ?? 0) + 1);
  const series = [...seriesCounts.keys()].sort(
    (a, b) => (seriesCounts.get(b) ?? 0) - (seriesCounts.get(a) ?? 0),
  );
  const activeSeries = series.includes(selectedSeries) ? selectedSeries : series[0];
  const selected = samples
    .filter((sample) => sample.cohort === activeSeries)
    .sort((a, b) => a.day.localeCompare(b.day));
  const hasScopeFilters = filter.engine !== undefined || filter.promptId !== '';
  const hits = selected.reduce((sum, sample) => sum + sample.value, 0);
  const engineFor = (sample: TrendSample) =>
    sample.engine ??
    observations.find((observation) => observation.id === sample.observationId)?.engine ??
    filter.engine;
  const selectedEngine = selected[0] ? engineFor(selected[0]) : undefined;
  const selectedPrompt = observations.find((item) =>
    selected.some((sample) => sample.observationId === item.id),
  )?.context.promptText;
  const annotationPins = comparisons
    .map(({ pin }) => pin)
    .filter(
      (pin) =>
        Date.parse(pin.recordedAt) >= Date.parse(trends.asOf) - Number(filter.days) * 86400000 &&
        Date.parse(pin.recordedAt) <= Date.parse(trends.asOf) &&
        pin.cohorts.some((cohort) => cohort.keys[metric] === activeSeries),
    );
  const chart: { day: string; value: number | null; observationId: string | null }[] = [];
  const end = new Date(trends.asOf);
  end.setUTCHours(0, 0, 0, 0);
  for (let offset = Number(filter.days); offset >= 0; offset--) {
    const day = new Date(end.getTime() - offset * 86400000).toISOString().slice(0, 10);
    const sample = selected.find((sample) => sample.day === day);
    chart.push({
      day,
      value: sample ? sample.value * 100 : null,
      observationId: sample?.observationId ?? null,
    });
  }
  for (const pin of annotationPins) {
    const day = pin.recordedAt.slice(0, 10);
    if (!chart.some((point) => point.day === day))
      chart.push({ day, value: null, observationId: null });
  }
  chart.sort((a, b) => a.day.localeCompare(b.day));
  const tickCount = Math.min(5, chart.length);
  const summaryTicks = Array.from({ length: tickCount }, (_, index) => {
    const position = Math.round((index * (chart.length - 1)) / Math.max(1, tickCount - 1));
    return chart[position]?.day;
  }).filter((day) => day !== undefined);
  return (
    <section className={chartPanel} aria-label="Visibility over time">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-1">
            <h2 className="text-section-title text-foreground">Visibility over time</h2>
            <WorkspaceModal
              title="Measurement details"
              trigger={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="w-11 sm:w-6"
                  aria-label="Measurement details"
                >
                  <Info className="size-4 text-muted-foreground" aria-hidden="true" />
                </Button>
              }
            >
              <dl className="divide-y text-sm">
                <div className="flex items-baseline justify-between gap-3 pb-2.5">
                  <dt className="text-muted-foreground">Metric</dt>
                  <dd className="text-right font-medium">{metricLabels[metric]}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-3 py-2.5">
                  <dt className="text-muted-foreground">Sampling</dt>
                  <dd className="text-right font-medium">First eligible answer per UTC day</dd>
                </div>
                <div className="flex items-baseline justify-between gap-3 pt-2.5">
                  <dt className="text-muted-foreground">Selected series</dt>
                  <dd className="text-right font-medium">
                    {selected.length} daily {selected.length === 1 ? 'sample' : 'samples'}
                  </dd>
                </div>
              </dl>
              <Disclosure label="View methodology" className="mt-4">
                <p>{trends.method}</p>
                <p>
                  Different prompt versions, configurations or reported models use separate series.
                  Action pins appear only on an affected series.
                </p>
                <p>
                  {trends.captures} captures · {trends.classifiedCaptures} usable classifications ·{' '}
                  {trends.version}
                </p>
              </Disclosure>
            </WorkspaceModal>
          </div>
          <p className={`mt-1 ${small}`}>
            {metricLabels[metric]}
            {selectedEngine && ` · ${geoSurfaces[selectedEngine].label}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onTrendsPage && selected.length > 1 && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setTableView(!tableView);
              }}
            >
              {tableView ? 'Show chart' : 'Show table'}
            </Button>
          )}
          {!onTrendsPage && (
            <Button variant="ghost" size="sm" asChild>
              <Link to={`/app/trends?${filter.query}`}>View trends</Link>
            </Button>
          )}
          <WorkspaceModal
            title="Metric & series"
            trigger={
              <Button size="sm" variant="outline">
                Metric &amp; series
              </Button>
            }
            open={metricOpen}
            onOpenChange={setMetricOpen}
          >
            <ChoiceList
              label="Metric"
              value={metric}
              onChange={(value) => {
                setMetric(value as GeoMetric);
              }}
              options={Object.entries(metricLabels).map(([value, label]) => ({ value, label }))}
            />
            <div className="my-4 space-y-2">
              <p className="text-sm font-medium">Date labels</p>
              <ChoiceButtons
                label="Date labels"
                value={dateLabels}
                onChange={setDateLabels}
                options={[
                  { value: 'summary', label: 'Summary' },
                  { value: 'daily', label: 'Daily' },
                ]}
              />
            </div>
            {series.length > 0 && (
              <ChoiceList
                label="Comparable series"
                searchable
                value={activeSeries ?? ''}
                onChange={setSelectedSeries}
                options={series.map((value, index) => {
                  const count = samples.filter((sample) => sample.cohort === value).length;
                  const capture = observations.find((observation) =>
                    samples.some(
                      (sample) =>
                        sample.cohort === value && sample.observationId === observation.id,
                    ),
                  );
                  return {
                    value,
                    label: `Series ${String(index + 1)} · ${capture ? `${geoSurfaces[capture.engine].label} · ${capture.context.promptText}` : (samples.find((sample) => sample.cohort === value)?.day ?? 'Saved context')} · ${String(count)} daily ${count === 1 ? 'sample' : 'samples'}`,
                  };
                })}
              />
            )}
          </WorkspaceModal>
        </div>
      </div>
      {selectedPrompt && (
        <p className="line-clamp-2 break-words text-sm text-foreground" title={selectedPrompt}>
          <span className="mr-1.5 text-muted-foreground">Prompt</span>
          {selectedPrompt}
        </p>
      )}
      {selected.length > 0 && (tableView || selected.length === 1) ? (
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Results for the selected series</caption>
          <thead className="bg-surface-subtle text-meta text-muted-foreground">
            <tr>
              <th scope="col" className="p-2">
                Day (UTC)
              </th>
              <th scope="col" className="p-2">
                Result
              </th>
              <th scope="col" className="p-2">
                Evidence
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {selected.map((sample) => (
              <tr key={sample.day}>
                <td className="whitespace-nowrap p-2 tabular-nums">{sample.day}</td>
                <td className="p-2">{sample.value ? 'Present' : 'Absent'}</td>
                <td className="p-2">
                  <Link
                    className="text-primary hover:underline"
                    to={`/app/observations/${encodeURIComponent(sample.observationId)}`}
                    state={{ returnTo: location.pathname + location.search }}
                  >
                    View answer
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : selected.length > 0 ? (
        <div
          className={onTrendsPage ? 'relative h-60' : 'relative min-h-36 flex-1'}
          role="img"
          aria-label={`${metricLabels[metric]} for selected comparable series. ${String(hits)} of ${String(selected.length)} eligible daily samples.`}
        >
          <div className="absolute inset-0">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chart} margin={{ top: 12, right: 10, bottom: 0, left: -22 }}>
                <CartesianGrid stroke="var(--border)" strokeDasharray="3 4" vertical={false} />
                <XAxis
                  dataKey="day"
                  ticks={dateLabels === 'summary' ? summaryTicks : undefined}
                  interval="preserveStartEnd"
                  minTickGap={dateLabels === 'summary' ? 14 : 5}
                  tick={{ fontSize: 12, fill: 'var(--muted-foreground)' }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(day: string) => axisDate.format(new Date(`${day}T00:00:00Z`))}
                  padding={{ left: 12, right: 18 }}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 100]}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: 'var(--muted-foreground)' }}
                  tickFormatter={(value) => `${String(value)}%`}
                />
                <Tooltip
                  formatter={(value) => `${String(value)}%`}
                  contentStyle={{ borderRadius: 8, borderColor: 'var(--border)', fontSize: 13 }}
                />
                <Line
                  type="linear"
                  dataKey="value"
                  name={metricLabels[metric]}
                  stroke="var(--color-primary)"
                  strokeWidth={2}
                  dot={{ r: 4 }}
                  isAnimationActive={false}
                  connectNulls={false}
                />
                {annotationPins
                  .filter((pin) => chart.some((point) => point.day === pin.recordedAt.slice(0, 10)))
                  .map((pin) => (
                    <ReferenceLine
                      key={pin.eventId}
                      x={pin.recordedAt.slice(0, 10)}
                      stroke="var(--color-chart-2)"
                      strokeDasharray="4 3"
                      label={{ value: 'Action', fontSize: 12 }}
                    />
                  ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      ) : (
        <div className={chartPlaceholder}>
          <FileSearch className="size-5 text-muted-foreground" aria-hidden="true" />
          <p className="text-sm font-medium text-foreground">
            {trends.captures
              ? 'No eligible daily samples for this metric'
              : 'No answers in this scope'}
          </p>
          {hasScopeFilters ? (
            <Button
              variant="link"
              size="sm"
              className="h-auto min-h-8 px-1"
              onClick={() => {
                const next = new URLSearchParams(filter.params);
                for (const key of ['engine', 'promptId', 'cursor', 'observation']) next.delete(key);
                filter.setParams(next);
              }}
            >
              Clear filters
            </Button>
          ) : trends.samples.length > 0 ? (
            <Button
              variant="link"
              size="sm"
              className="h-auto min-h-8 px-1"
              onClick={() => {
                setMetricOpen(true);
              }}
            >
              Choose a metric
            </Button>
          ) : (
            <Button variant="link" size="sm" className="h-auto min-h-8 px-1" asChild>
              <Link to={trends.captures ? `/app/observations?${filter.query}` : '/app/questions'}>
                {trends.captures ? 'Review saved answers' : 'Review monitoring prompts'}
              </Link>
            </Button>
          )}
        </div>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-2 border-t pt-3">
        {selected.length > 0 && (
          <p className={`min-w-0 flex-1 basis-36 ${small}`}>
            <span className="font-medium text-foreground">
              {hits} of {selected.length} daily {selected.length === 1 ? 'sample' : 'samples'}
            </span>
            {selected.length === 1 && <span className="block">More checks needed for a trend</span>}
          </p>
        )}
        {selected.length > 0 && (
          <WorkspaceModal
            title="Inspect daily sample evidence"
            trigger={
              <Button variant="outline" size="sm">
                Daily samples
              </Button>
            }
            wide
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className={small}>
                {selected.length} eligible daily {selected.length === 1 ? 'sample' : 'samples'} in
                this series
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  downloadTrendReport({
                    samples: selected,
                    label: metricLabels[metric],
                    days: filter.days,
                    asOf: trends.asOf,
                    engineFor,
                  });
                }}
              >
                <Download className="size-4" aria-hidden="true" /> Export CSV
              </Button>
            </div>
            <ul className="space-y-2">
              {selected.map((sample) => (
                <li key={`${sample.cohort}-${sample.day}`} className={small}>
                  {sample.day} · {sample.value ? 'Present' : 'Absent'} ·{' '}
                  <Link
                    className="text-primary hover:underline"
                    to={`/app/observations/${encodeURIComponent(sample.observationId)}`}
                    state={{ returnTo: location.pathname + location.search }}
                  >
                    Original daily answer
                  </Link>
                </li>
              ))}
            </ul>
          </WorkspaceModal>
        )}
        <ActionPins
          comparisons={comparisons}
          loading={actionReports.some((report) => !report)}
          error={actionReports.find((report) => report?.error)?.error ?? null}
        />
      </div>
      {scopedActions.map((action) => (
        <ComparisonReader key={comparisonKey(action)} action={action} onRead={saveReport} />
      ))}
    </section>
  );
}
interface ComparisonReport {
  data: GeoPinMeasurement[] | null;
  error: Error | null;
}

const comparisonKey = (action: GeoAction) => `${action.id}:${String(action.revision)}`;
const comparisonEndpoint = (action: GeoAction) =>
  `/geo/actions/${encodeURIComponent(action.id)}/measurements`;

function ComparisonReader({
  action,
  onRead,
}: {
  action: GeoAction;
  onRead: (key: string, report: ComparisonReport) => void;
}) {
  const { data, error, loading } = useResource<GeoPinMeasurement[]>(comparisonEndpoint(action));
  const key = comparisonKey(action);
  useEffect(() => {
    if (!loading) onRead(key, { data, error });
  }, [data, error, loading, key, onRead]);
  return null;
}

function Disclosure({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <details className={className}>
      <summary className="group flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 rounded-md px-2 text-sm font-medium text-primary hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-ring sm:min-h-8 [&::-webkit-details-marker]:hidden">
        {label}
        <ChevronDown
          className="size-3.5 transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <div className={`mt-2 space-y-2 rounded-md bg-surface-subtle p-3 ${small}`}>{children}</div>
    </details>
  );
}

function ActionPins({
  comparisons,
  loading,
  error,
}: {
  comparisons: { action: GeoAction; pin: GeoPinMeasurement }[];
  loading: boolean;
  error: Error | null;
}) {
  return (
    <WorkspaceModal
      title="Action pins & comparisons"
      trigger={
        <Button variant="outline" size="sm">
          <MapPin className="size-4" aria-hidden="true" />
          View comparisons
        </Button>
      }
      contentClassName="sm:max-w-[680px]"
    >
      <div className="space-y-3">
        <ErrorNotice error={error} />
        {loading && <StateBlock variant="loading" title="Loading comparisons…" rows={2} />}
        {!loading && !error && comparisons.length === 0 && (
          <StateBlock
            variant="empty"
            description="No completed actions in this period."
            className="py-6"
            primaryAction={
              <Button variant="outline" size="sm" asChild>
                <Link to="/app/playbook">Open Playbook</Link>
              </Button>
            }
          />
        )}
        {[...comparisons]
          .sort((a, b) => b.pin.recordedAt.localeCompare(a.pin.recordedAt))
          .map(({ action, pin }) => (
            <ComparisonCard key={pin.eventId} action={action} pin={pin} />
          ))}
      </div>
    </WorkspaceModal>
  );
}

const rate = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 });
const change = new Intl.NumberFormat('en', { signDisplay: 'exceptZero', maximumFractionDigits: 1 });
const comparisonDate = (date: string) => axisDate.format(new Date(date));

function ComparisonCard({ action, pin }: { action: GeoAction; pin: GeoPinMeasurement }) {
  const { pathname, search } = useLocation();
  const waiting =
    !pin.windowComplete && pin.metrics.every(({ afterSamples }) => afterSamples === 0);
  const observationIds = Array.from(
    new Set(pin.metrics.flatMap((metric) => metric.observationIds)),
  );
  return (
    <article className="min-w-0 rounded-lg border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-2 px-3 py-3 sm:px-4">
        <div className="min-w-0">
          <h3 className="break-words text-sm font-medium">
            <Link
              className="rounded-sm hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
              to={`/app/playbook/${encodeURIComponent(action.id)}`}
            >
              {action.title}
            </Link>
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {comparisonDate(pin.beforeWindow.from)}–{comparisonDate(pin.afterWindow.to)} UTC
          </p>
        </div>
        {(waiting || !pin.windowComplete) && (
          <Badge variant="secondary">
            {waiting ? 'Waiting for follow-up' : 'Follow-up in progress'}
          </Badge>
        )}
      </div>
      <table aria-label="Visibility before and after" className="w-full border-y text-xs">
        <thead className="bg-surface-subtle text-meta text-muted-foreground">
          <tr>
            <th scope="col" className="px-2 py-2 text-left sm:px-4">
              Metric
            </th>
            <th scope="col" className="px-2 py-2 text-right">
              Before
            </th>
            <th scope="col" className="px-2 py-2 text-right">
              After
            </th>
            <th scope="col" className="px-2 py-2 text-right sm:px-4">
              Change
            </th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {pin.metrics.map((metric) => {
            const { before, after, outcome, limitedData } = metric;
            const delta =
              before === null || after === null || outcome === 'inconclusive' || limitedData
                ? null
                : (after - before) * 100;
            const color =
              delta === null || delta === 0
                ? 'text-muted-foreground'
                : delta > 0
                  ? 'text-success'
                  : 'text-danger';
            return (
              <tr key={metric.metric}>
                <th scope="row" className="px-2 py-2 text-left font-medium sm:px-4">
                  {metricLabels[metric.metric]}
                </th>
                <td className="px-2 py-2 text-right tabular-nums">
                  {before === null ? '—' : rate.format(before)}
                </td>
                <td className="px-2 py-2 text-right tabular-nums">
                  {after === null ? '—' : rate.format(after)}
                </td>
                <td className={`px-2 py-2 text-right tabular-nums sm:px-4 ${color}`}>
                  {delta !== null
                    ? `${change.format(delta)} pp`
                    : waiting
                      ? '—'
                      : limitedData
                        ? 'Limited data'
                        : 'Inconclusive'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <Disclosure label="View evidence" className="px-2 py-1.5 sm:px-3">
        <p className="whitespace-pre-wrap break-words text-sm text-foreground">
          {pin.changeDescription}
        </p>
        {pin.changeUrl && <SafeSource url={pin.changeUrl}>Implemented change</SafeSource>}
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <dt>Work completed</dt>
          <dd>{time(pin.implementedAt)}</dd>
          <dt>Recorded</dt>
          <dd>{time(pin.recordedAt)}</dd>
          <dt>Before window</dt>
          <dd>
            {time(pin.beforeWindow.from)} – {time(pin.beforeWindow.to)}
          </dd>
          <dt>After window</dt>
          <dd>
            {time(pin.afterWindow.from)} – {time(pin.afterWindow.to)}
          </dd>
        </dl>
        <ul className="space-y-1">
          {pin.metrics.map((metric) => (
            <li key={metric.metric}>
              {metricLabels[metric.metric]} · {metric.beforeSamples} before · {metric.afterSamples}{' '}
              after
              {!metric.scopeComplete && ' · incomplete scope'}
            </li>
          ))}
        </ul>
        <p>Differences show correlation across saved answers.</p>
        {pin.limitations.map((note) => (
          <p key={note}>{note}</p>
        ))}
        {observationIds.length > 0 && (
          <ul className="flex flex-wrap gap-x-3 gap-y-2">
            {observationIds.map((id, index) => (
              <li key={id}>
                <Link
                  className="font-medium text-primary hover:underline"
                  to={`/app/observations/${encodeURIComponent(id)}`}
                  state={{ returnTo: pathname + search }}
                >
                  Original answer {index + 1}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Disclosure>
    </article>
  );
}

function PinMeasurements({ action }: { action: GeoAction }) {
  const { data, error, loading } = useResource<GeoPinMeasurement[]>(comparisonEndpoint(action));
  return (
    <div className="space-y-3">
      <ErrorNotice error={error} />
      {loading && <StateBlock variant="loading" title="Loading comparisons…" />}
      {data?.length === 0 && <p className={small}>No completed work recorded.</p>}
      {data?.map((pin) => (
        <ComparisonCard key={pin.eventId} action={action} pin={pin} />
      ))}
    </div>
  );
}

function EnginePerformance({
  trends,
  engine,
  configuredEngines,
}: {
  trends: ReturnType<typeof useResource<GeoTrends>>;
  engine?: GeoEngine | null;
  configuredEngines: GeoEngine[];
}) {
  const reports = new Map(trends.data?.engineMentions?.map((report) => [report.engine, report]));
  const visibleEngines = engine
    ? [engine]
    : [...new Set([...configuredEngines, ...reports.keys()])];
  const percentage = new Intl.NumberFormat(undefined, {
    style: 'percent',
    maximumFractionDigits: 1,
  });
  return (
    <section className={`${box} flex flex-col gap-4`} aria-labelledby="engine-performance-title">
      <div>
        <h2 id="engine-performance-title" className="text-section-title text-foreground">
          Performance by engine
        </h2>
        <p className={`mt-1 ${small}`}>Brand mentions in eligible answers</p>
      </div>
      {trends.loading ? (
        <StateBlock variant="loading" title="Loading engine performance…" />
      ) : !visibleEngines.length ? (
        <StateBlock
          variant={trends.error ? 'error' : 'empty'}
          title={trends.error ? 'Engine data unavailable' : 'No engine data yet'}
          description={
            trends.error
              ? 'Reload the page to try again.'
              : 'Results per engine show here after your first check.'
          }
          className="py-6"
        />
      ) : (
        <>
          <ul className="flex flex-1 flex-col divide-y">
            {visibleEngines.map((key) => {
              const report = trends.error ? undefined : reports.get(key);
              const rate = report?.samples ? report.mentions / report.samples : null;
              return (
                <li
                  key={key}
                  className="flex flex-1 flex-col justify-center gap-2 py-2 first:pt-0 last:pb-0"
                >
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="flex min-w-0 items-center gap-2 text-foreground">
                      <EngineIcon engine={key} className="size-4" />
                      {geoSurfaces[key].label}
                    </span>
                    <span
                      className="flex shrink-0 items-baseline gap-2 font-medium tabular-nums"
                      title={
                        report
                          ? `${String(report.mentions)} of ${String(report.samples)} eligible samples`
                          : 'No eligible samples'
                      }
                    >
                      {report && report.samples > 0 && (
                        <span aria-hidden className="text-xs font-normal text-muted-foreground">
                          {report.mentions}/{report.samples}
                        </span>
                      )}
                      {rate === null ? '—' : percentage.format(rate)}
                      {report && (
                        <span className="sr-only">
                          {' '}
                          ({report.mentions} of {report.samples} eligible samples)
                        </span>
                      )}
                    </span>
                  </div>
                  {rate !== null && report && (
                    <div
                      className="ml-6 h-1 overflow-hidden rounded-full bg-surface-hover"
                      aria-hidden="true"
                    >
                      <div
                        className="h-full bg-primary"
                        style={{ width: `${String(rate * 100)}%` }}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {trends.error && (
            <StateBlock
              variant="error"
              title="Engine data unavailable"
              description="Reload the page to try again."
              className="py-4"
            />
          )}
          {!trends.error && !reports.size && (
            <StateBlock
              variant="empty"
              title="No eligible samples yet"
              description="Rates show once an engine returns an answer that can be scored."
              className="py-4"
            />
          )}
        </>
      )}
    </section>
  );
}

export function GeoOverview({
  monitoringSettings,
}: {
  monitoringSettings: ReturnType<typeof useResource<GeoSettings>>;
}) {
  const configuredEngines = monitoringSettings.data?.engines ?? [];
  const { data } = useOutletContext<WorkspaceContext>();
  const trial = useTrialStatus(Boolean(data.project) && !data.canScan && !fixtureMode().requested);
  const trialState = trial.data?.state;
  const trialVisible =
    (trialState !== undefined && trialState !== 'unavailable') ||
    trial.data?.reason === 'capacity' ||
    trial.data?.reason === 'paused' ||
    trial.data?.reason === 'unverified';
  const filter = useEvidenceFilter();
  const observations = useResource<GeoObservationPage>(`/geo/observations?${filter.query}`, true);
  const trends = useResource<GeoTrends>(`/geo/trends?${filter.query}`);
  const actions = useResource<GeoAction[]>('/geo/actions', true);
  const analyses = useResource<GeoAnalysis[]>('/geo/analyses', true);
  const completedAnalyses =
    analyses.data
      ?.filter((analysis) => analysis.state === 'completed')
      .map((analysis) => `${analysis.id}:${analysis.completedAt ?? ''}`)
      .join(',') ?? '';
  const previousAnalyses = useRef<string | null>(null);
  const reloadTrends = trends.reload;
  useEffect(() => {
    if (previousAnalyses.current !== null && previousAnalyses.current !== completedAnalyses)
      void reloadTrends();
    previousAnalyses.current = completedAnalyses;
  }, [completedAnalyses, reloadTrends]);
  const [selected, setSelected] = useState('');
  const proof =
    observations.data?.observations.find((o) => o.id === selected) ??
    observations.data?.observations[0];
  const scopeEnd = Date.parse(trends.data?.asOf ?? new Date().toISOString());
  const scopeStart = scopeEnd - Number(filter.days) * 86_400_000;
  const jobs = reportActions(actions.data ?? [], {
    from: scopeStart,
    to: scopeEnd,
    engine: filter.engine,
    promptId: filter.promptId,
  }).map(({ action }) => action);
  const latestCapture = observations.data?.observations[0]?.capturedAt;
  useGuideMilestone(
    latestCapture ? 3 : trialVisible ? (trialState === 'active' ? 2 : 1) : null,
    trialVisible,
  );
  const metrics = summarizeVisibility(trends.data?.samples ?? []);
  const brand = metrics.find((metric) => metric.metric === 'mention');
  const brandProof = trends.data?.samples
    .filter((sample) => sample.metric === 'mention')
    .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))[0];
  const peerProof = observations.data?.observations.find((observation) => {
    if (observation.capture.quality !== 'complete') return false;
    const result = analyses.data?.find(
      (analysis) => analysis.observationId === observation.id && analysis.state === 'completed',
    )?.classification;
    return (
      result?.scope === 'complete' &&
      result.answerQuality === 'usable' &&
      result.brandPresence === 'absent' &&
      result.competitors.some(
        (item) => item.stance === 'recommended' || item.stance === 'conditional_recommendation',
      )
    );
  });
  const evidenceError = observations.error ?? trends.error ?? actions.error ?? analyses.error;
  if (!data.project) return <Navigate to="/app/onboarding" replace />;
  function refreshEvidence() {
    void observations.reload();
    void trends.reload();
    void actions.reload();
    void analyses.reload();
  }
  return (
    <section className="space-y-3">
      <GeoMonitor
        compact
        heading={
          <div className="flex min-w-0 items-center gap-1">
            <WorkspaceHeading title="Overview" />
            <Button
              variant="ghost"
              size="icon"
              aria-label="Refresh saved evidence"
              title="Refresh saved evidence"
              className="text-muted-foreground"
              onClick={refreshEvidence}
            >
              <RefreshCw className="size-4" aria-hidden="true" />
            </Button>
          </div>
        }
        headerActions={
          <>
            <EvidenceFilters filter={filter} />
            {Boolean(trends.data?.captures) && (
              <Button variant="outline" asChild>
                <Link to={`/app/report?${filter.query}`}>
                  <Download className="size-4" aria-hidden /> Export report
                </Link>
              </Button>
            )}
          </>
        }
        onComplete={() => {
          refreshEvidence();
          void trial.reload();
        }}
        trialStatus={
          trialVisible ? (
            <div data-trial-status tabIndex={-1}>
              <TrialStatus trial={trial} />
            </div>
          ) : undefined
        }
        monitoringSettings={monitoringSettings}
        checkingWorkspace={observations.loading && !filter.engine && !filter.promptId}
        emptyWorkspace={
          observations.data?.observations.length === 0 &&
          !evidenceError &&
          !filter.engine &&
          !filter.promptId
        }
        dataError={evidenceError}
        retryData={refreshEvidence}
      >
        <div
          className="-mx-3 grid grid-cols-2 gap-x-2 gap-y-3 py-1 lg:mx-0 lg:flex lg:gap-0 lg:divide-x lg:divide-border"
          aria-label="Monitoring summary"
        >
          {metrics.map(({ metric, label, eligible, count }) => (
            <Link
              className={metricLink}
              key={metric}
              to={`/app/trends?${filter.query}&metric=${metric}`}
            >
              <dl>
                <Kpi
                  label={label}
                  footnote={
                    trends.loading
                      ? 'Loading samples'
                      : trends.error
                        ? 'Unavailable'
                        : eligible
                          ? 'Eligible daily samples'
                          : 'No eligible samples'
                  }
                  value={
                    trends.error || !eligible ? null : (
                      <>
                        {count}
                        <span className="text-body text-muted-foreground"> / {eligible}</span>
                      </>
                    )
                  }
                />
              </dl>
            </Link>
          ))}
          <Link
            className={metricLink}
            to="#priority-work-title"
            onClick={() =>
              requestAnimationFrame(() =>
                document.getElementById('priority-work-title')?.scrollIntoView({ block: 'start' }),
              )
            }
          >
            <dl>
              <Kpi
                label="Opportunities"
                footnote="Open Playbook tasks"
                value={actions.error || !actions.data ? null : String(jobs.length)}
              />
            </dl>
          </Link>
        </div>
        {brand && brandProof && !trends.error && (
          <section
            className="flex flex-wrap items-center justify-between gap-2 border-y py-3 text-body text-text-secondary"
            aria-label="Visibility finding"
          >
            <div className="min-w-0">
              <p className="font-medium text-foreground">
                Your brand appeared in {brand.count} of {brand.eligible} eligible daily{' '}
                {brand.eligible === 1 ? 'sample' : 'samples'}.
              </p>
              {peerProof && (
                <p className={small}>
                  A tracked competitor was recommended in a saved answer that did not mention your
                  brand.
                </p>
              )}
            </div>
            <Link
              className="font-medium text-primary underline-offset-4 hover:underline"
              to={`/app/observations/${encodeURIComponent(peerProof?.id ?? brandProof.observationId)}`}
              state={{ returnTo: `/app/overview?${filter.query}` }}
            >
              Review the evidence
            </Link>
          </section>
        )}
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
          {trends.loading ? (
            <section className={chartPanel} aria-label="Visibility over time">
              <h2 className="text-section-title text-foreground">Visibility over time</h2>
              <div className={chartPlaceholder}>
                <StateBlock variant="loading" title="Loading daily samples…" />
              </div>
            </section>
          ) : trends.data ? (
            <TrendChart
              key={filter.query}
              trends={trends.data}
              actions={actions.data ?? []}
              observations={observations.data?.observations ?? []}
              filter={filter}
            />
          ) : (
            <section className={chartPanel} aria-label="Visibility over time">
              <h2 className="text-section-title text-foreground">Visibility over time</h2>
              <div className={chartPlaceholder}>
                <p className={small}>Trends are unavailable.</p>
                <Button variant="link" size="sm" onClick={() => void trends.reload()}>
                  Retry
                </Button>
              </div>
            </section>
          )}
          <EnginePerformance
            trends={trends}
            engine={filter.engine}
            configuredEngines={configuredEngines}
          />
        </div>
        {proof && (
          <Link
            className="workspace-answer-link"
            to={`/app/observations/${encodeURIComponent(proof.id)}`}
            state={{ returnTo: `/app/overview?${filter.query}` }}
          >
            <EngineIcon engine={proof.engine} className="size-4" />
            <div className="min-w-0 flex-1">
              <p className="text-meta text-muted-foreground">
                {selected && proof.id === selected ? 'Selected answer' : 'Latest capture'} ·{' '}
                {geoSurfaces[proof.engine].label}
              </p>
              <p className="truncate text-sm font-medium text-foreground">
                {proof.context.promptText}
              </p>
              {proof.capture.answerText && (
                <p className="truncate text-sm text-text-secondary">{proof.capture.answerText}</p>
              )}
            </div>
            {latestCapture && (
              <div className="hidden shrink-0 text-right sm:block">
                <span className="block text-sm font-medium text-primary">Inspect result</span>
                <span className="text-xs text-muted-foreground">
                  {selected && proof.id === selected && 'Latest capture '}
                  <time
                    dateTime={latestCapture}
                    title={time(latestCapture)}
                    aria-label={time(latestCapture)}
                  >
                    {relativeTime(latestCapture, true)}
                  </time>
                </span>
              </div>
            )}
            <ArrowRight className="size-4 shrink-0 text-primary" aria-hidden />
          </Link>
        )}
        <section
          className="min-w-0 overflow-hidden rounded-lg border bg-card"
          aria-labelledby="priority-work-title"
        >
          <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3.5 sm:px-[18px]">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="priority-work-title" className="text-section-title text-foreground">
                Priority work
              </h2>
              {actions.data && !actions.error && (
                <Badge variant="secondary">
                  {jobs.length} {jobs.length === 1 ? 'task' : 'tasks'}
                </Badge>
              )}
            </div>
            <Link to="/app/playbook" className="text-sm font-medium text-primary hover:underline">
              Full playbook
            </Link>
          </header>
          <table
            className="overview-priority-table w-full table-fixed text-left text-sm"
            aria-labelledby="priority-work-title"
          >
            <thead className="border-t bg-surface-subtle text-meta text-muted-foreground">
              <tr>
                <th scope="col" className="w-[42%] px-4 py-2.5">
                  Finding
                </th>
                <th scope="col" className="w-[28%] px-4 py-2.5">
                  Evidence
                </th>
                <th scope="col" className="w-[14%] px-4 py-2.5">
                  Priority
                </th>
                <th scope="col" className="w-[16%] px-4 py-2.5">
                  Action
                </th>
              </tr>
            </thead>
            <tbody>
              {actions.loading || actions.error || !jobs.length ? (
                <tr>
                  <td colSpan={4} className="p-4">
                    {actions.loading ? (
                      <StateBlock variant="loading" title="Loading work…" rows={2} />
                    ) : actions.error ? (
                      <Empty>Work is unavailable. Refresh saved evidence to try again.</Empty>
                    ) : (
                      <Empty>No proposed work in this scope.</Empty>
                    )}
                  </td>
                </tr>
              ) : (
                jobs.slice(0, 3).map((action) => (
                  <tr key={action.id} className="border-t align-top hover:bg-surface-subtle">
                    <th scope="row" className="break-words px-4 py-2.5 font-medium text-foreground">
                      {action.title}
                      <span className={`mt-0.5 block font-normal ${small}`}>
                        {actionCopy[action.templateId]?.deliverable ?? action.deliverable}
                      </span>
                    </th>
                    <td data-label="Evidence" className="break-words px-4 py-2.5 tabular-nums">
                      {action.evidenceCount} evidence{' '}
                      {action.evidenceCount === 1 ? 'item' : 'items'}
                    </td>
                    <td data-label="Priority" className="px-4 py-2.5">
                      <Badge variant="secondary" title={action.priorityReason}>
                        {action.priority === 1 ? 'High' : action.priority === 2 ? 'Medium' : 'Low'}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5">
                      <Link
                        className="text-sm font-medium text-primary hover:underline"
                        to={`/app/playbook/${encodeURIComponent(action.id)}`}
                      >
                        View task
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>
        <section className={box} aria-label="Inspect a saved answer">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2>Inspect a saved answer</h2>
            <Link
              to={'/app/observations?' + filter.query}
              className="workspace-text-action text-sm"
            >
              All answers <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </div>
          {observations.loading ? (
            <p role="status" className="mt-2">
              Loading original observations…
            </p>
          ) : observations.error ? (
            <Empty>Saved answers are unavailable. Refresh saved evidence to try again.</Empty>
          ) : !observations.data?.observations.length ? (
            <PeriodEmpty
              days={filter.days}
              engine={filter.engine}
              promptId={filter.promptId || undefined}
              path="/app/overview"
              className="py-6"
            />
          ) : (
            <ul className="divide-y">
              {observations.data.observations.slice(0, 6).map((observation) => (
                <li key={observation.id}>
                  <WorkspaceModal
                    side
                    title="Answer evidence"
                    trigger={
                      <button
                        type="button"
                        aria-pressed={proof?.id === observation.id}
                        className="flex min-h-12 w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-muted"
                        onClick={() => {
                          setSelected(observation.id);
                        }}
                      >
                        <EngineIcon engine={observation.engine} tile />
                        <span className="min-w-0 flex-1">
                          <span className="block break-words text-sm font-medium">
                            {observation.context.promptText}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {geoSurfaces[observation.engine].label} · {time(observation.capturedAt)}{' '}
                            · {words(observation.capture.quality)}
                          </span>
                        </span>
                        <ArrowRight className="size-4 shrink-0" aria-hidden />
                      </button>
                    }
                    footer={
                      <Button variant="outline" asChild>
                        <Link
                          to={
                            '/app/observations/' +
                            encodeURIComponent(observation.id) +
                            '?' +
                            filter.query
                          }
                          state={{ returnTo: '/app/overview?' + filter.query }}
                        >
                          Open full answer <ArrowRight className="size-4" aria-hidden />
                        </Link>
                      </Button>
                    }
                  >
                    <AnswerEvidence observation={observation} />
                  </WorkspaceModal>
                </li>
              ))}
            </ul>
          )}
        </section>
      </GeoMonitor>
    </section>
  );
}
export function GeoTrendsPage() {
  const filter = useEvidenceFilter();
  const trends = useResource<GeoTrends>(`/geo/trends?${filter.query}`);
  const observations = useResource<GeoObservationPage>(`/geo/observations?${filter.query}`);
  const actions = useResource<GeoAction[]>('/geo/actions');
  return (
    <section className="space-y-3">
      <WorkspaceHeading
        title="Trends"
        description="Track AI visibility across comparable daily answers."
      />
      <EvidenceFilters filter={filter} />
      <ScopeLabel filter={filter} />
      <ErrorNotice error={trends.error ?? observations.error ?? actions.error} />
      {trends.loading ? (
        <StateBlock variant="loading" title="Loading trends…" />
      ) : trends.data ? (
        <>
          <KpiStrip className="py-2">
            <Kpi
              label="Saved observations"
              value={trends.data.captures}
              footnote="Captures in the selected period"
            />
            <Kpi
              label="Usable classifications"
              value={trends.data.classifiedCaptures}
              footnote="Complete classifications in this scope"
            />
            <Kpi
              label="Daily mention samples"
              value={trends.data.samples.filter((sample) => sample.metric === 'mention').length}
              footnote="Eligible prompt, engine and day combinations"
            />
          </KpiStrip>
          <div
            className={`grid gap-4 ${(trends.data.engineMentions?.length ?? 0) > 1 ? 'lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]' : ''}`}
          >
            <TrendChart
              trends={trends.data}
              observations={observations.data?.observations ?? []}
              actions={actions.data ?? []}
              filter={filter}
            />
            {(trends.data.engineMentions?.length ?? 0) > 1 && (
              <EnginePerformance trends={trends} configuredEngines={[]} />
            )}
          </div>
        </>
      ) : (
        <StateBlock
          variant="error"
          title="Trends are unavailable"
          description="Refresh to try again."
        />
      )}
    </section>
  );
}
export function AnswerEvidence({ observation }: { observation: GeoObservation }) {
  useGuideMilestone(4);
  return (
    <div className="space-y-4">
      <ObservationProof observation={observation} full />
      {observation.context.competitors.length > 0 && (
        <section aria-label="Competitors tracked for this check" className={box}>
          <h3 className="mb-2 text-sm">Competitors tracked for this check</h3>
          <ul className="flex flex-wrap gap-3">
            {observation.context.competitors.map((competitor) => (
              <li key={competitor.id} className="flex min-w-0 items-center gap-2 text-sm">
                <BrandAvatar
                  name={competitor.name}
                  domain={competitor.domain}
                  entityId={competitor.id}
                />
                <span className="min-w-0 break-words">{competitor.name}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
export function GeoObservations() {
  const filter = useEvidenceFilter();
  const cursor = filter.params.get('cursor');
  const observations = useResource<GeoObservationPage>(
    `/geo/observations?${filter.query}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
  );
  const nextCursor = observations.data?.nextCursor;
  const search = filter.params.get('q') ?? '';
  const query = search.trim().toLowerCase();
  const loaded = observations.data?.observations ?? [];
  useGuideMilestone(loaded.length ? 3 : null);
  const answers = loaded.filter(({ context }) => context.promptText.toLowerCase().includes(query));
  const returnTo = `/app/observations${filter.params.size ? `?${filter.params}` : ''}`;
  return (
    <section className="space-y-3">
      <WorkspaceHeading
        title="Answers"
        description="Review saved AI answers, their sources and capture quality."
      />
      <EvidenceFilters filter={filter} />
      <label className="relative block w-full max-w-sm">
        <span className="sr-only">Search prompts on this page</span>
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="search"
          className="bg-card pl-9"
          placeholder="Search prompts on this page…"
          value={search}
          maxLength={500}
          onChange={(event) => {
            const next = new URLSearchParams(filter.params);
            const value = event.target.value;
            if (value) next.set('q', value);
            else next.delete('q');
            next.delete('observation');
            filter.setParams(next, { replace: true });
          }}
        />
      </label>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ScopeLabel filter={filter} />
        <Link className="workspace-text-action text-xs" to="/app/questions">
          Previous Perplexity answers
        </Link>
      </div>
      <ErrorNotice error={observations.error} />
      {observations.loading ? (
        <StateBlock variant="loading" title="Loading saved AI answers…" rows={5} />
      ) : observations.data ? (
        <>
          {!answers.length ? (
            loaded.length || cursor ? (
              <Empty>
                {loaded.length
                  ? 'No prompts match on this page.'
                  : 'No saved answers in this period and scope.'}
              </Empty>
            ) : (
              <PeriodEmpty
                days={filter.days}
                engine={filter.engine}
                promptId={filter.promptId || undefined}
                path="/app/observations"
                className="py-6"
              />
            )
          ) : (
            <div className="min-w-0 overflow-hidden rounded-lg border bg-card">
              <table className="answers-table w-full table-fixed text-left text-sm">
                <caption className="sr-only">Saved answers in the selected scope</caption>
                <thead className="bg-muted/40">
                  <tr>
                    <th scope="col" className="w-[34%] px-3 py-2">
                      Answer
                    </th>
                    <th scope="col" className="w-[25%] px-3 py-2">
                      Prompt
                    </th>
                    <th scope="col" className="w-[18%] px-3 py-2">
                      Engine
                    </th>
                    <th scope="col" className="w-[12%] px-3 py-2">
                      Capture
                    </th>
                    <th scope="col" className="w-[11%] px-3 py-2">
                      Captured
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {answers.map((observation) => (
                    <tr key={observation.id} className="border-t align-top">
                      <td className="px-3 py-2">
                        <div className="answer-preview line-clamp-2 break-words text-sm">
                          {observation.capture.answerText ? (
                            <AnswerMarkdown text={observation.capture.answerText} preview />
                          ) : observation.capture.quality === 'no_feature' ? (
                            'No AI answer was returned.'
                          ) : (
                            'Answer text unavailable.'
                          )}
                        </div>
                        <Link
                          className="workspace-text-action text-xs"
                          to={`/app/observations/${encodeURIComponent(observation.id)}?${filter.params}`}
                          state={{ returnTo }}
                        >
                          View answer →
                        </Link>
                        <WorkspaceModal
                          side
                          title="Answer evidence"
                          trigger={
                            <Button variant="ghost" size="sm">
                              Preview evidence
                            </Button>
                          }
                        >
                          <AnswerEvidence observation={observation} />
                        </WorkspaceModal>
                        <div>
                          <AnswerSources observation={observation} />
                        </div>
                      </td>
                      <th
                        scope="row"
                        data-label="Prompt"
                        className="break-words px-3 py-2 text-sm font-normal"
                      >
                        {observation.context.promptText}
                      </th>
                      <td className="px-3 py-2" data-label="Engine">
                        <span className="flex items-center gap-2 text-xs">
                          <EngineIcon engine={observation.engine} />
                          {geoSurfaces[observation.engine].label}
                        </span>
                      </td>
                      <td className="px-3 py-2" data-label="Capture">
                        <CaptureBadge quality={observation.capture.quality} />
                      </td>
                      <td className="px-3 py-2 text-xs text-muted-foreground" data-label="Captured">
                        <time dateTime={observation.capturedAt}>
                          {time(observation.capturedAt)}
                        </time>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={small}>
              {query
                ? `${String(answers.length)} of ${String(loaded.length)} answers on this page`
                : `${String(loaded.length)} ${loaded.length === 1 ? 'answer' : 'answers'} on this page`}
            </span>
            <div className="flex gap-2">
              {cursor && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const next = new URLSearchParams(filter.params);
                    next.delete('cursor');
                    filter.setParams(next);
                  }}
                >
                  First page
                </Button>
              )}
              {nextCursor && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const next = new URLSearchParams(filter.params);
                    next.set('cursor', nextCursor);
                    filter.setParams(next);
                  }}
                >
                  Older answers
                </Button>
              )}
            </div>
          </div>
          <WorkspaceModal
            title="Answers by prompt and engine"
            trigger={
              <Button variant="outline" size="sm">
                Answers by prompt and engine
              </Button>
            }
            wide
          >
            <div className="mt-3">
              <PromptMatrix observations={observations.data.observations} />
            </div>
          </WorkspaceModal>
        </>
      ) : (
        <StateBlock
          variant="error"
          title="Saved answers are unavailable"
          description="Refresh to try again."
        />
      )}
    </section>
  );
}
function PromptMatrix({ observations }: { observations: GeoObservation[] }) {
  const { data } = useOutletContext<WorkspaceContext>();
  const [params] = useSearchParams();
  return (
    <section className="min-w-0 space-y-3">
      <h2 className="text-section-title text-foreground">Prompt × engine evidence matrix</h2>
      <p className={small}>
        Latest observation on this loaded page, per prompt and engine. An empty cell means no answer
        on this page; it is not a failed check or brand absence. Open a capture to inspect its
        frozen prompt version.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[600px] text-left text-xs">
          <thead className="bg-surface-subtle text-meta text-muted-foreground">
            <tr className="border-b">
              <th scope="col" className="p-2">
                Prompt
              </th>
              {engines.map((engine) => (
                <th key={engine} scope="col" className="p-2">
                  {geoSurfaces[engine].label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(data.project?.questions ?? []).map((prompt) => (
              <tr key={prompt.id} className="border-b last:border-0">
                <th scope="row" className="max-w-60 p-2 font-medium">
                  {prompt.text}
                </th>
                {engines.map((engine) => {
                  const observation = observations
                    .filter((o) => o.context.promptId === prompt.id && o.engine === engine)
                    .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))[0];
                  return (
                    <td key={engine} className="p-2">
                      {observation ? (
                        <Link
                          className="text-primary hover:underline"
                          to={`/app/observations/${encodeURIComponent(observation.id)}?${params}`}
                        >
                          <CaptureBadge quality={observation.capture.quality} />
                          <span className="mt-1 block whitespace-nowrap text-muted-foreground tabular-nums">
                            {time(observation.capturedAt)}
                          </span>
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">No capture on page</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
const analysisPending = (values: GeoAnalysis[]) =>
  values.some((value) => ['queued', 'running'].includes(value.state));
const analysisLabels = {
  usable: 'Relevant answer',
  irrelevant: 'Off-topic answer',
  refusal: 'No answer provided',
  incomplete: 'Incomplete answer',
  unknown: 'Not determined',
  present: 'Mentioned',
  absent: 'Not mentioned',
  ambiguous: 'Unclear',
  recommended: 'Recommended',
  conditional_recommendation: 'Recommended with conditions',
  neutral_mention: 'Mentioned without a recommendation',
  discouraged: 'Not recommended',
  not_applicable: 'Not applicable',
  supported: 'Supported',
  insufficient: 'Not enough evidence',
  contradicted: 'Conflicting evidence',
  unavailable: 'Not available',
};
const findingTitles = {
  retrieval_problem: 'Check how your brand is found',
  evidence_problem: 'Verify the evidence behind product claims',
  recommendation_fit_problem: 'Review fit with buyer needs',
};
const findingReasons: Record<string, string> = {
  measured_owned_page_obstacle:
    'A page check found an access or indexing issue on your website. Confirm whether it affects this answer engine.',
  brand_and_owned_reference_not_observed:
    'Your brand and website were not found in this saved answer. That alone does not explain why.',
  buyer_evidence_requires_verification:
    'The answer may lack supporting evidence or conflict with product claims. Check the current facts and sources.',
  reported_rejection_or_fit_mismatch:
    'The answer discouraged your brand or suggested a mismatch with buyer requirements. Verify the product details.',
};
const nextCheckLabels: Record<string, string> = {
  inspect_owned_page: 'Review your website',
  verify_engine_applicability: 'Confirm whether the findings apply to this engine',
  verify_current_product_fact: 'Verify current product facts',
  verify_product_limitation: 'Verify the reported product limitation',
};
function AnalysisCard({ analysis, returnTo }: { analysis: GeoAnalysis; returnTo?: string }) {
  const classification = analysis.classification;
  const evidenceGroups: NonNullable<GeoAnalysis['classification']>['evidence'][] = [];
  for (const evidence of classification?.evidence ?? []) {
    const group = evidenceGroups.at(-1);
    // Adjacent classifier chunks can split a Markdown word, link or emphasis marker.
    if (group?.at(-1)?.end === evidence.start) group.push(evidence);
    else evidenceGroups.push([evidence]);
  }
  return (
    <article className={`${box} space-y-3`}>
      <div className="flex flex-wrap justify-between gap-2">
        <h3 className="text-section-title text-foreground">Answer analysis</h3>
        <Badge variant={analysis.state === 'failed' || classification ? 'warning' : 'secondary'}>
          {classification
            ? 'Needs review'
            : analysis.state === 'failed'
              ? 'Analysis unavailable'
              : analysis.state === 'running'
                ? 'Analyzing answer'
                : 'Waiting for analysis'}
        </Badge>
      </div>
      <p className={small}>Requested {time(analysis.createdAt)}</p>
      {classification ? (
        <>
          <div className="grid gap-3 rounded-lg bg-surface-subtle p-4 text-sm sm:grid-cols-2">
            <p>
              Answer relevance:{' '}
              <strong className="font-medium text-foreground">
                {analysisLabels[classification.answerQuality]}
              </strong>
            </p>
            <p>
              Your brand:{' '}
              <strong className="font-medium text-foreground">
                {analysisLabels[classification.brandPresence]}
              </strong>
            </p>
            <p>
              Recommendation:{' '}
              <strong className="font-medium text-foreground">
                {analysisLabels[classification.brandStance]}
              </strong>
            </p>
            <p>
              Source support:{' '}
              <strong className="font-medium text-foreground">
                {analysisLabels[classification.evidenceSupport]}
              </strong>
            </p>
          </div>
          {classification.scope === 'partial' && (
            <p className="text-sm text-warning">
              This analysis covers only part of the saved answer. Review the full answer before
              drawing conclusions.
            </p>
          )}
          {evidenceGroups.length > 0 && (
            <h4 className="text-sm font-medium">Supporting excerpts</h4>
          )}
          {evidenceGroups.map((group) => (
            <blockquote key={group[0]?.id} className="space-y-2 border-l-2 pl-3">
              <AnswerMarkdown text={group.map((evidence) => evidence.quote).join('')} />
            </blockquote>
          ))}
          <div className="space-y-3">
            <h4 className="text-sm font-medium">Findings to review</h4>
            {!analysis.diagnoses.length && (
              <Empty>
                No findings were established from this analysis. This does not rule out issues.
              </Empty>
            )}
            {analysis.diagnoses.map((diagnosis, index) => (
              <div key={`${diagnosis.type}-${String(index)}`} className="border-t pt-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="font-medium text-foreground">
                    {findingTitles[diagnosis.type]}
                  </strong>
                  <Badge variant="outline">
                    {
                      {
                        suspected: 'Possible issue',
                        supported: 'Evidence found',
                        ruled_out: 'Ruled out',
                        unknown: 'Not determined',
                      }[diagnosis.status]
                    }
                  </Badge>
                </div>
                <p className="mt-2">
                  {findingReasons[diagnosis.reasonCode] ??
                    'Review the original answer and supporting sources to assess this finding.'}
                </p>
                {diagnosis.targetUrl && (
                  <SafeSource url={diagnosis.targetUrl}>Target page</SafeSource>
                )}
                {diagnosis.missingChecks.length > 0 && (
                  <p className={`mt-2 ${small}`}>
                    Next checks:{' '}
                    {diagnosis.missingChecks
                      .map((check) => nextCheckLabels[check] ?? 'Review supporting evidence')
                      .join('; ')}
                    .
                  </p>
                )}
              </div>
            ))}
          </div>
          <p className={small}>
            Suggested findings need your review. A saved answer alone does not establish the cause.
          </p>
        </>
      ) : (
        <Empty>
          {analysis.state === 'failed'
            ? 'The analysis could not be completed.'
            : analysis.state === 'running'
              ? 'The saved answer is being analyzed.'
              : 'The saved answer is waiting to be analyzed.'}{' '}
          You can still review the original answer.
        </Empty>
      )}
      <details className="border-t pt-3">
        <summary className="cursor-pointer text-sm font-medium">Analysis details</summary>
        <div className={`mt-3 space-y-3 ${small}`}>
          <p>
            {analysis.model} · {time(analysis.createdAt)} · rubric {analysis.rubricVersion} · policy{' '}
            {analysis.policyVersion} · state {analysis.state}
          </p>
          {analysis.failureCode && <p>Failure code: {analysis.failureCode}</p>}
          {classification && (
            <>
              <p>
                {classification.scope} answer scope · returned model {classification.model} ·
                provider {classification.provider} · ownership {classification.ownershipVersion}
              </p>
              <h4 className="font-medium text-foreground">Assessment criteria</h4>
              {Object.entries(classification.fitByCriterion).map(([criterion, fit]) => (
                <p key={criterion}>
                  {criterion}: {words(fit)}
                </p>
              ))}
              <h4 className="font-medium text-foreground">Evidence references</h4>
              {classification.evidence.map((evidence) => (
                <p key={evidence.id}>
                  Original answer offsets {evidence.start}–{evidence.end} · support probability{' '}
                  {evidence.supportProbability} · evidence {evidence.id}
                </p>
              ))}
              <h4 className="font-medium text-foreground">Persisted diagnoses</h4>
              <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-subtle p-3">
                {JSON.stringify(analysis.diagnoses, null, 2)}
              </pre>
              <h4 className="font-medium text-foreground">Model response</h4>
              <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-subtle p-3">
                {JSON.stringify(classification.native, null, 2)}
              </pre>
              <p>
                Native probabilities express model uncertainty; they are not validated performance
                guarantees.
              </p>
            </>
          )}
          <p>
            Analysis {analysis.id} · input hash {analysis.inputHash ?? 'Unavailable'} ·{' '}
            {analysis.latencyMs === null
              ? 'Latency unavailable'
              : `${String(analysis.latencyMs)} ms`}{' '}
            · estimated cost{' '}
            {analysis.estimatedCostUsd === null
              ? 'Unknown'
              : `$${analysis.estimatedCostUsd.toFixed(6)} USD`}
          </p>
        </div>
      </details>
      <Link
        className="inline-block text-xs text-primary hover:underline"
        to={`/app/observations/${encodeURIComponent(analysis.observationId)}`}
        state={returnTo ? { returnTo } : undefined}
      >
        View original answer
      </Link>
    </article>
  );
}
export function GeoObservationDetail() {
  const location = useLocation();
  const [params] = useSearchParams();
  const parent = answerParent(location.state, params);
  const { observationId = '' } = useParams();
  const path = `/geo/observations/${encodeURIComponent(observationId)}`;
  const observation = useResource<GeoObservation>(path);
  useGuideMilestone(observation.data ? 4 : null);
  const analyses = useResource<GeoAnalysis[]>(`${path}/analyses`, analysisPending);
  const actions = useResource<GeoAction[]>('/geo/actions');
  const checks = useResource<GeoPageCheck[]>(`${path}/page-checks`, true);
  const capabilities = useResource<GeoCapabilities>('/geo/capabilities');
  const mutation = useMutation();
  const [target, setTarget] = useState('');
  const checkedSources =
    observation.data?.capture.sources
      .filter((source) =>
        analyses.data?.some((analysis) =>
          analysis.classification?.sources.some(
            (role) => role.id === source.id && role.role === 'owned',
          ),
        ),
      )
      .map((source) => source.canonicalUrl) ?? [];
  const home = observation.data?.context.brand.domain
    ? `https://${observation.data.context.brand.domain}/`
    : null;
  const targets = Array.from(new Set([...checkedSources, ...(home ? [home] : [])]));
  const chosenTarget = targets.includes(target) ? target : targets[0];
  useEffect(() => {
    if (location.hash !== '#answer-sources' || !observation.data) return;
    const target = document.getElementById('answer-sources');
    target?.scrollIntoView({ block: 'start', behavior: 'instant' });
    target?.focus({ preventScroll: true });
  }, [location.hash, observation.data]);
  const latest = analyses.data?.[0];
  const relatedActions =
    actions.data?.filter((action) =>
      action.scopes.some((scope) => scope.observationId === observationId),
    ) ?? [];
  return (
    <section className="space-y-5">
      <WorkspaceHeading title="Answer details">
        <Link className="text-sm text-primary hover:underline" to={parent.to}>
          Back to {parent.label}
        </Link>
      </WorkspaceHeading>
      <nav
        aria-label="Observation sections"
        className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-primary"
      >
        <a className="text-primary hover:underline" href="#original-evidence">
          Original answer
        </a>
        <a className="text-primary hover:underline" href="#decision-analysis">
          Answer analysis
        </a>
        <a className="text-primary hover:underline" href="#owned-page-checks">
          Owned page checks
        </a>
        <a className="text-primary hover:underline" href="#related-work">
          Related work
        </a>
      </nav>
      <ErrorNotice error={observation.error} />
      {observation.loading ? (
        <StateBlock variant="loading" title="Loading saved answer…" />
      ) : (
        observation.data && <ObservationProof observation={observation.data} full />
      )}
      <section id="decision-analysis" className={`${box} scroll-mt-20 space-y-3`}>
        <h2 className="text-section-title text-foreground">Analyze this answer</h2>
        <ErrorNotice error={capabilities.error ?? analyses.error} />
        <Button
          variant="outline"
          disabled={
            mutation.busy ||
            !observation.data ||
            !capabilities.data?.classifier.available ||
            latest?.state === 'queued' ||
            latest?.state === 'running'
          }
          onClick={() =>
            void mutation.run(async () => {
              await api(`${path}/analyses`, { requestId: crypto.randomUUID() });
              await analyses.reload();
              notify('info', 'Answer analysis requested');
            }, 'Could not request analysis')
          }
        >
          {latest ? 'Reanalyse stored answer' : 'Analyse stored answer'}
        </Button>
        <p className={small}>
          {capabilities.data?.classifier.available
            ? 'Uses processing allowance to analyze the saved answer without running a new monitoring check.'
            : (capabilities.data?.classifier.reason ?? 'Checking analysis availability…')}{' '}
          Review the findings before acting.
        </p>
        {analyses.loading && <StateBlock variant="loading" title="Loading analysis history…" />}
        {analyses.data?.length === 0 && (
          <StateBlock
            variant="empty"
            title="Not analysed yet"
            description="No analysis is available for this answer yet. You can still review the saved answer and its sources."
            className="py-6"
          />
        )}
      </section>
      {analyses.data?.map((analysis) => (
        <AnalysisCard key={analysis.id} analysis={analysis} />
      ))}
      <section
        id="related-work"
        aria-labelledby="related-work-title"
        className="scroll-mt-20 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="related-work-title" className="text-section-title text-foreground">
            Related work
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              disabled={actions.loading}
              onClick={() => void actions.reload()}
            >
              Refresh related work
            </Button>
            <Link className="text-sm text-primary hover:underline" to="/app/playbook">
              All work
            </Link>
          </div>
        </div>
        <p className={small}>
          These tasks include this observation in their supporting scope. Review the brief and
          evidence before acting.
        </p>
        <ErrorNotice error={actions.error} />
        {actions.loading ? (
          <StateBlock variant="loading" title="Loading related work…" />
        ) : relatedActions.length ? (
          <div className="grid gap-3 lg:grid-cols-2">
            {relatedActions.map((action) => (
              <ActionCard key={action.id} action={action} />
            ))}
          </div>
        ) : (
          !actions.error && (
            <Empty>
              No linked task in the currently loaded work. A missing diagnosis does not establish an
              optimisation problem.
            </Empty>
          )
        )}
      </section>
      <section id="owned-page-checks" className={`${box} scroll-mt-20 space-y-3`}>
        <h2 className="text-section-title text-foreground">Owned page checks</h2>
        <p className={small}>
          Check an observed owned source or the frozen brand homepage. A page response does not
          prove search indexing or a retrieval root cause.
        </p>
        <ErrorNotice error={checks.error} />
        {chosenTarget && (
          <Choice
            label="Page to check"
            value={chosenTarget}
            set={setTarget}
            options={targets.map((value) => ({ value, label: value }))}
          />
        )}
        <Button
          variant="outline"
          disabled={mutation.busy || !chosenTarget || !capabilities.data?.pageChecks.available}
          onClick={() =>
            void mutation.run(async () => {
              await api(`${path}/page-checks`, {
                requestId: crypto.randomUUID(),
                target: chosenTarget,
              });
              await checks.reload();
              await analyses.reload();
              notify('success', 'Page check saved');
            }, 'Could not check page')
          }
        >
          Check owned page
        </Button>
        <p className={small}>
          {!capabilities.data?.pageChecks.available
            ? (capabilities.data?.pageChecks.reason ?? 'Checking page-check availability…')
            : !chosenTarget
              ? 'No observed owned target or configured brand homepage.'
              : 'Consumes processing allowance. Stored checks remain available.'}
        </p>
        {checks.data?.length === 0 && <Empty>No page checks recorded.</Empty>}
        {checks.data?.map((check) => (
          <div key={check.id} className="space-y-2 border-t pt-3 text-sm">
            <SafeSource url={check.target}>{check.target}</SafeSource>
            <p>
              {check.status} · {time(check.checkedAt)} · HTTP {check.httpStatus ?? 'unknown'}
            </p>
            <p className={small}>
              Noindex: {check.noindex === null ? 'unknown' : String(check.noindex)} · Robots:{' '}
              {check.robots ?? 'unknown'} · Canonical: {check.canonical ?? 'unknown'}
            </p>
            {check.finalUrl && <p className="break-all text-xs">Final URL: {check.finalUrl}</p>}
            {check.excerpt && (
              <blockquote className="whitespace-pre-wrap break-words border-l-2 pl-3">
                {check.excerpt}
              </blockquote>
            )}
            {check.reason && <p className={small}>{check.reason}</p>}
          </div>
        ))}
      </section>
    </section>
  );
}
export function GeoDiagnoses() {
  const analyses = useResource<GeoAnalysis[]>('/geo/analyses', analysisPending);
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filterDraft, setFilterDraft] = useState({ status: 'all', type: 'all' });
  const search = params.get('q') ?? '';
  const requestedStatus = params.get('status') ?? 'all';
  const requestedType = params.get('type') ?? 'all';
  const statusLabels: Record<string, string> = {
    suspected: 'Possible issue',
    supported: 'Evidence found',
    ruled_out: 'Ruled out',
    unknown: 'Not determined',
    queued: 'Waiting for analysis',
    running: 'Analyzing answer',
    failed: 'Analysis unavailable',
    completed: 'No findings established',
  };
  const status = Object.hasOwn(statusLabels, requestedStatus) ? requestedStatus : 'all';
  const type = Object.hasOwn(findingTitles, requestedType) ? requestedType : 'all';
  const rows = (analyses.data ?? [])
    .flatMap((analysis) => {
      const findings = analysis.diagnoses.length ? analysis.diagnoses : [null];
      return findings.map((finding, index) => {
        const title = finding
          ? findingTitles[finding.type]
          : (statusLabels[analysis.state] ?? 'Review analysis');
        const nextStep = finding
          ? finding.status === 'ruled_out'
            ? 'Review the supporting answer before closing this issue.'
            : (nextCheckLabels[finding.missingChecks[0] ?? ''] ??
              'Review the original answer and supporting sources.')
          : analysis.state === 'completed'
            ? 'Review the saved answer; missing findings do not rule out issues.'
            : analysis.state === 'failed'
              ? 'Open the saved answer to review the analysis failure.'
              : 'You can review the saved answer while analysis is pending.';
        return {
          key: `${analysis.id}-${String(index)}`,
          analysis,
          finding,
          title,
          nextStep,
          status: finding?.status ?? analysis.state,
        };
      });
    })
    .filter(
      (row) =>
        (status === 'all' || row.status === status) &&
        (type === 'all' || row.finding?.type === type) &&
        `${row.title} ${row.finding ? (findingReasons[row.finding.reasonCode] ?? '') : ''} ${row.nextStep}`
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    );
  const totalPages = Math.max(1, Math.ceil(rows.length / 25));
  const requestedPage = Number(params.get('page') ?? 1);
  const page =
    Number.isInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, totalPages) : 1;
  const start = (page - 1) * 25;
  const returnTo = location.pathname + location.search;
  function update(key: string, value: string, replace = false) {
    const next = new URLSearchParams(window.location.search);
    if (!value || value === 'all') next.delete(key);
    else next.set(key, value);
    if (key !== 'page') next.delete('page');
    setExpanded(null);
    setParams(next, { replace });
  }
  const field = 'h-10 min-w-0 max-w-full rounded-lg border bg-card px-2 text-sm';
  const cell = 'min-w-0 break-words px-3 py-2';
  return (
    <section className="space-y-3">
      <WorkspaceHeading
        title="Diagnoses"
        description="Review possible issues and the saved evidence behind each finding."
      >
        <div className="flex items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/app/playbook">
              Action Playbook
              <ArrowRight className="size-3" aria-hidden="true" />
            </Link>
          </Button>
          <Popover>
            <PopoverTrigger asChild>
              <Button size="icon" variant="ghost" aria-label="About diagnoses">
                <Info className="size-4" aria-hidden="true" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="workspace-theme text-sm" aria-label="About diagnoses">
              Suggested findings from saved answers need your review. Missing findings do not rule
              out issues, and a saved answer alone does not establish the cause. Filters apply to
              the latest 100 saved analyses loaded here.
            </PopoverContent>
          </Popover>
        </div>
      </WorkspaceHeading>
      <div className="monitoring-toolbar flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1 basis-48">
          <Search
            className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground"
            aria-hidden="true"
          />
          <span className="sr-only">Search diagnoses</span>
          <input
            className={`${field} w-full pl-9`}
            placeholder="Search findings or next steps…"
            maxLength={500}
            value={search}
            onChange={(event) => {
              update('q', event.target.value, true);
            }}
          />
        </label>
        <WorkspaceModal
          title="Diagnosis filters"
          trigger={
            <Button variant="outline">
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              Filters
            </Button>
          }
          open={filtersOpen}
          onOpenChange={(open) => {
            if (open) setFilterDraft({ status, type });
            setFiltersOpen(open);
          }}
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setFilterDraft({ status: 'all', type: 'all' });
                }}
              >
                Reset
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setFiltersOpen(false);
                }}
              >
                Cancel
              </Button>
              <Button
                onClick={() => {
                  const next = new URLSearchParams(params);
                  for (const [key, value] of Object.entries(filterDraft)) {
                    if (value === 'all') next.delete(key);
                    else next.set(key, value);
                  }
                  next.delete('page');
                  setExpanded(null);
                  setParams(next);
                  setFiltersOpen(false);
                }}
              >
                Apply filters
              </Button>
            </>
          }
        >
          <ChoiceList
            label="Finding status"
            value={filterDraft.status}
            onChange={(status) => {
              setFilterDraft({ ...filterDraft, status });
            }}
            options={[
              { value: 'all', label: 'All statuses' },
              ...Object.entries(statusLabels).map(([value, label]) => ({ value, label })),
            ]}
          />
          <ChoiceList
            label="Finding type"
            value={filterDraft.type}
            onChange={(type) => {
              setFilterDraft({ ...filterDraft, type });
            }}
            options={[
              { value: 'all', label: 'All finding types' },
              ...Object.entries(findingTitles).map(([value, label]) => ({ value, label })),
            ]}
          />
        </WorkspaceModal>
        <ControlTooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Refresh saved diagnoses"
              disabled={analyses.loading || refreshing}
              onClick={() => {
                setRefreshing(true);
                void analyses.reload().finally(() => {
                  setRefreshing(false);
                });
              }}
            >
              <RefreshCw
                className={`size-4 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Refresh saved diagnoses</TooltipContent>
        </ControlTooltip>
      </div>
      <ActiveFilters
        items={[
          ...(status !== 'all'
            ? [
                {
                  key: 'status',
                  label: statusLabels[status] ?? status,
                  onRemove: () => {
                    update('status', 'all');
                  },
                },
              ]
            : []),
          ...(type !== 'all'
            ? [
                {
                  key: 'type',
                  label: findingTitles[type as keyof typeof findingTitles],
                  onRemove: () => {
                    update('type', 'all');
                  },
                },
              ]
            : []),
        ]}
      />
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 overflow-hidden rounded-lg border bg-card">
          {analyses.loading ? (
            <StateBlock variant="loading" title="Loading saved diagnoses…" className="p-4" />
          ) : analyses.error || !analyses.data ? (
            <StateBlock
              variant="error"
              title="Saved diagnoses are unavailable."
              description="Refresh saved diagnoses to try again."
              secondaryAction={
                <Link className="text-sm text-primary hover:underline" to="/app/observations">
                  View saved answers
                </Link>
              }
            />
          ) : !analyses.data.length ? (
            <div className="p-4">
              <Empty>
                No analysis recorded yet.{' '}
                <Link className="text-primary hover:underline" to="/app/observations">
                  View saved answers
                </Link>{' '}
                to review or analyze an answer.
              </Empty>
            </div>
          ) : !rows.length ? (
            <StateBlock variant="empty" description="No diagnoses match these filters." />
          ) : (
            <table className="diagnoses-table w-full table-fixed text-left text-table">
              <caption className="sr-only">
                Findings and analysis statuses in loaded saved analyses
              </caption>
              <thead className="bg-surface-subtle text-meta text-muted-foreground">
                <tr>
                  <th scope="col" className={`${cell} w-[32%]`}>
                    Finding
                  </th>
                  <th scope="col" className={`${cell} w-[15%]`}>
                    Status
                  </th>
                  <th scope="col" className={`${cell} w-[23%]`}>
                    Next step
                  </th>
                  <th scope="col" className={`${cell} w-[14%]`}>
                    Requested
                  </th>
                  <th scope="col" className={`${cell} w-[16%]`}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(start, start + 25).map((row) => {
                  const Icon =
                    row.finding?.type === 'retrieval_problem'
                      ? Globe
                      : row.finding?.type === 'recommendation_fit_problem'
                        ? Target
                        : FileSearch;
                  return (
                    <Fragment key={row.key}>
                      <tr className="border-t align-top hover:bg-surface-subtle">
                        <th scope="row" className={`${cell} font-normal`}>
                          <div className="flex items-start gap-2">
                            <Icon
                              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <span className="font-medium text-foreground">{row.title}</span>
                              {row.finding && (
                                <p className="mt-1 line-clamp-1 text-xs text-muted-foreground sm:line-clamp-2">
                                  {findingReasons[row.finding.reasonCode] ??
                                    'Review the original answer and supporting sources to assess this finding.'}
                                </p>
                              )}
                            </div>
                          </div>
                        </th>
                        <td className={cell} data-label="Status">
                          <Badge
                            variant={
                              row.status === 'supported'
                                ? 'success'
                                : row.status === 'failed' || row.status === 'suspected'
                                  ? 'warning'
                                  : 'secondary'
                            }
                            className="max-w-full whitespace-normal text-left"
                          >
                            {statusLabels[row.status]}
                          </Badge>
                          {row.analysis.classification?.scope === 'partial' && (
                            <span className="mt-1 block text-xs text-warning">
                              Partial analysis
                            </span>
                          )}
                        </td>
                        <td className={cell} data-label="Next step">
                          {row.nextStep}
                        </td>
                        <td className={cell} data-label="Requested">
                          <time
                            dateTime={row.analysis.createdAt}
                            title={time(row.analysis.createdAt)}
                            className="block whitespace-nowrap tabular-nums"
                          >
                            {shortDate(row.analysis.createdAt)}
                            <span className="block text-meta text-muted-foreground">
                              {shortTime(row.analysis.createdAt)}
                            </span>
                          </time>
                        </td>
                        <td className={cell}>
                          <div className="flex flex-wrap items-center gap-x-3">
                            <WorkspaceModal
                              title="Finding details"
                              wide
                              trigger={
                                <Button size="sm" variant="ghost" className="px-0 text-xs">
                                  Details
                                </Button>
                              }
                              open={expanded === row.key}
                              onOpenChange={(open) => {
                                setExpanded(open ? row.key : null);
                              }}
                            >
                              <AnalysisCard analysis={row.analysis} returnTo={returnTo} />
                            </WorkspaceModal>
                            <Link
                              className="inline-flex min-h-8 items-center gap-1 text-xs font-medium text-primary hover:underline"
                              to={`/app/observations/${encodeURIComponent(row.analysis.observationId)}`}
                              state={{ returnTo }}
                            >
                              View answer
                              <ArrowRight className="size-3 shrink-0" aria-hidden="true" />
                            </Link>
                          </div>
                        </td>
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        {analyses.data && !analyses.error && rows.length > 0 && (
          <aside className={`${box} space-y-4`} aria-label="Diagnosis evidence overview">
            <h2 className="text-section-title text-foreground">Evidence in this view</h2>
            <dl className="divide-y text-sm">
              {[
                [
                  'Findings with supporting evidence',
                  rows.filter((row) => row.status === 'supported').length,
                ],
                [
                  'Possible issues to review',
                  rows.filter((row) => row.status === 'suspected').length,
                ],
                ['Saved analyses', analyses.data.length],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3 py-2 first:pt-0 last:pb-0">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-medium text-foreground tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            <p className={small}>
              Open a finding’s details to review its supporting evidence and the next check.
            </p>
          </aside>
        )}
      </div>
      {!analyses.loading && !analyses.error && analyses.data && (
        <footer className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {rows.length ? start + 1 : 0}–{Math.min(start + 25, rows.length)} of {rows.length}{' '}
            results · {analyses.data.length} saved analyses loaded · Review suggested
          </span>
          {totalPages > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => {
                  update('page', String(page - 1));
                }}
              >
                Previous page
              </Button>
              <span>
                Page {page} of {totalPages}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= totalPages}
                onClick={() => {
                  update('page', String(page + 1));
                }}
              >
                Next page
              </Button>
            </div>
          )}
        </footer>
      )}
    </section>
  );
}
const actionCategories = { owned: 'Your website', earned: 'External sources' };
const actionStatuses = {
  proposed: 'Suggested',
  accepted: 'Planned',
  in_progress: 'In progress',
  dismissed: 'Dismissed',
  completed: 'Completed',
};
const actionPriorities = { 1: 'High', 2: 'Medium', 3: 'Low' };
const playbookViews = [
  { value: 'active', label: 'Active' },
  { value: 'completed', label: 'Completed' },
  { value: 'dismissed', label: 'Dismissed' },
  { value: 'all', label: 'All actions' },
] as const;
const taskTabs = ['summary', 'evidence', 'notes', 'follow-up'] as const;
type TaskTab = (typeof taskTabs)[number];

function ActionCard({ action }: { action: GeoAction }) {
  const copy = actionCopy[action.templateId];
  return (
    <Link
      to={`/app/playbook/${encodeURIComponent(action.id)}`}
      className="block min-w-0 space-y-2 rounded-lg border bg-card p-4 transition-colors hover:bg-surface-subtle"
    >
      <div className="flex flex-wrap gap-2">
        <Badge variant={action.category === 'owned' ? 'secondary' : 'outline'}>
          {actionCategories[action.category]}
        </Badge>
        <Badge
          variant={
            action.status === 'completed'
              ? 'success'
              : action.status === 'in_progress'
                ? 'info'
                : 'outline'
          }
        >
          {actionStatuses[action.status]}
        </Badge>
      </div>
      <h3 className="text-sm font-medium text-foreground">{action.title}</h3>
      <p className={small}>{copy?.deliverable ?? action.deliverable}</p>
      <p className={small}>Estimated time: {action.effort}</p>
    </Link>
  );
}
export function GeoPlaybook() {
  const { actionId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const heading = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<{ id: string; scroll: number } | null>(null);
  const rows = useRef(new Map<string, HTMLAnchorElement>());
  const fromList = isPlaybookListState(location.state);
  const overlay = Boolean(actionId && (fromList || params.get('view') === 'dialog'));
  const list = useResource<GeoAction[]>(actionId && !overlay ? null : '/geo/actions', !actionId);
  const requestedStatus = params.get('status');
  const status = playbookViews.find(({ value }) => value === requestedStatus)?.value ?? 'active';
  const scope = status === 'active' ? '' : '?status=' + status;
  const listPath = '/app/playbook' + scope;
  const actions = list.data ?? [];
  const visible = actions
    .filter((action) => {
      if (status === 'all') return true;
      if (status === 'active')
        return action.status !== 'completed' && action.status !== 'dismissed';
      return action.status === status;
    })
    .sort((a, b) => a.priority - b.priority || b.updatedAt.localeCompare(a.updatedAt));
  const reloadList = list.reload;
  const priorAction = useRef(actionId);

  useEffect(() => {
    const previous = priorAction.current;
    priorAction.current = actionId;
    if (previous && !actionId) void reloadList();
  }, [actionId, reloadList]);

  useEffect(() => {
    if (actionId || list.loading || !returnFocus.current) return;
    const frame = requestAnimationFrame(() => {
      const saved = returnFocus.current;
      returnFocus.current = null;
      if (!saved) return;
      const active = document.activeElement;
      // A user can move focus before the closing dialog releases the workspace.
      if (active && active !== document.body && active !== document.getElementById('main')) return;
      const target = rows.current.get(saved.id) ?? heading.current;
      target?.focus({ preventScroll: true });
      window.scrollTo({ top: saved.scroll, behavior: 'instant' });
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [actionId, list.loading]);

  function close() {
    if (fromList) void navigate(-1);
    else {
      if (actionId) returnFocus.current ??= { id: actionId, scroll: window.scrollY };
      void navigate(listPath, { replace: true });
    }
  }

  const detail = actionId && (
    <GeoActionDetailPage
      key={actionId}
      actionId={actionId}
      overlay={overlay}
      listPath={listPath}
      close={close}
    />
  );
  if (actionId && !overlay) return detail;
  return (
    <>
      <section className="space-y-4">
        <div ref={heading} tabIndex={-1}>
          <WorkspaceHeading
            title="Action Playbook"
            description="Review a task’s evidence, record what you change and compare follow-up answers."
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ChoiceButtons
            label="Action status"
            value={status}
            onChange={(next) => {
              setParams(next === 'active' ? {} : { status: next }, { replace: true });
            }}
            options={playbookViews}
          />
          {list.data && !list.error && (
            <p className={small}>
              {visible.length} {visible.length === 1 ? 'task' : 'tasks'}
            </p>
          )}
        </div>
        {list.loading ? (
          <p role="status" className={box}>
            Loading tasks…
          </p>
        ) : list.error ? (
          <div className={box + ' flex flex-wrap items-center justify-between gap-3'}>
            <p role="status" className="text-sm">
              Tasks could not be loaded.
            </p>
            <Button variant="outline" size="sm" onClick={() => void list.reload()}>
              Try again
            </Button>
          </div>
        ) : visible.length ? (
          <ul aria-label="Prioritized tasks" className="divide-y rounded-lg border bg-card">
            {visible.map((action) => (
              <li key={action.id}>
                <Link
                  ref={(element) => {
                    if (element) rows.current.set(action.id, element);
                    else rows.current.delete(action.id);
                  }}
                  to={'/app/playbook/' + encodeURIComponent(action.id) + scope}
                  state={{ playbookList: true }}
                  preventScrollReset
                  onClick={(event) => {
                    if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey)
                      returnFocus.current = { id: action.id, scroll: window.scrollY };
                  }}
                  className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 text-sm transition-colors first:rounded-t-xl last:rounded-b-xl hover:bg-muted/70 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:grid-cols-[minmax(0,1fr)_7.5rem_6rem_auto]"
                >
                  <div className="min-w-0">
                    <p className="font-semibold break-words">{action.title}</p>
                    <p className={small}>
                      {actionCategories[action.category]} · {action.effort}
                    </p>
                  </div>
                  <span className="col-start-1 row-start-2 w-fit rounded-md border px-2 py-0.5 text-xs sm:col-start-2 sm:row-start-1">
                    {actionStatuses[action.status]}
                  </span>
                  <span className="col-start-2 row-start-2 whitespace-nowrap text-xs text-muted-foreground sm:col-start-3 sm:row-start-1">
                    {actionPriorities[action.priority]} priority
                  </span>
                  <ArrowRight
                    className="col-start-2 row-start-1 size-4 justify-self-end text-muted-foreground sm:col-start-4"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>
            {status === 'active'
              ? 'No open tasks. New suggestions appear here after you save and analyze answers.'
              : 'No tasks match this status.'}
          </Empty>
        )}
      </section>
      {overlay && detail}
    </>
  );
}

function GeoActionDetailPage({
  actionId,
  overlay,
  listPath,
  close,
}: {
  actionId: string;
  overlay: boolean;
  listPath: string;
  close: () => void;
}) {
  const formId = useId();
  const path = '/geo/actions/' + encodeURIComponent(actionId);
  const detail = useResource<GeoActionDetail>(path);
  const mutation = useMutation();
  const [params] = useSearchParams();
  const initialTab =
    taskTabs.find((tab) => tab === params.get('tab')) ??
    (params.has('geoRun') ? 'follow-up' : 'summary');
  const [tab, setTab] = useState<TaskTab>(initialTab);
  const dialogBody = useRef<HTMLDivElement>(null);
  const tabList = useRef<HTMLDivElement>(null);
  const [notes, setNotes] = useState<string | null>(null);
  const [editor, setEditor] = useState<'notes' | 'completion' | 'reopen' | null>(null);
  const [description, setDescription] = useState('');
  const [changeUrl, setChangeUrl] = useState('');
  const [implementedAt, setImplementedAt] = useState('');
  const [reopenReason, setReopenReason] = useState('');
  const [extraEvidence, setExtraEvidence] = useState<GeoActionDetail['evidence']>([]);
  const [evidenceCursor, setEvidenceCursor] = useState<string | null>(null);
  const [measurementRevision, setMeasurementRevision] = useState(0);
  const moreEvidenceCursor = evidenceCursor ?? detail.data?.nextEvidenceCursor;
  const action = detail.data?.action;
  const copy = action && actionCopy[action.templateId];
  const brief = action && contentBriefFor(action);
  const origin = detail.data?.events.find(
    (event) => event.kind === 'accepted' && typeof event.details.sourceActionId === 'string',
  );
  const changes =
    detail.data?.events.filter(
      (event) => event.kind === 'completed' || event.kind === 'reopened',
    ) ?? [];
  const promptIds = [...new Set(action?.scopes.map((scope) => scope.context.promptId))];
  const affectedEngines = [...new Set(action?.scopes.map((scope) => scope.context.engine))];
  const returnParams = new URLSearchParams({ tab: 'evidence' });
  const status = params.get('status');
  if (status) returnParams.set('status', status);
  if (overlay) returnParams.set('view', 'dialog');
  const originPath =
    '/app/playbook/' + encodeURIComponent(actionId) + '?' + returnParams.toString();

  const writeIdentity = useRef<{ body: string; requestId: string } | null>(null);
  async function write(endpoint: string, payload: object, method?: 'PATCH') {
    const body = JSON.stringify([endpoint, payload]);
    if (writeIdentity.current?.body !== body)
      writeIdentity.current = { body, requestId: crypto.randomUUID() };
    await api(endpoint, { requestId: writeIdentity.current.requestId, ...payload }, method);
    writeIdentity.current = null;
  }
  async function patch(values: Pick<GeoActionPatch, 'status' | 'checkedIds' | 'notes'>) {
    if (!action) return;
    await write(path, { revision: action.revision, ...values }, 'PATCH');
    await detail.reload();
    if (values.status) notify('success', 'Task updated');
  }
  function selectTab(next: string, focus = false) {
    const selected = taskTabs.find((value) => value === next);
    if (!selected) return;
    setTab(selected);
    dialogBody.current?.scrollTo({ top: 0 });
    if (focus)
      requestAnimationFrame(() =>
        tabList.current?.querySelector<HTMLButtonElement>('[data-state=active]')?.focus(),
      );
  }

  const body = (
    <>
      {!editor && <ErrorNotice error={mutation.error} />}
      {detail.error && (
        <div className="flex flex-wrap items-start gap-2">
          <ErrorNotice error={detail.error} />
          <Button variant="outline" size="sm" onClick={() => void detail.reload()}>
            Try again
          </Button>
        </div>
      )}
      {detail.loading && <p role="status">Loading task…</p>}
      {action && (
        <>
          <header className="space-y-2">
            <p className="text-sm text-muted-foreground">
              {actionCategories[action.category]} · {actionPriorities[action.priority]} priority ·{' '}
              {action.effort}
            </p>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h2 className="min-w-0 text-xl font-semibold break-words">{action.title}</h2>
              <Badge variant={action.status === 'completed' ? 'success' : 'outline'}>
                {actionStatuses[action.status]}
              </Badge>
            </div>
            {(action.targetUrl ?? action.targetDomain) &&
              (action.targetUrl ? (
                <SafeSource url={action.targetUrl}>Page to review</SafeSource>
              ) : (
                <p className="break-words text-sm">{action.targetDomain}</p>
              ))}
          </header>
          <div className="flex flex-wrap items-center gap-2">
            {(action.status === 'proposed' || action.status === 'dismissed') && (
              <Button
                disabled={mutation.busy}
                onClick={() =>
                  void mutation.run(() => patch({ status: 'accepted' }), 'Could not update task')
                }
              >
                Accept action
              </Button>
            )}
            {action.category === 'owned' && detail.data && (
              <GeoFollowUpDialog key={action.id} detail={detail.data} />
            )}
            {action.status !== 'completed' && action.status !== 'dismissed' && (
              <WorkspaceModal
                title="Record your work"
                trigger={<Button variant="outline">Record your work</Button>}
                open={editor === 'completion'}
                onOpenChange={(open) => {
                  if (mutation.busy) return;
                  setEditor(open ? 'completion' : null);
                }}
                footer={
                  <Button type="submit" form={`${formId}-completion`} disabled={mutation.busy}>
                    Complete action
                  </Button>
                }
              >
                <ErrorNotice error={mutation.error} />
                <form
                  id={`${formId}-completion`}
                  className="space-y-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void mutation.run(async () => {
                      await write(`${path}/complete`, {
                        revision: action.revision,
                        changeDescription: description,
                        implementedAt: new Date(implementedAt).toISOString(),
                        ...(changeUrl ? { changeUrl } : {}),
                      });
                      setDescription('');
                      setChangeUrl('');
                      setImplementedAt('');
                      await detail.reload();
                      setEditor(null);
                      selectTab('follow-up');
                      notify('success', 'Work recorded');
                    });
                  }}
                >
                  <label className="block space-y-2 text-sm">
                    Change description
                    <Textarea
                      required
                      minLength={5}
                      maxLength={2000}
                      value={description}
                      onChange={(event) => {
                        setDescription(event.target.value);
                      }}
                    />
                  </label>
                  <label className="block space-y-2 text-sm">
                    Change URL (optional)
                    <Input
                      type="url"
                      placeholder="https://…"
                      maxLength={2000}
                      value={changeUrl}
                      onChange={(event) => {
                        setChangeUrl(event.target.value);
                      }}
                    />
                  </label>
                  <label className="block space-y-2 text-sm">
                    When was the work completed?
                    <Input
                      required
                      type="datetime-local"
                      value={implementedAt}
                      onChange={(event) => {
                        setImplementedAt(event.target.value);
                      }}
                    />
                  </label>
                  <p className={small}>
                    This time uses your local timezone. Completing the task saves a record of your
                    work; it does not run monitoring.
                  </p>
                </form>
              </WorkspaceModal>
            )}
            {action.status === 'completed' && (
              <WorkspaceModal
                title="Reopen work"
                trigger={<Button variant="outline">Reopen work</Button>}
                open={editor === 'reopen'}
                onOpenChange={(open) => {
                  if (mutation.busy) return;
                  setEditor(open ? 'reopen' : null);
                }}
                footer={
                  <Button
                    type="submit"
                    form={`${formId}-reopen`}
                    variant="outline"
                    disabled={mutation.busy}
                  >
                    Reopen action
                  </Button>
                }
              >
                <ErrorNotice error={mutation.error} />
                <form
                  id={`${formId}-reopen`}
                  className="space-y-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void mutation.run(async () => {
                      await write(`${path}/reopen`, {
                        revision: action.revision,
                        reason: reopenReason,
                      });
                      setReopenReason('');
                      await detail.reload();
                      setEditor(null);
                      selectTab('follow-up');
                      notify('success', 'Task reopened');
                    });
                  }}
                >
                  <label className="block space-y-2 text-sm">
                    Reason for reopening
                    <Textarea
                      required
                      minLength={3}
                      maxLength={1000}
                      value={reopenReason}
                      onChange={(event) => {
                        setReopenReason(event.target.value);
                      }}
                    />
                  </label>
                  <p className={small}>Your completion and notes stay available in Follow-up.</p>
                </form>
              </WorkspaceModal>
            )}
            <WorkspaceModal
              title="Edit work notes"
              trigger={
                <Button
                  variant="outline"
                  size="sm"
                  disabled={action.status === 'completed' || action.status === 'dismissed'}
                >
                  Edit notes
                </Button>
              }
              open={editor === 'notes'}
              onOpenChange={(open) => {
                if (mutation.busy) return;
                setEditor(open ? 'notes' : null);
                if (!open) setNotes(null);
              }}
              footer={
                <Button
                  type="submit"
                  form={`${formId}-notes`}
                  variant="outline"
                  size="sm"
                  disabled={
                    mutation.busy ||
                    notes === null ||
                    action.status === 'completed' ||
                    action.status === 'dismissed'
                  }
                >
                  Save notes
                </Button>
              }
            >
              <ErrorNotice error={mutation.error} />
              <form
                id={`${formId}-notes`}
                className="space-y-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void mutation.run(async () => {
                    await patch({ notes: notes ?? action.notes });
                    setNotes(null);
                    setEditor(null);
                    notify('success', 'Notes saved');
                  });
                }}
              >
                <label className="block space-y-2 text-sm">
                  Work notes
                  <Textarea
                    maxLength={2000}
                    value={notes ?? action.notes}
                    disabled={action.status === 'completed' || action.status === 'dismissed'}
                    onChange={(event) => {
                      setNotes(event.target.value);
                    }}
                  />
                </label>
                {action.status !== 'completed' && action.status !== 'dismissed' && (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={mutation.busy}
                    onClick={() =>
                      void mutation.run(async () => {
                        await patch({ status: 'dismissed', notes: notes ?? action.notes });
                        setNotes(null);
                        setEditor(null);
                      })
                    }
                  >
                    Dismiss action
                  </Button>
                )}
              </form>
            </WorkspaceModal>
            {action.status !== 'completed' && action.status !== 'dismissed' && (
              <Button
                variant="ghost"
                disabled={mutation.busy}
                onClick={() =>
                  void mutation.run(
                    () => patch({ status: 'dismissed', notes: notes ?? action.notes }),
                    'Could not update task',
                  )
                }
              >
                Dismiss action
              </Button>
            )}
          </div>
          <Tabs value={tab} onValueChange={selectTab} activationMode="manual" className="gap-0">
            <TabsList
              ref={tabList}
              aria-label="Action brief sections"
              className="grid w-full grid-cols-2 gap-1 group-data-[orientation=horizontal]/tabs:h-auto sm:flex sm:w-fit"
            >
              <TabsTrigger
                value="summary"
                className="h-auto min-h-11 whitespace-normal text-foreground data-[state=active]:bg-nav-active data-[state=active]:font-medium sm:min-h-9 sm:flex-none sm:px-3"
              >
                Summary
              </TabsTrigger>
              <TabsTrigger
                value="evidence"
                className="h-auto min-h-11 whitespace-normal text-foreground data-[state=active]:bg-nav-active data-[state=active]:font-medium sm:min-h-9 sm:flex-none sm:px-3"
              >
                Supporting answers
              </TabsTrigger>
              <TabsTrigger
                value="notes"
                className="h-auto min-h-11 whitespace-normal text-foreground data-[state=active]:bg-nav-active data-[state=active]:font-medium sm:min-h-9 sm:flex-none sm:px-3"
              >
                Notes
              </TabsTrigger>
              <TabsTrigger
                value="follow-up"
                className="h-auto min-h-11 whitespace-normal text-foreground data-[state=active]:bg-nav-active data-[state=active]:font-medium sm:min-h-9 sm:flex-none sm:px-3"
              >
                Follow-up
              </TabsTrigger>
            </TabsList>
            <TabsContent value="summary" className="pt-4">
              <section className="space-y-4">
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold">Why it matters</h3>
                  <p className="text-sm text-muted-foreground">{actionSummary(action.reason)}</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <h3 className="text-sm font-semibold">What to produce</h3>
                    <p className={'mt-1 ' + small}>{copy?.deliverable ?? action.deliverable}</p>
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold">When this task is done</h3>
                    <p className={'mt-1 ' + small}>{copy?.done ?? action.doneCriteria}</p>
                  </div>
                </div>
                {brief && (
                  <section
                    className="space-y-2 rounded-lg border bg-muted/35 p-3 text-sm"
                    aria-label="Content brief"
                  >
                    <h3 className="font-semibold">Content brief</h3>
                    <p>{brief.topic}</p>
                    <p className={small}>
                      {brief.channel} · {brief.format}
                    </p>
                    <ol className="list-decimal space-y-1 pl-5">
                      {brief.outline.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ol>
                    <Button
                      variant="link"
                      className="px-0"
                      onClick={() => {
                        selectTab('evidence', true);
                      }}
                    >
                      Review supporting answers
                    </Button>
                  </section>
                )}
                <fieldset
                  disabled={
                    mutation.busy || action.status === 'completed' || action.status === 'dismissed'
                  }
                  className="min-w-0 space-y-3 border-t pt-3"
                >
                  <legend className="pr-2 text-sm font-semibold">Work checklist</legend>
                  {action.checklist.map((step) => (
                    <label key={step.id} className="flex items-start gap-3 text-sm">
                      <input
                        type="checkbox"
                        className="mt-1 size-4 shrink-0 accent-primary"
                        checked={action.checkedIds.includes(step.id)}
                        onChange={(event) => {
                          const checkedIds = event.target.checked
                            ? [...action.checkedIds, step.id]
                            : action.checkedIds.filter((id) => id !== step.id);
                          void mutation.run(
                            () => patch({ checkedIds, status: 'in_progress' }),
                            'Could not update checklist',
                          );
                        }}
                      />
                      <span>{copy?.checklist[step.id] ?? step.text}</span>
                    </label>
                  ))}
                </fieldset>
                {origin && (
                  <section
                    className={'space-y-2 rounded-lg border p-3 text-sm'}
                    aria-label="Follow-up origin"
                  >
                    <h3 className="font-semibold">Follow-up work</h3>
                    <p>Starting answers selected: {origin.scopes.length}</p>
                    <p>
                      {typeof origin.details.changeDescription === 'string'
                        ? origin.details.changeDescription
                        : ''}
                    </p>
                    <Link
                      className="text-primary underline"
                      to={`/app/playbook/${encodeURIComponent(String(origin.details.sourceActionId))}`}
                    >
                      Previous task history
                    </Link>
                  </section>
                )}
              </section>
            </TabsContent>
            <TabsContent value="evidence" className="pt-4">
              <section className="space-y-3" aria-labelledby={formId + '-evidence'}>
                <h3 id={formId + '-evidence'} className="font-semibold">
                  Saved evidence
                </h3>
                <p className={small}>
                  Review the original answers behind this task. A source appearing alongside a
                  recommendation does not prove it caused that recommendation.
                </p>
                {!detail.data?.evidence.length && (
                  <p className={small}>No supporting answers are available for this task.</p>
                )}
                <ul className="divide-y rounded-lg border px-3">
                  {[...(detail.data?.evidence ?? []), ...extraEvidence].map((evidence) => (
                    <li key={evidence.analysisId} className="py-3 text-sm">
                      <p className="whitespace-pre-wrap break-words">
                        {evidence.scope.context.promptText}
                      </p>
                      <p className={small}>
                        {geoSurfaces[evidence.scope.context.engine].label} ·{' '}
                        {time(evidence.scope.capturedAt)}
                      </p>
                      <Link
                        className="mt-1 inline-flex min-h-10 items-center text-primary underline underline-offset-4"
                        to={'/app/observations/' + encodeURIComponent(evidence.observationId)}
                        state={{ returnTo: originPath }}
                      >
                        View original answer and sources
                      </Link>
                    </li>
                  ))}
                </ul>
                {moreEvidenceCursor && (
                  <Button
                    variant="outline"
                    disabled={mutation.busy}
                    onClick={() =>
                      void mutation.run(async () => {
                        const next = await api<GeoActionDetail>(
                          path + '?cursor=' + encodeURIComponent(moreEvidenceCursor),
                        );
                        setExtraEvidence((previous) => [...previous, ...next.evidence]);
                        setEvidenceCursor(next.nextEvidenceCursor ?? '');
                      }, 'Could not load supporting evidence')
                    }
                  >
                    More supporting evidence
                  </Button>
                )}
              </section>
            </TabsContent>
            <TabsContent value="notes" className="space-y-2 pt-4">
              <h3 className="font-semibold">Work notes</h3>
              <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">
                {action.notes || 'No notes yet'}
              </p>
              <p className="text-xs text-muted-foreground">
                Use Edit notes to record decisions and progress.
              </p>
            </TabsContent>
            <TabsContent value="follow-up" className="space-y-4 pt-4">
              <section className="space-y-3 rounded-lg border p-3">
                <h3 className="font-semibold">Follow-up measurement</h3>
                <p className={small}>
                  Compare answers from before and after your work. New monitoring uses your current
                  questions and settings; changes to either can prevent a direct comparison.
                  Completing a task does not collect a new answer or prove an improvement.
                </p>
                <GeoMonitor
                  promptIds={promptIds}
                  selectedEngines={affectedEngines}
                  onComplete={() => {
                    setMeasurementRevision((value) => value + 1);
                  }}
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setMeasurementRevision((value) => value + 1);
                  }}
                >
                  Refresh saved measurements
                </Button>
                <PinMeasurements
                  key={`${action.id}-${String(action.revision)}-${String(measurementRevision)}`}
                  action={action}
                />
              </section>

              {changes.length > 0 && (
                <section className="space-y-2 text-sm" aria-label="Recorded changes">
                  <h3 className="font-semibold">Recorded changes</h3>
                  <ul className="divide-y rounded-lg border px-3">
                    {changes.map((event) => (
                      <li key={event.id} className="space-y-1 py-3">
                        <p className={small}>
                          {event.kind === 'completed' ? 'Completed' : 'Reopened'} ·{' '}
                          {time(event.recordedAt)}
                        </p>
                        {typeof event.details.changeDescription === 'string' && (
                          <p className="whitespace-pre-wrap break-words">
                            {event.details.changeDescription}
                          </p>
                        )}
                        {typeof event.details.changeUrl === 'string' && (
                          <SafeSource url={event.details.changeUrl}>View the change</SafeSource>
                        )}
                        {typeof event.details.reason === 'string' && (
                          <p className="whitespace-pre-wrap break-words">{event.details.reason}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </TabsContent>
          </Tabs>
        </>
      )}
    </>
  );
  if (!overlay) {
    return (
      <section className="space-y-4">
        <WorkspaceHeading title="Action brief">
          <Button asChild variant="outline" size="sm">
            <Link to={listPath}>All work</Link>
          </Button>
        </WorkspaceHeading>
        <div className={box + ' space-y-4'}>{body}</div>
      </section>
    );
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !mutation.busy && !editor) close();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        showCloseButton={false}
        className="workspace-theme flex max-h-dvh w-full max-w-none flex-col gap-0 overflow-hidden border-0 bg-card p-0 max-sm:inset-0 max-sm:h-dvh max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none sm:max-h-[calc(100dvh-3rem)] sm:max-w-[min(960px,calc(100%-3rem))] sm:border"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
        }}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-2 sm:px-6 sm:py-3">
          <DialogTitle className="text-base font-semibold">Action brief</DialogTitle>
          <Button
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label="Close action brief"
            disabled={mutation.busy}
            onClick={close}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
        <div
          ref={dialogBody}
          className="min-h-0 grow space-y-4 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6"
        >
          {body}
        </div>
      </DialogContent>
    </Dialog>
  );
}
export function GeoCompetitors() {
  const { data } = useOutletContext<WorkspaceContext>();
  const filter = useEvidenceFilter();
  const cursor = filter.params.get('cursor');
  const search = filter.params.get('q') ?? '';
  const observations = useResource<GeoObservationPage>(
    `/geo/observations?${filter.query}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
  );
  const analyses = useResource<GeoAnalysis[]>('/geo/analyses');
  const [refreshing, setRefreshing] = useState(false);
  const loading = observations.loading || analyses.loading;
  const unavailable =
    observations.error !== null || analyses.error !== null || !observations.data || !analyses.data;
  const classified =
    observations.data?.observations.flatMap((observation) => {
      const analysis = analyses.data?.find(
        (row) => row.observationId === observation.id && row.state === 'completed',
      );
      return analysis?.classification
        ? [{ observation, classification: analysis.classification }]
        : [];
    }) ?? [];
  const comparisons = classified.filter(({ observation }) =>
    [
      observation.context.promptText,
      observation.context.brand.name,
      ...observation.context.competitors.map(
        (competitor) => `${competitor.name} ${competitor.domain ?? ''}`,
      ),
    ]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const completeComparisons = comparisons.filter(
    ({ classification }) =>
      classification.scope === 'complete' && classification.answerQuality === 'usable',
  );
  const decidedBrand = completeComparisons.filter(
    ({ classification }) =>
      classification.brandPresence === 'present' || classification.brandPresence === 'absent',
  );
  const brandMentions = decidedBrand.filter(
    ({ classification }) => classification.brandPresence === 'present',
  );
  const configuredCompetitors = data.project?.competitors ?? [];
  const stanceLabels: Record<string, string> = {
    recommended: 'Recommended',
    conditional_recommendation: 'Recommended with conditions',
    neutral_mention: 'Mentioned',
    discouraged: 'Not recommended',
    not_applicable: 'No recommendation',
    unknown: 'Unclear',
  };
  function update(key: string, value: string, replace = false) {
    const next = new URLSearchParams(window.location.search);
    if (!value || value === 'all') next.delete(key);
    else next.set(key, value);
    if (key !== 'cursor' && key !== 'q') next.delete('cursor');
    filter.setParams(next, { replace });
  }
  const field = 'h-10 min-w-0 max-w-full rounded-lg border bg-card px-2 text-sm';
  const cell = 'min-w-0 break-words px-3 py-2';
  return (
    <section className="space-y-2">
      <WorkspaceHeading title="Competitors">
        <div className="flex items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/app/settings#brand-context">Manage competitors</Link>
          </Button>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="About competitor comparisons">
                <Info className="size-4" aria-hidden="true" />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              className="workspace-theme text-sm"
              aria-label="About competitor comparisons"
            >
              Compare your brand and competitors within each saved answer. AI analysis needs review;
              a mention is not a recommendation. Comparisons use the brand context saved with each
              answer. The brand mention rate uses complete comparisons with a clear brand result.
            </PopoverContent>
          </Popover>
        </div>
      </WorkspaceHeading>
      {!loading && !unavailable && (
        <>
          <KpiStrip className="py-2">
            <Kpi label="Answers compared" value={comparisons.length} />
            <Kpi label="Complete comparisons" value={completeComparisons.length} />
            <Kpi
              label="Brand mentions"
              value={
                decidedBrand.length ? (
                  <>
                    {brandMentions.length}
                    <span className="text-body text-muted-foreground">
                      {' '}
                      / {decidedBrand.length}
                    </span>
                  </>
                ) : null
              }
            />
            <Kpi label="Tracked competitors" value={configuredCompetitors.length} />
          </KpiStrip>
        </>
      )}
      <div className="monitoring-toolbar flex flex-wrap items-center gap-2 py-2">
        <div className="flex min-w-0 flex-1 basis-full items-center gap-2 md:basis-48">
          <label className="relative min-w-0 flex-1 basis-48">
            <Search
              className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground"
              aria-hidden="true"
            />
            <span className="sr-only">Search comparisons</span>
            <input
              className={`${field} w-full pl-9`}
              placeholder="Search comparisons…"
              value={search}
              maxLength={500}
              onChange={(event) => {
                update('q', event.target.value, true);
              }}
            />
          </label>
          <ControlTooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Refresh saved comparisons"
                disabled={loading || refreshing}
                onClick={() => {
                  setRefreshing(true);
                  void Promise.all([observations.reload(), analyses.reload()]).finally(() => {
                    setRefreshing(false);
                  });
                }}
              >
                <RefreshCw
                  className={`size-4 ${refreshing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Refresh saved comparisons</TooltipContent>
          </ControlTooltip>
        </div>
        <EvidenceFilters filter={filter} />
      </div>
      <div className="overflow-hidden rounded-lg border bg-card">
        {loading ? (
          <StateBlock variant="loading" title="Loading competitor comparisons…" className="p-4" />
        ) : unavailable ? (
          <StateBlock
            variant="error"
            title="Competitor comparisons are unavailable"
            description="Refresh saved comparisons to try again."
            secondaryAction={
              <Link
                className="text-sm text-primary hover:underline"
                to={`/app/observations?${filter.query}`}
              >
                View saved answers
              </Link>
            }
          />
        ) : !observations.data?.observations.length ? (
          <div className="p-4">
            <Empty>No saved answers in this period and scope.</Empty>
          </div>
        ) : !classified.length ? (
          <div className="p-4">
            <StateBlock
              variant="empty"
              title="No competitor comparisons yet"
              description="No analyzed competitor comparisons in this scope yet. Visibility is unknown until eligible evidence is available."
              className="py-6"
              primaryAction={
                <Button asChild variant="outline" size="sm">
                  <Link to={`/app/observations?${filter.query}`}>View saved answers</Link>
                </Button>
              }
            />
          </div>
        ) : !comparisons.length ? (
          <StateBlock
            variant="empty"
            description="No comparisons on this page match your search."
          />
        ) : (
          <table className="competitors-table w-full table-fixed text-left text-table">
            <caption className="sr-only">Competitor comparisons in loaded analyzed answers</caption>
            <thead className="bg-surface-subtle text-meta text-muted-foreground">
              <tr>
                <th scope="col" className={`${cell} w-[28%]`}>
                  Prompt
                </th>
                <th scope="col" className={`${cell} w-[17%]`}>
                  Your brand
                </th>
                <th scope="col" className={`${cell} w-[22%]`}>
                  Competitors
                </th>
                <th scope="col" className={`${cell} w-[17%]`}>
                  Engine &amp; captured
                </th>
                <th scope="col" className={`${cell} w-[16%]`}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {comparisons.map(({ observation, classification }) => (
                <tr key={observation.id} className="border-t align-top hover:bg-surface-subtle">
                  <th scope="row" className={`${cell} font-normal text-foreground`}>
                    {observation.context.promptText}
                  </th>
                  <td className={cell} data-label="Your brand">
                    <div className="flex min-w-0 items-start gap-2">
                      <BrandAvatar
                        name={observation.context.brand.name}
                        domain={observation.context.brand.domain}
                        entityId={observation.context.brand.id}
                      />
                      <div className="min-w-0">
                        <span className="mb-1 block font-medium">
                          {observation.context.brand.name}
                        </span>
                        <Badge variant="outline" className="max-w-full whitespace-normal text-left">
                          {classification.brandStance === 'not_applicable'
                            ? analysisLabels[classification.brandPresence]
                            : stanceLabels[classification.brandStance]}
                        </Badge>
                      </div>
                    </div>
                  </td>
                  <td className={cell} data-label="Competitors">
                    {observation.context.competitors.length ? (
                      <ul className="space-y-2">
                        {observation.context.competitors.map((competitor) => (
                          <li
                            key={competitor.id}
                            className="flex min-w-0 flex-wrap items-start gap-x-2 gap-y-0.5"
                          >
                            <BrandAvatar
                              name={competitor.name}
                              domain={competitor.domain}
                              entityId={competitor.id}
                            />
                            <div className="min-w-0 flex-1">
                              <span className="break-words font-medium" title={competitor.name}>
                                {competitor.name}
                              </span>
                            </div>
                            <span className="mt-0.5 block w-full pl-8 text-xs text-muted-foreground sm:w-auto sm:pl-0">
                              {stanceLabels[
                                classification.competitors.find((row) => row.id === competitor.id)
                                  ?.stance ?? 'unknown'
                              ] ?? 'Unclear'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        No competitors in this saved answer's context
                      </span>
                    )}
                  </td>
                  <td className={cell} data-label="Engine & captured">
                    <span className="flex items-start gap-2">
                      <EngineIcon engine={observation.engine} className="mt-0.5 size-4" />
                      {geoSurfaces[observation.engine].label}
                    </span>
                    <time
                      dateTime={observation.capturedAt}
                      className="mt-1 block whitespace-nowrap text-meta text-muted-foreground tabular-nums"
                    >
                      {time(observation.capturedAt)}
                    </time>
                    {(observation.capture.quality !== 'complete' ||
                      classification.scope === 'partial') && (
                      <span className="mt-1 block text-xs text-muted-foreground">
                        {observation.capture.quality === 'no_feature'
                          ? 'No AI answer'
                          : 'Partial evidence'}
                      </span>
                    )}
                  </td>
                  <td className={cell}>
                    <div className="flex flex-wrap items-center gap-x-3">
                      <Link
                        className="workspace-text-action text-xs"
                        to={`/app/observations/${encodeURIComponent(observation.id)}?${answerQuery(filter.params)}`}
                        state={{
                          returnTo: `/app/competitors${filter.params.size ? `?${filter.params}` : ''}`,
                        }}
                      >
                        View answer
                        <ArrowRight className="size-3 shrink-0" aria-hidden="true" />
                      </Link>
                      <WorkspaceModal
                        title="Comparison details"
                        trigger={
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-auto min-h-8 max-w-full whitespace-normal text-left"
                          >
                            Comparison details
                          </Button>
                        }
                        wide
                      >
                        <p>
                          AI analysis · Needs review. A competitor appearing here does not establish
                          displacement.
                        </p>
                        <p>
                          Your brand: {analysisLabels[classification.brandPresence]} ·{' '}
                          {analysisLabels[classification.brandStance]}
                        </p>
                        <p>
                          Context version {observation.context.contextVersion} ·{' '}
                          {classification.scope} analysis
                        </p>
                        <ul>
                          {observation.context.competitors.map((competitor) => (
                            <li key={competitor.id}>
                              {competitor.name}: {competitor.domain ?? 'Domain not configured'}
                            </li>
                          ))}
                        </ul>
                      </WorkspaceModal>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {!loading && !unavailable && (
        <footer className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {comparisons.length} shown · {classified.length} of{' '}
            {observations.data?.observations.length} loaded captures analyzed · Review suggested
          </span>
          <div className="flex flex-wrap gap-2">
            {cursor && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  update('cursor', '');
                }}
              >
                First page
              </Button>
            )}
            {observations.data?.nextCursor && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  update('cursor', observations.data?.nextCursor ?? '');
                }}
              >
                Older answers
              </Button>
            )}
          </div>
        </footer>
      )}
      {!loading && !unavailable && (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <section className={`${box} space-y-3`}>
            <h2 className="text-section-title text-foreground">Brand mentions by engine</h2>
            {decidedBrand.length ? (
              <ul className="space-y-3">
                {engines.map((engine) => {
                  const count = decidedBrand.filter(
                    ({ observation }) => observation.engine === engine,
                  ).length;
                  if (!count) return null;
                  const mentions = brandMentions.filter(
                    ({ observation }) => observation.engine === engine,
                  ).length;
                  return (
                    <li key={engine} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="flex min-w-0 items-center gap-2">
                          <EngineIcon engine={engine} className="size-4" />
                          {geoSurfaces[engine].label}
                        </span>
                        <span className={small}>
                          {mentions} of {count}
                        </span>
                      </div>
                      <div
                        className="h-1 overflow-hidden rounded-full bg-surface-hover"
                        aria-hidden="true"
                      >
                        <div
                          className="h-full bg-primary"
                          style={{ width: `${String((100 * mentions) / count)}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className={small}>
                No complete comparisons with clear brand presence on this page.
              </p>
            )}
          </section>
          <section className={`${box} space-y-3`}>
            <h2 className="text-section-title text-foreground">Configured competitors</h2>
            {configuredCompetitors.length ? (
              <ul className="divide-y text-sm">
                {configuredCompetitors.map((competitor) => (
                  <li
                    key={competitor.id}
                    className="flex min-w-0 items-center gap-3 py-2 first:pt-0 last:pb-0"
                  >
                    <BrandAvatar
                      name={competitor.name}
                      domain={competitor.canonicalDomain}
                      entityId={competitor.id}
                    />
                    <span className="min-w-0">
                      <span className="block break-words font-medium">{competitor.name}</span>
                      {competitor.canonicalDomain && (
                        <span className={`block break-words ${small}`}>
                          {competitor.canonicalDomain}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <StateBlock
                variant="empty"
                title="No competitors yet"
                description="Add the brands you compete with to see who AI answers mention instead."
                className="py-6"
                primaryAction={
                  <Button asChild size="sm">
                    <Link to="/app/settings#brand-context">Add competitors</Link>
                  </Button>
                }
              />
            )}
          </section>
        </div>
      )}
    </section>
  );
}
export function GeoBilling() {
  const { data, reload } = useOutletContext<WorkspaceContext>();
  const billing = useResource<Billing>('/api/billing/status');
  const [params] = useSearchParams();
  const pending = useRef(false);
  const [operation, setOperation] = useState<'portal' | BillingSelection | null>(null);
  const selection = billingSelection(params);
  const planQuery = selection ? `?${new URLSearchParams(selection).toString()}` : '';
  const allowance = useResource<GeoAllowance>(data.project ? '/geo/allowance' : null);
  const supportRequired = supportReasons.has(allowance.data?.reason ?? '');
  const canChoosePlan =
    Boolean(data.project) &&
    billing.data?.plansEnabled === true &&
    billing.data.checkoutOptions?.some((option) => option.available) === true;
  const canManage = billing.data?.portalAvailable === true && !fixtureMode().requested;
  const cancellable =
    canManage && ['active', 'on_trial'].includes(billing.data?.subscription?.status ?? '');
  const checkoutReturned = params.get('checkout') === 'complete';
  async function openBilling(action: 'portal' | BillingSelection) {
    if (pending.current) return;
    pending.current = true;
    setOperation(action);
    const portal = action === 'portal';
    try {
      const result = await api<{ url: string }>(
        portal ? '/api/billing/portal' : '/api/billing/checkout',
        portal ? {} : action,
      );
      const url = new URL(result.url);
      if (url.protocol !== 'https:') throw new Error('Invalid billing URL.');
      window.location.assign(url.href);
    } catch (reason) {
      const code = reason instanceof ApiError ? reason.code : '';
      if (code === 'ALREADY_SUBSCRIBED' || code === 'INTEGRATION_DISABLED') {
        void billing.reload();
      }
      const title = portal ? 'Could not open the billing portal' : 'Checkout unavailable';
      notify(
        'error',
        title,
        code === 'ALREADY_SUBSCRIBED'
          ? 'Manage your existing subscription in Billing.'
          : code === 'INTEGRATION_DISABLED'
            ? 'Billing is currently unavailable. Contact support for help.'
            : `We couldn’t open ${portal ? 'the billing portal' : 'checkout'}. Please try again in a moment.`,
      );
    } finally {
      pending.current = false;
      setOperation(null);
    }
  }
  const manage = canManage && (
    <Button
      variant={canChoosePlan ? 'outline' : 'default'}
      disabled={operation !== null}
      aria-busy={operation === 'portal' || undefined}
      onClick={() => void openBilling('portal')}
    >
      {operation === 'portal' ? 'Opening billing portal…' : 'Manage subscription'}
    </Button>
  );
  return (
    <section className="space-y-5">
      <WorkspaceHeading
        title="Billing & usage"
        description="Your subscription, monitoring usage and available checks."
      >
        {canChoosePlan ? (
          <Button asChild>
            <a href="#plans">View plans</a>
          </Button>
        ) : (
          manage
        )}
      </WorkspaceHeading>
      {data.project && !fixtureMode().requested && <TrialStatus variant="billing" />}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className={box} aria-label="Current subscription">
          <p className={small}>Current subscription</p>
          {billing.loading ? (
            <StateBlock
              variant="loading"
              title={checkoutReturned ? 'Checking payment status…' : 'Loading subscription…'}
              rows={2}
              className="mt-3"
            />
          ) : billing.data ? (
            <>
              <h2 className="mt-2 text-page-title text-foreground capitalize">
                {billing.data.subscription
                  ? words(billing.data.subscription.status)
                  : 'No subscription'}
              </h2>
              {billing.data.subscription && (
                <p className="mt-1 text-body text-text-secondary">
                  {subscriptionLabel(billing.data.plan)}
                </p>
              )}
              {billing.data.subscription?.endsAt && (
                <p className="mt-3 text-sm">
                  Current period ends {time(billing.data.subscription.endsAt)}.
                </p>
              )}
              {billing.data.subscription?.testMode && (
                <p className="mt-3 text-sm">Test-mode billing</p>
              )}
            </>
          ) : (
            <p role="alert" className="mt-3 text-sm text-danger">
              Subscription status unavailable.
            </p>
          )}
          {checkoutReturned && !billing.loading && billing.data && (
            <p role="status" className="mt-3 text-sm text-muted-foreground">
              {data.canScan && billing.data.plan
                ? data.project
                  ? 'Payment confirmed. Review monitoring access in Usage.'
                  : 'Payment confirmed. Complete project setup to start monitoring.'
                : 'Monitoring access is not active yet. Refresh to check payment status.'}
            </p>
          )}
          {(checkoutReturned || billing.error) && !billing.loading && (
            <Button
              className="mt-3"
              variant="outline"
              size="sm"
              onClick={() => {
                void billing.reload();
                void allowance.reload();
                void reload();
              }}
            >
              {checkoutReturned ? 'Refresh payment status' : 'Retry subscription status'}
            </Button>
          )}
        </section>
        {canManage && (
          <section className={`${box} space-y-2`} aria-labelledby="billing-portal-title">
            <h2 id="billing-portal-title" className="text-section-title text-foreground">
              Payment &amp; invoices
            </h2>
            <p className="text-body text-text-secondary">
              Manage payment details and download invoices from your billing portal.
            </p>
            {(canChoosePlan || cancellable) && (
              <div className="flex flex-wrap items-center gap-2">
                {canChoosePlan && manage}
                {cancellable && (
                  <CancelFlow
                    disabled={operation !== null}
                    onContinue={() => openBilling('portal')}
                  />
                )}
              </div>
            )}
          </section>
        )}
        {data.project && (
          <section className={box} aria-label="Monitoring usage">
            <h2 className="text-section-title text-foreground">Monitoring usage</h2>
            {allowance.loading ? (
              <StateBlock
                variant="loading"
                title="Loading monitoring usage…"
                rows={2}
                className="mt-4"
              />
            ) : allowance.data ? (
              <>
                <dl className="mt-4 grid gap-5 sm:grid-cols-2 sm:[&_dt]:min-h-10">
                  <div>
                    <dt className={small}>Monitoring attempts today</dt>
                    <dd className="mt-1 text-kpi text-foreground tabular-nums">
                      {allowance.data.today}{' '}
                      <span className="text-body text-muted-foreground">
                        / {allowance.data.limits.projectDaily}
                      </span>
                    </dd>
                    {allowance.data.limits.projectDaily > 0 && (
                      <div
                        aria-hidden="true"
                        className="mt-2 h-1 overflow-hidden rounded-full bg-surface-hover"
                      >
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{
                            width: `${String(Math.min(100, (100 * allowance.data.today) / allowance.data.limits.projectDaily))}%`,
                          }}
                        />
                      </div>
                    )}
                  </div>
                  <div>
                    <dt className={small}>Monitoring attempts this month</dt>
                    <dd className="mt-1 text-kpi text-foreground tabular-nums">
                      {allowance.data.month}{' '}
                      <span className="text-body text-muted-foreground">
                        / {allowance.data.limits.projectMonthly}
                      </span>
                    </dd>
                    {allowance.data.limits.projectMonthly > 0 && (
                      <div
                        aria-hidden="true"
                        className="mt-2 h-1 overflow-hidden rounded-full bg-surface-hover"
                      >
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{
                            width: `${String(Math.min(100, (100 * allowance.data.month) / allowance.data.limits.projectMonthly))}%`,
                          }}
                        />
                      </div>
                    )}
                  </div>
                </dl>
                <p className={`mt-4 ${small}`}>
                  Daily and calendar-month limits reset at midnight UTC.
                </p>
                {allowance.data.schedule && allowance.data.schedule.checksPerRound > 0 && (
                  <p className={`mt-2 ${small}`}>
                    Daily round: {allowance.data.schedule.activePrompts} prompts ×{' '}
                    {allowance.data.schedule.engines.length} engines ={' '}
                    {allowance.data.schedule.checksPerRound} checks ·{' '}
                    {allowance.data.schedule.fit === 'over_daily_limit'
                      ? `larger than your ${String(allowance.data.limits.projectDaily)} daily checks, so scheduled checks are skipped`
                      : allowance.data.schedule.fit === 'over_remaining_today'
                        ? `${String(allowance.data.schedule.pendingToday)} still needed, ${String(allowance.data.schedule.remainingToday)} left today`
                        : 'fits your daily checks'}
                  </p>
                )}
                <WorkspaceModal
                  title="Usage details"
                  trigger={
                    <Button variant="outline" size="sm">
                      Usage details
                    </Button>
                  }
                >
                  <p className={`mt-2 ${small}`}>
                    One check is one prompt on one engine. Manual and scheduled checks share your
                    daily allowance. Requests that were sent or have an uncertain result still
                    count; a failure before dispatch releases its reservation. Reading saved
                    evidence does not use checks.
                  </p>
                </WorkspaceModal>
                {!allowance.data.enabled && (
                  <div className="mt-4 text-sm" role="status">
                    {allowanceReason(allowance.data.reason)}
                    {supportRequired && (
                      <FeedbackButton className="mt-2 block font-medium text-primary hover:underline">
                        Contact support about monitoring
                      </FeedbackButton>
                    )}
                  </div>
                )}
              </>
            ) : (
              <StateBlock
                variant="error"
                title="Monitoring usage unavailable"
                className="py-6"
                primaryAction={
                  <Button variant="outline" size="sm" onClick={() => void allowance.reload()}>
                    Retry monitoring usage
                  </Button>
                }
              />
            )}
          </section>
        )}
      </div>
      {!data.project && selection && (
        <Button asChild>
          <Link to={`/app/onboarding${planQuery}`}>Complete project setup</Link>
        </Button>
      )}
      {data.project &&
        !billing.loading &&
        !billing.error &&
        billing.data &&
        (!billing.data.subscription ||
          billing.data.checkoutOptions?.some((option) => option.available)) && (
          <div id="plans" className="scroll-mt-20">
            <PricingPlans
              key={planQuery}
              initialInterval={selection?.interval}
              selectedPlan={selection}
              pendingSelection={operation === 'portal' ? null : operation}
              billing={billing.data}
              busy={operation !== null}
              onCheckout={(plan) => void openBilling(plan)}
            />
          </div>
        )}
      {billing.data?.plan?.id === 'legacy_perplexity' && (
        <details className={`${box} space-y-3`} aria-label="Perplexity plan usage">
          <summary className="cursor-pointer text-section-title text-foreground">
            Perplexity plan usage
          </summary>
          <p className={small}>
            This allowance is separate from the multi-engine monitoring limits above.
          </p>
          <p className="text-sm tabular-nums">
            {data.usage.today} / {data.usage.dailyLimit} attempts today · {data.usage.month} /{' '}
            {data.usage.monthlyLimit} this month
          </p>
          <p className={small}>
            Daily allowance resets {time(data.usage.resetAt)}. Monthly allowance resets{' '}
            {time(data.usage.monthlyResetAt)} (UTC boundaries).
          </p>
          <Button asChild variant="outline" size="sm">
            <Link to="/app/settings#account">Account settings</Link>
          </Button>
        </details>
      )}
    </section>
  );
}
export function GeoSettingsPanel({ summary = false }: { summary?: boolean }) {
  const { data: workspace } = useOutletContext<WorkspaceContext>();
  const plan = workspace.plan;
  const settings = useResource<GeoSettings>('/geo/settings');
  const capabilities = useResource<GeoCapabilities>('/geo/capabilities');
  const allowance = useResource<GeoAllowance>(
    !summary && workspace.project && plan ? '/geo/allowance' : null,
  );
  const mutation = useMutation();
  const [draft, setDraft] = useState<GeoSettingsInput | null>(null);
  const stored = settings.data;
  useGuideMilestone(stored?.configured ? 2 : null);
  const [firstSetupSaved, setFirstSetupSaved] = useState(false);
  const [claudeAck, setClaudeAck] = useState(false);
  const value = draft ?? stored;

  if (settings.loading || capabilities.loading || !value || !stored) {
    return (
      <section id={summary ? undefined : 'monitoring'} className={`${box} space-y-3`}>
        <h2 className="text-section-title text-foreground">
          {summary ? 'Monitoring' : 'Monitoring configuration'}
        </h2>
        <ErrorNotice error={settings.error ?? capabilities.error} />
        {(settings.loading || capabilities.loading) && (
          <StateBlock variant="loading" title="Loading monitoring settings…" />
        )}
      </section>
    );
  }

  if (summary) {
    return (
      <div className="grid min-w-0 content-start gap-4">
        <section className={`${box} space-y-3`}>
          <h2 className="text-section-title text-foreground">Monitoring schedule</h2>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>{stored.dailyEnabled ? 'Daily monitoring' : 'Manual checks'}</span>
            <Badge variant={stored.dailyEnabled ? 'success' : 'secondary'}>
              {stored.dailyEnabled ? 'Enabled' : 'Daily checks off'}
            </Badge>
          </div>
          <Button variant="outline" size="sm" asChild>
            <Link to={{ hash: '#monitoring' }} preventScrollReset>
              Configure monitoring
            </Link>
          </Button>
        </section>
        <section className={`${box} space-y-3`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-section-title text-foreground">AI engines</h2>
            {stored.engines.length > 0 && (
              <span className={small}>{stored.engines.length} selected</span>
            )}
          </div>
          <ErrorNotice error={capabilities.error} />
          {stored.engines.length ? (
            <ul className="divide-y">
              {stored.engines.map((engine) => {
                const available = capabilities.data?.engines[engine]?.available;
                const outsidePlan = Boolean(
                  plan && !plan.engines.includes(engine) && !workspace.internalTestAccess,
                );
                return (
                  <li
                    key={engine}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2 first:pt-0 last:pb-0"
                  >
                    <span className="flex min-w-0 items-center gap-2.5 text-sm">
                      <EngineIcon engine={engine} tile className="size-[22px]" />
                      <span
                        className="min-w-0 break-words font-medium"
                        title={
                          engine === 'chatgpt_search'
                            ? 'ChatGPT Search results collected through DataForSEO'
                            : engine === 'openai_web_search'
                              ? 'Results from the OpenAI Responses API with web search'
                              : undefined
                        }
                      >
                        {geoSurfaces[engine].label}
                      </span>
                    </span>
                    <Badge variant={available && !outsidePlan ? 'success' : 'secondary'}>
                      {outsidePlan
                        ? 'Outside plan'
                        : available
                          ? 'Ready'
                          : capabilities.error
                            ? 'Unknown'
                            : 'Unavailable'}
                    </Badge>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className={small}>Choose at least one engine.</p>
          )}
        </section>
      </div>
    );
  }

  const unavailable = value.engines.filter(
    (engine) => !capabilities.data?.engines[engine]?.available,
  );
  const outsidePlan =
    !workspace.internalTestAccess &&
    value.engines.some((engine) => Boolean(plan && !plan.engines.includes(engine)));
  // Same count the server uses for /geo/allowance schedule: active prompts × selected engines.
  const activePrompts =
    workspace.project?.questions.filter((q) => q.enabled && !q.archivedAt).length ?? 0;
  const roundChecks = activePrompts * value.engines.length;
  const dailyLimit = allowance.data?.limits.projectDaily;
  const roundNeed =
    plan && dailyLimit !== undefined && value.engines.length > 0
      ? `Daily round: ${String(activePrompts)} active prompts × ${String(value.engines.length)} engines = ${String(roundChecks)} checks. Your plan allows ${String(dailyLimit)} per day; manual and scheduled checks share it.`
      : null;
  const roundOverDaily =
    roundNeed !== null &&
    dailyLimit !== undefined &&
    geoRoundFit(roundChecks, roundChecks, dailyLimit, 0) === 'over_daily_limit';
  const roundTooLarge = roundOverDaily && value.dailyEnabled;
  // Claude is opt-in. When it makes the round larger than the plan, the user confirms before saving;
  // nothing picks a subset for them.
  const claudeOver = roundOverDaily && value.engines.includes('claude_web_search');
  const claudeConfirmNeeded = claudeOver && draft !== null;
  const promptsThatFit =
    dailyLimit !== undefined && value.engines.length > 0
      ? Math.floor(dailyLimit / value.engines.length)
      : 0;
  const canSave = Boolean(draft) || !stored.configured;
  const blocked =
    !capabilities.data ||
    outsidePlan ||
    value.engines.length === 0 ||
    value.engines.length > 4 ||
    (value.dailyEnabled && unavailable.length > 0) ||
    (claudeConfirmNeeded && !claudeAck);
  const change = (updates: Partial<GeoSettingsInput>) => {
    setDraft({ ...value, ...updates });
    setClaudeAck(false);
  };

  return (
    <section id="monitoring" className={`${box} scroll-mt-20`}>
      <form
        aria-label="Monitoring configuration"
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (blocked || !canSave || mutation.busy) return;
          void mutation.run(async () => {
            await api(
              '/geo/settings',
              {
                engines: value.engines,
                dailyEnabled: value.dailyEnabled,
                languageCode: value.languageCode,
                locationCode: value.locationCode,
                device: value.device,
              },
              'PUT',
            );
            await settings.reload();
            if (!stored.configured) setFirstSetupSaved(true);
            setDraft(null);
            setClaudeAck(false);
            notify('success', 'Monitoring settings saved');
          });
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 className="text-section-title text-foreground">Monitoring configuration</h2>
        </div>
        <ErrorNotice error={settings.error ?? capabilities.error} />
        <fieldset disabled={mutation.busy || !capabilities.data} className="min-w-0 space-y-4">
          <legend className="sr-only">Monitoring preferences</legend>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 shrink-0 accent-primary"
              checked={value.dailyEnabled}
              onChange={(event) => {
                change({ dailyEnabled: event.target.checked });
              }}
            />
            <span>
              <span className="block font-medium text-foreground">Enable daily monitoring</span>
              <span className={small}>Runs daily within your monitoring allowance.</span>
            </span>
          </label>
          <fieldset className="min-w-0 space-y-2">
            <legend className="text-sm font-medium text-foreground">AI answer engines</legend>
            <p className={small}>{value.engines.length} of 4 engine slots selected.</p>
            {roundNeed && <p className={small}>{roundNeed}</p>}
            {roundTooLarge && !claudeOver && (
              <p
                role="status"
                className="rounded-md border border-warning-border bg-warning-bg p-3 text-sm text-warning"
              >
                This round is larger than your daily allowance, so daily monitoring skips it. Pause
                prompts or remove engines to fit {dailyLimit} checks.{' '}
                <Link className="underline" to="/app/questions">
                  Review prompts
                </Link>
              </p>
            )}
            {claudeOver && (
              <div
                role="status"
                aria-label="Claude round check"
                className="space-y-2 rounded-md border border-warning-border bg-warning-bg p-3 text-sm text-warning"
              >
                <p>
                  With Claude, one round is {roundChecks} checks. Your plan allows {dailyLimit} per
                  day.{' '}
                  {value.dailyEnabled
                    ? 'Daily monitoring skips a round that does not fit, so these prompts will not run on every engine each day.'
                    : 'A check of every active prompt on every engine will not fit in one day.'}
                </p>
                <p>
                  To fit, keep {promptsThatFit} active prompts or remove an engine.{' '}
                  <Link className="underline" to="/app/questions">
                    Pause prompts
                  </Link>
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      change({
                        engines: value.engines.filter((engine) => engine !== 'claude_web_search'),
                      });
                    }}
                  >
                    Remove Claude
                  </Button>
                  {claudeConfirmNeeded && (
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        className="size-4 shrink-0 accent-primary"
                        checked={claudeAck}
                        onChange={(event) => {
                          setClaudeAck(event.target.checked);
                        }}
                      />
                      Keep Claude; a full round will not fit the daily checks
                    </label>
                  )}
                </div>
              </div>
            )}
            <div className="grid border-t md:grid-cols-2 md:gap-x-6">
              {engines.map((engine) => {
                const capability = capabilities.data?.engines[engine];
                const checked = value.engines.includes(engine);
                const outsidePlan = Boolean(plan && !plan.engines.includes(engine));
                return (
                  <label
                    key={engine}
                    title={capability?.reason ?? undefined}
                    className={`flex min-w-0 items-start gap-2.5 border-b px-2 py-3 ${checked ? 'bg-surface-selected [&_.text-muted-foreground]:text-text-secondary' : 'hover:bg-surface-subtle'}`}
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 shrink-0 accent-primary"
                      aria-label={geoSurfaces[engine].label}
                      checked={checked}
                      disabled={
                        !checked &&
                        (!capability?.available || value.engines.length >= 4 || outsidePlan)
                      }
                      onChange={(event) => {
                        change({
                          engines: event.target.checked
                            ? [...value.engines, engine]
                            : value.engines.filter((item) => item !== engine),
                        });
                      }}
                    />
                    <EngineIcon engine={engine} tile className="size-[22px]" />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-foreground">
                        {geoSurfaces[engine].label}
                      </span>
                      <span className={`block ${small}`}>
                        {optionalGeoEngines.includes(engine) && 'Optional · '}
                        {outsidePlan
                          ? 'Outside your current plan'
                          : capability?.available
                            ? 'Available for monitoring'
                            : plan
                              ? 'In your plan · Currently unavailable'
                              : 'Currently unavailable'}
                      </span>
                      {/* Server reasons can name setup details, so the customer sees a plain one. */}
                      {!outsidePlan && capability && !capability.available && (
                        <span className={`block ${small}`}>
                          {capability.enabled === false
                            ? 'Not switched on yet, so it cannot be selected.'
                            : 'Not ready right now, so it cannot be selected.'}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
            {unavailable.length > 0 && (
              <p className="rounded-md border border-warning-border bg-warning-bg p-3 text-sm text-warning">
                Selected but unavailable:{' '}
                {unavailable.map((engine) => geoSurfaces[engine].label).join(', ')}. Remove these
                engines or turn off daily monitoring to save.
              </p>
            )}
          </fieldset>
          <div className="grid gap-4 border-t pt-4 md:grid-cols-3">
            <ChoiceList
              label="Language"
              value={value.languageCode}
              onChange={(languageCode) => {
                change({ languageCode });
              }}
              options={[
                { value: 'en', label: 'English (en)' },
                ...(stored.languageCode === 'en'
                  ? []
                  : [
                      {
                        value: stored.languageCode,
                        label: `Saved language (${stored.languageCode})`,
                      },
                    ]),
              ]}
            />
            <ChoiceList
              label="Market"
              value={String(value.locationCode)}
              onChange={(location) => {
                change({ locationCode: Number(location) });
              }}
              options={[
                { value: '2840', label: 'United States (US)' },
                ...(stored.locationCode === 2840
                  ? []
                  : [
                      {
                        value: String(stored.locationCode),
                        label: `Saved market (${String(stored.locationCode)})`,
                      },
                    ]),
              ]}
            />
            <ChoiceList
              label="Device"
              value={value.device}
              onChange={(device) => {
                change({ device: device === 'mobile' ? 'mobile' : 'desktop' });
              }}
              options={[
                { value: 'desktop', label: 'Desktop' },
                { value: 'mobile', label: 'Mobile' },
              ]}
            />
          </div>
          <p className={small}>
            Language, market and device apply to supported engines. Changes start a new baseline.
          </p>
        </fieldset>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-3 text-xs">
          <Link className="workspace-text-action" to="/app/billing">
            Review monitoring usage <ArrowRight className="size-3.5" aria-hidden />
          </Link>
          {capabilities.data?.classifier.available === false && (
            <span className="text-muted-foreground">Answer analysis is currently unavailable.</span>
          )}
        </div>
        {outsidePlan && (
          <p className={small}>Remove engines outside your plan to save your settings.</p>
        )}
        <ErrorNotice error={mutation.error} />
        <div className="workspace-form-actions sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 border-t bg-card py-3">
          {draft && (
            <p className="mr-auto text-xs text-muted-foreground" role="status">
              Unsaved changes
            </p>
          )}
          {firstSetupSaved && stored.configured && !draft && (
            <Button asChild variant="outline" className="mr-auto">
              <Link to="/app/overview">
                Continue to Overview <ArrowRight className="size-4" aria-hidden />
              </Link>
            </Button>
          )}
          {draft && (
            <Button
              type="button"
              variant="outline"
              disabled={mutation.busy}
              onClick={() => {
                setDraft(null);
                setClaudeAck(false);
              }}
            >
              Cancel
            </Button>
          )}
          <Button type="submit" disabled={blocked || !canSave || mutation.busy}>
            {mutation.busy ? 'Saving…' : 'Save monitoring settings'}
          </Button>
        </div>
      </form>
      <MarketSettings />
    </section>
  );
}

import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  LayoutDashboard,
  Radar,
  ScanSearch,
  ListChecks,
  Link2,
  Users,
  CreditCard,
  Settings,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  FileText,
  ScrollText,
  ChartNoAxesCombined,
  CircleHelp,
} from 'lucide-react';
import {
  Link,
  NavigationType,
  Navigate,
  Outlet,
  useNavigate,
  useOutletContext,
  useParams,
  useSearchParams,
  useLocation,
  useNavigationType,
} from 'react-router';
import { Button } from '../../components/ui/button';
import { StateBlock } from '../../components/app';
import { BrandLogo } from '../../components/BrandLogo';
import { BrandAvatar } from '../../components/brand-icons';
import { FeedbackButton } from '../../components/FeedbackButton';
import { WorkspaceHeading } from './WorkspaceHeading';
import { Input } from '../../components/ui/input';
import { Switch } from '../../components/ui/switch';
import { Textarea } from '../../components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '../../components/ui/dialog';
import { highlight } from '../../lib/highlight';
import { ApiError, api, emitEvent, useInspection, useResource } from './api';
import { fixtureMode, leaveFixture } from './geo-fixture-mode';
import { GeoSettingsPanel } from './GeoWorkspace';
import { WorkspaceModal } from './WorkspaceControls';
import { isPlaybookListState } from './playbook-navigation';
import { PromptWorkspace } from './Prompts';
import {
  subscriptionLabel,
  type PlanBillingStatus,
  billingSelectionQuery,
} from '../../lib/billing-selection';
import { SourceIcon } from '../../components/SourceIdentity';
import { WorkspaceBreadcrumb } from './WorkspaceBreadcrumb';
import { WorkspaceSearch } from './WorkspaceTools';
import { WorkspaceNotifications } from './WorkspaceNotifications';
import { AccountMenu } from './AccountMenu';
import { WorkspaceGuide, WorkspaceGuideTrigger } from './WorkspaceGuide';
import { answerQuery } from '../../lib/answer-navigation';
import { usesLegacyMonitoring } from '../../lib/monitoring-activity';
import { notify } from '../../lib/notify';
import { usePublicConfig } from '../../lib/public-config';
import { usePageTitle } from '../../use-page-title';
import { AiTools } from '../settings/AiTools';
import type { GeoSettings } from '../../../shared/geo';
import type {
  V2HistoryPayload,
  V2Observation,
  V2ObservationPayload,
  V2ProjectPayload,
  V2QuestionsPayload,
  V2QuestionRow,
} from '../../../shared/v2';

export interface WorkspaceContext {
  data: V2ProjectPayload;
  reload: () => Promise<void>;
}
const time = (date: string | null | undefined) =>
  date
    ? new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    : 'Not scheduled';
const box = 'min-w-0 break-words rounded-lg border bg-card p-5';
function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg bg-surface-subtle px-4 py-3 text-body text-text-secondary">
      {children}
    </p>
  );
}
function Failure({ error }: { error: Error | null }) {
  return error ? (
    <p
      role="alert"
      className="rounded-lg border border-danger-border bg-danger-bg px-3 py-2 text-body text-danger"
    >
      {error.message}
    </p>
  ) : null;
}
function useAction(reload?: () => Promise<void>) {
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
      await reload?.();
    } catch (e) {
      const failure = e instanceof Error ? e : new Error('Request failed.');
      if (errorTitle) notify('error', errorTitle, failure.message);
      else setError(failure);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return {
    busy,
    error,
    run,
    clearError: () => {
      setError(null);
    },
  };
}
export function V2Shell() {
  const fixture = fixtureMode();
  const resource = useResource<V2ProjectPayload>('/project', true);
  const account = useResource<{
    user?: { id?: string; email?: string; name?: string | null; image?: string | null };
  }>(resource.data && !fixture.requested ? '/api/me' : null);
  const navigate = useNavigate();
  const action = useAction();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [compactSidebar, setCompactSidebar] = useState(() => {
    try {
      const preference = localStorage.getItem('citescout:sidebar');
      if (preference) return preference === 'compact';
    } catch {
      // Use the viewport default when storage is unavailable.
    }
    return matchMedia('(max-width: 1199px)').matches;
  });

  function toggleSidebar() {
    setCompactSidebar(!compactSidebar);
    requestAnimationFrame(() => {
      document
        .querySelector<HTMLButtonElement>('.workspace-sidebar-toggle')
        ?.focus({ preventScroll: true });
    });
    try {
      localStorage.setItem('citescout:sidebar', compactSidebar ? 'expanded' : 'compact');
    } catch {
      // The sidebar remains configurable for this session.
    }
  }
  const location = useLocation();
  const { pathname, search, hash } = location;
  const fromPlaybookList = isPlaybookListState(location.state);
  const navigationType = useNavigationType();
  const main = useRef<HTMLElement>(null);
  const previousPath = useRef(pathname);
  const params = new URLSearchParams(search);
  const workspaceLinks = [
    { label: 'Overview', path: '/app/overview', Icon: LayoutDashboard },
    { label: 'Prompts', path: '/app/questions', Icon: Radar },
    { label: 'Answers', path: '/app/observations', Icon: FileText },
    { label: 'Trends', path: '/app/trends', Icon: ChartNoAxesCombined },
    { label: 'Sources', path: '/app/sources', Icon: Link2 },
    { label: 'Competitors', path: '/app/competitors', Icon: Users },
    { label: 'Diagnoses', path: '/app/diagnoses', Icon: ScanSearch },
    { label: 'Action Playbook', path: '/app/playbook', Icon: ListChecks },
  ];
  const reportsLink = { label: 'Reports', path: '/app/report', Icon: ScrollText };
  const accountLinks = [
    { label: 'Settings', path: '/app/settings', Icon: Settings },
    { label: 'Billing & usage', path: '/app/billing', Icon: CreditCard },
  ];
  const email = account.data?.user?.email;
  const project = resource.data?.project;
  const plan = resource.data?.plan;
  const canOpenReports = Boolean(project && plan?.id !== 'legacy_perplexity');
  const usage = resource.data?.usage;
  const monthlyPercent =
    usage && usage.monthlyLimit > 0 ? Math.round((100 * usage.month) / usage.monthlyLimit) : null;
  const monitoring = ['/app/questions', '/app/observations', '/app/trends'].some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );
  const activePage = monitoring
    ? pathname.startsWith('/app/observations/')
      ? 'Answer details'
      : pathname.startsWith('/app/observations')
        ? 'Answers'
        : pathname.startsWith('/app/trends')
          ? 'Trends'
          : pathname.startsWith('/app/questions/')
            ? 'Previous answers'
            : 'Prompts'
    : pathname === '/app/report'
      ? 'AI visibility report'
      : ([...workspaceLinks, ...accountLinks].find((item) => pathname.startsWith(item.path))
          ?.label ?? 'Project setup');
  usePageTitle(/^\/app\/playbook\/[^/]+/u.test(pathname) ? 'Action brief' : activePage);
  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    if (pathname.startsWith('/app/playbook/') && fromPlaybookList) return;
    if (!hash) {
      if (navigationType !== NavigationType.Pop) {
        window.scrollTo({ top: 0, behavior: 'instant' });
        main.current?.scrollTo({ top: 0, behavior: 'instant' });
      }
      main.current?.focus({ preventScroll: true });
    }
  }, [pathname, hash, navigationType, fromPlaybookList]);
  const signOut = (inline = false) =>
    action.run(
      async () => {
        if (fixture.requested) {
          leaveFixture();
          return;
        }
        const response = await fetch('/api/auth/sign-out', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        if (!response.ok) throw new Error('Please try again.');
        sessionStorage.removeItem('citescout-run');
        await navigate('/', { replace: true });
      },
      inline ? undefined : 'Could not sign out',
    );
  if (resource.error instanceof ApiError && resource.error.status === 401)
    return <Navigate to={`/login${billingSelectionQuery(params)}`} replace />;
  const context = resource.data
    ? ({ data: resource.data, reload: resource.reload } satisfies WorkspaceContext)
    : null;
  const route = pathname.replace(/\/+$/u, '').toLowerCase();
  const isOnboarding = route === '/app/onboarding';
  // Onboarding keeps its own full-page loading and error view; the workspace keeps its shell.
  if (!context && isOnboarding) {
    return (
      <main id="main" className="workspace-theme mx-auto max-w-lg space-y-4 px-5 py-12">
        <BrandLogo />
        {resource.loading ? (
          <p role="status">Loading your workspace…</p>
        ) : (
          <>
            {fixture.requested && <p>Fixture workspace — synthetic data · no provider calls</p>}
            <Failure error={resource.error} />
            <Button onClick={fixture.requested ? leaveFixture : () => void resource.reload()}>
              {fixture.requested ? 'Exit fixture' : 'Retry'}
            </Button>
          </>
        )}
      </main>
    );
  }
  const billingBeforeSetup =
    route === '/app/billing' && (Boolean(plan) || params.get('checkout') === 'complete');
  if (context && !project && !isOnboarding && !billingBeforeSetup)
    return <Navigate to={`/app/onboarding${billingSelectionQuery(params)}`} replace />;
  if (isOnboarding && account.loading)
    return (
      <main id="main" className="workspace-theme mx-auto max-w-lg px-5 py-12" role="status">
        Loading your workspace…
      </main>
    );
  if (isOnboarding && context)
    return (
      <Outlet
        context={{
          ...context,
          refreshProject: resource.refresh,
          draftOwner: account.data?.user?.id,
          signOut: () => signOut(true),
          signingOut: action.busy,
          signOutError: action.error,
        }}
      />
    );
  if (context && !project && billingBeforeSetup) {
    return (
      <div className="workspace-theme min-h-svh bg-background">
        <header className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-8">
          <BrandLogo />
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link to="/app/onboarding">Continue setup</Link>
            </Button>
            <Button variant="ghost" onClick={() => void signOut()} disabled={action.busy}>
              Sign out
            </Button>
          </div>
        </header>
        <main id="main" className="mx-auto max-w-[1440px] px-4 py-5 sm:px-8">
          <Outlet context={context} />
        </main>
      </div>
    );
  }
  const navItem =
    'workspace-nav-link text-nav flex min-h-11 items-center gap-2.5 rounded-md px-2.5 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';
  const navColors = 'text-text-secondary hover:bg-nav-hover hover:text-foreground';
  function renderNavLink({ label, path, Icon }: (typeof workspaceLinks)[number], height: string) {
    const current = pathname === path || pathname.startsWith(`${path}/`);
    return (
      <Link
        key={path}
        to={
          path === reportsLink.path && pathname === '/app/overview'
            ? { pathname: path, search: answerQuery(params) }
            : path
        }
        onClick={() => {
          setMobileOpen(false);
        }}
        aria-current={current ? 'page' : undefined}
        data-selected={current}
        aria-label={label}
        title={label}
        className={`${navItem} ${height} ${navColors}`}
      >
        <Icon className="size-4 shrink-0" aria-hidden="true" />
        <span className="workspace-nav-label">{label}</span>
      </Link>
    );
  }
  const brandHome = (
    <Link
      to="/app/overview"
      onClick={() => {
        setMobileOpen(false);
      }}
      className="workspace-sidebar-brand flex h-10 min-w-0 items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      aria-label="CiteScout home"
    >
      <BrandLogo className="[&_img]:size-7 [&_span]:text-xl" />
    </Link>
  );
  const sidebarToggle = (
    <Button
      variant="ghost"
      size="icon"
      // Collapsed, the toggle sits in the top bar before the breadcrumb (desktop only: below lg
      // the sidebar is the navigation drawer).
      className={`workspace-sidebar-toggle ${compactSidebar ? 'hidden lg:inline-flex' : ''}`}
      onClick={toggleSidebar}
      aria-label={compactSidebar ? 'Expand sidebar' : 'Collapse sidebar'}
      title={compactSidebar ? 'Expand sidebar' : 'Collapse sidebar'}
      aria-controls="workspace-sidebar"
      aria-expanded={!compactSidebar}
    >
      {compactSidebar ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
    </Button>
  );
  const sidebar = (
    <>
      <Link
        to="/app/settings"
        onClick={() => {
          setMobileOpen(false);
        }}
        title="Workspace settings"
        aria-label="Workspace settings"
        className="workspace-sidebar-project flex min-h-12 shrink-0 items-center gap-2.5 rounded-md border border-transparent px-2.5 py-1.5 transition-colors hover:border-border hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <BrandAvatar
          entityId={project?.id}
          name={project?.brandName ?? 'CiteScout'}
          domain={project?.canonicalDomain ?? 'cite-scout.com'}
        />
        <span className="min-w-0 flex-1">
          <span className="text-nav block truncate text-foreground">
            {project?.brandName ?? 'Your workspace'}
          </span>
          <span className="text-meta block truncate text-muted-foreground">
            {project?.canonicalDomain ?? 'Complete project setup'}
          </span>
        </span>
        <Settings className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Link>
      <nav
        aria-label="Application"
        className="flex min-h-0 flex-1 flex-col justify-between gap-6 overflow-y-auto overscroll-contain"
      >
        <div className="grid gap-1">
          {workspaceLinks.slice(0, 6).map((item) => renderNavLink(item, 'lg:min-h-9'))}
          {canOpenReports && renderNavLink(reportsLink, 'lg:min-h-9')}
          <p className="workspace-nav-group-label text-meta mt-4 px-2.5 pb-1 text-muted-foreground">
            Opportunities
          </p>
          {workspaceLinks.slice(6).map((item) => renderNavLink(item, 'lg:min-h-9'))}
        </div>
        <div className="grid gap-1">
          {plan && usage && monthlyPercent !== null && (
            <Link
              to="/app/billing"
              onClick={() => {
                setMobileOpen(false);
              }}
              className="workspace-sidebar-usage text-meta mt-5 block rounded-md border border-transparent p-2.5 text-text-secondary transition-colors hover:border-border hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-foreground">{plan.name} plan</span>
                <span className="text-muted-foreground">{monthlyPercent}%</span>
              </div>
              <div aria-hidden="true" className="my-2 h-1 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${String(Math.min(monthlyPercent, 100))}%` }}
                />
              </div>
              <p className="text-muted-foreground">
                {usage.month.toLocaleString()} / {usage.monthlyLimit.toLocaleString()} checks this
                month
              </p>
            </Link>
          )}
        </div>
      </nav>
      <div className="shrink-0 border-t pt-3">
        <AccountMenu
          email={email}
          name={account.data?.user?.name ?? undefined}
          image={account.data?.user?.image ?? undefined}
          planName={plan?.name}
          links={accountLinks}
          signingOut={action.busy}
          onNavigate={() => {
            setMobileOpen(false);
          }}
          onSignOut={() => signOut()}
        />
      </div>
    </>
  );
  const shell = (
    <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
      <div
        className="workspace-theme workspace-shell min-h-svh text-foreground"
        data-compact-sidebar={compactSidebar}
      >
        <header className="workspace-topbar">
          <div className="workspace-topbar-brand">
            {brandHome}
            {!compactSidebar && sidebarToggle}
          </div>
          <div className="workspace-topbar-tools">
            <DialogTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="lg:hidden"
                aria-label="Open navigation"
              >
                <Menu className="size-4" aria-hidden="true" />
              </Button>
            </DialogTrigger>
            {compactSidebar && sidebarToggle}
            <WorkspaceBreadcrumb activePage={activePage} workspaceName={project?.brandName} />
            <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-2">
              <WorkspaceSearch
                project={project}
                destinations={[
                  ...workspaceLinks,
                  ...(canOpenReports ? [reportsLink] : []),
                  ...accountLinks,
                ]}
              />
              <WorkspaceGuideTrigger />
              <WorkspaceNotifications key={project?.id ?? 'none'} projectId={project?.id} />
              <FeedbackButton
                support
                className="w-11 justify-center px-0 text-muted-foreground sm:w-9 lg:w-auto lg:px-2.5"
                ariaLabel="Help & feedback"
              >
                <CircleHelp className="size-4" aria-hidden="true" />
                <span className="hidden lg:inline">Help &amp; feedback</span>
              </FeedbackButton>
            </div>
          </div>
        </header>
        {!mobileOpen && (
          <aside
            id="workspace-sidebar"
            className="workspace-sidebar hidden flex-col gap-4 self-start px-4 pb-4 lg:flex"
            aria-label="Workspace sidebar"
          >
            {sidebar}
          </aside>
        )}
        <DialogContent className="workspace-theme inset-y-0 left-0 top-0 flex h-svh w-72 max-w-[calc(100%-3rem)] translate-x-0 translate-y-0 flex-col gap-5 rounded-none border-r bg-sidebar p-4 text-foreground sm:max-w-72">
          <DialogTitle className="sr-only">Workspace navigation</DialogTitle>
          <DialogDescription className="sr-only">
            Navigate your CiteScout workspace.
          </DialogDescription>
          {brandHome}
          {sidebar}
        </DialogContent>
        <div className="workspace-panel min-w-0">
          <div className="workspace-page-body">
            <main
              id="main"
              ref={main}
              tabIndex={-1}
              className="mx-auto max-w-[1440px] space-y-4 p-4 outline-none md:p-6"
            >
              {fixture.requested && (
                <div
                  role="status"
                  className="text-meta flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning-border bg-warning-bg px-3 py-2 text-warning"
                >
                  <span className="font-medium">
                    Fixture workspace — synthetic data · no provider calls
                  </span>
                  <Button variant="outline" size="sm" onClick={leaveFixture}>
                    Exit fixture
                  </Button>
                  {!fixture.enabled && (
                    <span className="w-full">
                      This local fixture is unavailable in this environment. Live requests remain
                      blocked.
                    </span>
                  )}
                </div>
              )}
              {context && resource.error && (
                <div
                  className="text-body flex items-center gap-3 text-text-secondary"
                  role="status"
                >
                  Showing the last loaded workspace.
                  <Button size="sm" variant="outline" onClick={() => void resource.reload()}>
                    Retry
                  </Button>
                </div>
              )}
              {context ? (
                <div>
                  <Outlet context={context} />
                </div>
              ) : resource.loading ? (
                <StateBlock variant="loading" title="Loading your workspace…" rows={4} />
              ) : (
                <StateBlock
                  variant="error"
                  title="Could not load your workspace"
                  description={resource.error?.message ?? 'Try again.'}
                  primaryAction={
                    <Button
                      onClick={fixture.requested ? leaveFixture : () => void resource.reload()}
                    >
                      {fixture.requested ? 'Exit fixture' : 'Retry'}
                    </Button>
                  }
                />
              )}
            </main>
          </div>
        </div>
      </div>
    </Dialog>
  );
  return project && plan?.id !== 'legacy_perplexity' ? (
    <WorkspaceGuide key={project.id} projectId={project.id}>
      {shell}
    </WorkspaceGuide>
  ) : (
    shell
  );
}
interface IdentityDraft {
  brandName: string;
  canonicalDomain: string;
  competitors: { id?: string; name: string; canonicalDomain: string | null }[];
}
function IdentityFields({
  value,
  set,
  disabled,
  domainReadOnly,
}: {
  value: IdentityDraft;
  set: (value: IdentityDraft) => void;
  disabled?: boolean;
  domainReadOnly?: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1 text-sm">
          Company name
          <Input
            required
            maxLength={80}
            value={value.brandName}
            onChange={(e) => {
              set({ ...value, brandName: e.target.value });
            }}
          />
        </label>
        <label className="space-y-1 text-sm">
          Company domain
          <Input
            required
            placeholder="example.com"
            readOnly={domainReadOnly}
            value={value.canonicalDomain}
            onChange={(e) => {
              set({ ...value, canonicalDomain: e.target.value });
            }}
          />
        </label>
      </div>
      <p className="text-sm font-medium">One to three meaningful competitors</p>
      {value.competitors.map((competitor, index) => (
        <div key={competitor.id ?? index} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <Input
            aria-label={`Competitor ${String(index + 1)} name`}
            required
            placeholder="Company name"
            maxLength={80}
            value={competitor.name}
            onChange={(e) => {
              set({
                ...value,
                competitors: value.competitors.map((c, i) =>
                  i === index ? { ...c, name: e.target.value } : c,
                ),
              });
            }}
          />
          <Input
            aria-label={`Competitor ${String(index + 1)} domain`}
            placeholder="Domain (optional)"
            value={competitor.canonicalDomain ?? ''}
            onChange={(e) => {
              set({
                ...value,
                competitors: value.competitors.map((c, i) =>
                  i === index ? { ...c, canonicalDomain: e.target.value } : c,
                ),
              });
            }}
          />
          <Button
            type="button"
            variant="ghost"
            disabled={value.competitors.length === 1}
            onClick={() => {
              set({ ...value, competitors: value.competitors.filter((_, i) => i !== index) });
            }}
          >
            Remove
          </Button>
        </div>
      ))}
      {value.competitors.length < 3 && (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            set({
              ...value,
              competitors: [...value.competitors, { name: '', canonicalDomain: null }],
            });
          }}
        >
          Add competitor
        </Button>
      )}
    </fieldset>
  );
}
interface RunView {
  runId: string;
  status: string;
  terminal: boolean;
  nextRetryAt: string | null;
  counts: {
    selected: number;
    successful: number;
    failed: number;
    pending: number;
    running: number;
  };
  items: {
    questionId: string;
    text: string;
    status: string;
    reason: string | null;
    failureCode: string | null;
    observationId: string | null;
    dueAt: string | null;
  }[];
}
const runPending = (run: RunView) => !run.terminal;
export function RunProgress({ id }: { id: string }) {
  const run = useResource<RunView>(`/scans/${id}`, runPending);
  if (!run.data) return <Failure error={run.error} />;
  return (
    <section className={`${box} space-y-2`} aria-live="polite">
      <h2 className="text-section-title text-foreground">
        {run.data.counts.successful} of {run.data.counts.selected} answers captured ·{' '}
        {run.data.status}
      </h2>
      <p className="text-body text-text-secondary">
        {run.data.nextRetryAt
          ? `Next eligible attempt: ${time(run.data.nextRetryAt)}`
          : run.data.counts.successful
            ? 'Open an answer to inspect the evidence.'
            : 'No usable answer has been captured yet.'}
      </p>
      {run.data.terminal && run.data.counts.successful === 0 && (
        <p className="text-sm">
          This check ended without a usable answer.{' '}
          <FeedbackButton className="h-auto min-h-0 p-0 text-sm underline">
            Contact the founder for help
          </FeedbackButton>
          .
        </p>
      )}
      {run.data.items
        .filter((i) => i.failureCode ?? i.reason)
        .map((i) => (
          <p key={i.questionId} className="text-sm">
            {i.text} — {i.failureCode ?? i.reason}
          </p>
        ))}
    </section>
  );
}
export function V2Questions() {
  const fixture = fixtureMode();
  const context = useOutletContext<WorkspaceContext>();
  const { data } = context;
  const [params, setParams] = useSearchParams();
  const rows = useResource<V2QuestionsPayload>(data.project ? '/questions' : null, true);
  const geoSettings = useResource<GeoSettings>(data.project ? '/geo/settings' : null);
  const action = useAction(async () => {
    await rows.reload();
    await context.reload();
  });
  if (!data.project) return <Navigate to="/app/onboarding" replace />;
  const runId = fixture.requested
    ? null
    : (params.get('run') ?? sessionStorage.getItem('citescout-run'));
  const active = data.project.questions.filter((q) => q.enabled && !q.archivedAt);
  const reason = geoSettings.error
    ? 'Monitoring configuration unavailable. Reload before starting a check.'
    : !data.scansEnabled
      ? 'Monitoring is paused. Saved answers remain available.'
      : !data.canScan && data.trial?.state !== 'eligible'
        ? 'Monitoring access is inactive. Review your plan in Settings.'
        : data.usage.today >= data.usage.dailyLimit
          ? 'Daily observation limit reached.'
          : data.usage.month >= data.usage.monthlyLimit
            ? 'Monthly observation limit reached.'
            : !active.length
              ? 'Add an active prompt before monitoring.'
              : null;
  async function start() {
    if (
      geoSettings.loading ||
      geoSettings.error ||
      !usesLegacyMonitoring(data, geoSettings.data?.configured) ||
      reason
    )
      return;
    await action.run(async () => {
      const result = await api<{ runId: string }>('/scans', {
        mode: data.canScan ? 'today' : 'baseline',
      });
      sessionStorage.setItem('citescout-run', result.runId);
      setParams({ run: result.runId });
    });
  }
  return (
    <PromptWorkspace
      settings={geoSettings}
      onChange={async () => {
        await rows.reload();
        await context.reload();
      }}
      notice={
        <>
          <Failure error={action.error} />
          {runId && <RunProgress id={runId} />}
        </>
      }
      legacyMonitor={
        <div className="space-y-2">
          <Button
            disabled={action.busy || geoSettings.loading || Boolean(reason)}
            aria-describedby="legacy-prompt-monitor-status"
            onClick={() => void start()}
          >
            Monitor Prompts
          </Button>
          <p id="legacy-prompt-monitor-status" className="max-w-sm text-meta text-muted-foreground">
            {reason ?? 'Perplexity · daily checks within your allowance.'}
          </p>
          {reason && (
            <Link className="text-meta text-primary hover:underline" to="/app/settings">
              Review monitoring settings
            </Link>
          )}
        </div>
      }
      legacy={
        <>
          <p className="text-body text-text-secondary">
            These saved Perplexity answers use literal brand matching, separately from multi-engine
            answer analysis. A name match is not a recommendation or ranking.
          </p>
          <Failure error={action.error ?? rows.error} />
          {rows.loading ? (
            <p role="status">Loading saved answers…</p>
          ) : rows.error ? (
            <Button variant="outline" onClick={() => void rows.reload()}>
              Retry saved answers
            </Button>
          ) : rows.data?.questions.length ? (
            <div className="divide-y rounded-lg border">
              {rows.data.questions.map((q) => (
                <QuestionCard
                  key={q.id}
                  q={q}
                  canEdit={!['baseline', 'waiting', 'followup'].includes(data.trial?.state ?? '')}
                  canResume={data.canScan}
                  busy={action.busy}
                  mutate={(work) => action.run(work)}
                />
              ))}
            </div>
          ) : (
            <Notice>No previous Perplexity answers yet.</Notice>
          )}
        </>
      }
    />
  );
}
function QuestionCard({
  q,
  canEdit,
  canResume,
  busy,
  mutate,
}: {
  q: V2QuestionRow;
  canEdit: boolean;
  canResume: boolean;
  busy: boolean;
  mutate: (work: () => Promise<unknown>) => Promise<void>;
}) {
  return (
    <article className="min-w-0 space-y-3 break-words p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="max-w-3xl text-body font-medium text-foreground">{q.text}</h2>
        <span className="text-meta text-muted-foreground">
          {q.archivedAt ? 'Archived' : q.enabled ? 'Active' : 'Paused'}
        </span>
      </div>
      <p className="text-sm">
        {q.contextChanged
          ? 'New baseline needed: configuration changed'
          : q.latest
            ? `${q.latest.brandMatched ? 'Brand match found' : 'No brand match found'}${q.latest.competitors.length ? ` · ${q.latest.competitors.join(', ')}` : ''}`
            : 'Awaiting a successful answer'}
      </p>
      <p className="text-body text-text-secondary">
        {q.delta?.summary ?? 'Baseline investigation'}
        {q.stale ? ' · Last answer is stale' : ''}
      </p>
      <p className="text-meta text-muted-foreground">
        {q.latest
          ? `Last successful check: ${time(q.latest.capturedAt)}`
          : 'No successful check yet'}
        {q.latestAttempt?.status === 'failed'
          ? ` · Latest attempt failed: ${q.latestAttempt.failureCode ?? 'provider error'}`
          : ''}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline" size="sm">
          <Link to={`/app/questions/${q.id}${q.latest ? `?observation=${q.latest.id}` : ''}`}>
            {q.previousId ? 'Compare checks' : 'Inspect answer'}
          </Link>
        </Button>
        {canEdit && (
          <>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy || ((!q.enabled || Boolean(q.archivedAt)) && !canResume)}
              onClick={() =>
                void mutate(() =>
                  api(
                    `/questions/${q.id}`,
                    {
                      action: q.enabled && !q.archivedAt ? 'pause' : 'resume',
                      expectedUpdatedAt: q.updatedAt,
                    },
                    'PATCH',
                  ),
                )
              }
            >
              {q.enabled && !q.archivedAt ? 'Pause' : 'Resume'}
            </Button>
            {!q.archivedAt && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  void mutate(() =>
                    api(
                      `/questions/${q.id}`,
                      { action: 'archive', expectedUpdatedAt: q.updatedAt },
                      'PATCH',
                    ),
                  )
                }
              >
                Archive
              </Button>
            )}
          </>
        )}
      </div>
    </article>
  );
}
export function V2QuestionDetail() {
  const { questionId } = useParams();
  const { data: project } = useOutletContext<WorkspaceContext>();
  const [params, setParams] = useSearchParams();
  const [cursor, setCursor] = useState<string | null>(null);
  const history = useResource<V2HistoryPayload>(
    questionId
      ? `/questions/${questionId}/history${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`
      : null,
    true,
  );
  const selected =
    params.get('observation') ?? history.data?.entries.find((e) => e.kind === 'observation')?.id;
  const compareTo = params.get('compareTo');
  const evidence = useResource<V2ObservationPayload>(
    selected
      ? `/observations/${selected}${compareTo ? `?compareTo=${encodeURIComponent(compareTo)}` : ''}`
      : null,
  );
  const action = useAction(history.reload);
  const [replacement, setReplacement] = useState('');
  const navigate = useNavigate();
  const matchesQuestion = evidence.data?.observation.questionId === questionId;
  useInspection(
    matchesQuestion && evidence.data?.observation.capture
      ? evidence.data.observation.id
      : undefined,
    matchesQuestion && evidence.data?.delta?.eligible ? evidence.data.comparison?.id : undefined,
  );
  function select(id: string, comparison?: string | null) {
    setParams({ observation: id, ...(comparison ? { compareTo: comparison } : {}) });
  }
  const canEditDraft = Boolean(
    history.data &&
    !cursor &&
    history.data.entries.length === 0 &&
    !['baseline', 'waiting', 'followup'].includes(project.trial?.state ?? ''),
  );
  return (
    <section className="space-y-6">
      <Link to="/app/questions" className="text-body text-primary hover:underline">
        ← Back to Prompts
      </Link>
      <h1 className="text-page-title text-foreground">
        {history.data?.question.text ?? 'Question history'}
      </h1>
      <Failure error={history.error ?? evidence.error ?? action.error} />
      <Notice>
        One observed API answer per check. Name/domain matches and returned sources are evidence to
        inspect; changes do not establish cause.
      </Notice>
      {history.data?.entries[0]?.kind === 'attempt' && (
        <Notice>
          Latest attempt: {history.data.entries[0].status} ·{' '}
          {history.data.entries[0].failureCode ?? 'Check in progress'}. Earlier successful evidence
          remains below.
        </Notice>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <label className="text-sm">
          Observation{' '}
          <select
            className="ml-2 h-9 max-w-full rounded-md border border-border-strong bg-background px-2 text-body text-foreground"
            value={selected ?? ''}
            onChange={(e) => {
              select(e.target.value);
            }}
          >
            <option value="" disabled>
              Select an answer
            </option>
            {history.data?.entries
              .filter((e) => e.kind === 'observation')
              .map((e) => (
                <option key={e.id} value={e.id}>
                  {time(e.at)}
                  {e.evidenceVersion?.startsWith('legacy') ? ' · Legacy' : ''}
                </option>
              ))}
          </select>
        </label>
        {matchesQuestion && evidence.data && (
          <>
            <Button
              size="sm"
              variant="outline"
              disabled={!evidence.data.previousId}
              onClick={() => {
                select(evidence.data?.observation.id ?? '', evidence.data?.previousId);
              }}
            >
              Previous check
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!evidence.data.baselineId}
              onClick={() => {
                select(evidence.data?.observation.id ?? '', evidence.data?.baselineId);
              }}
            >
              Baseline
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                void action.run(async () => {
                  if (typeof navigator.clipboard === 'undefined')
                    throw new Error('Clipboard is unavailable in this browser.');
                  await navigator.clipboard.writeText(
                    `${location.origin}/app/questions/${questionId ?? ''}?observation=${selected ?? ''}${compareTo ? `&compareTo=${compareTo}` : ''}`,
                  );
                  notify('success', 'Evidence link copied');
                }, 'Could not copy evidence link')
              }
            >
              Copy evidence link
            </Button>
          </>
        )}
      </div>
      {matchesQuestion && evidence.data ? (
        <>
          <h2 className="text-section-title text-foreground">
            {evidence.data.delta?.summary ??
              (evidence.data.comparisonReason === 'legacy_provenance'
                ? 'Legacy evidence: historical context is incomplete'
                : 'Baseline · no comparable earlier observation')}
          </h2>
          {evidence.data.delta?.eligible && (
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              {(['returnedSources', 'citedSources'] as const).map((key) => {
                const delta = evidence.data?.delta?.[key];
                if (!delta) return null;
                return (
                  <div key={key} className="rounded-lg border p-3">
                    <h3 className="font-medium">
                      {key === 'returnedSources' ? 'Returned sources' : 'Cited sources'}
                    </h3>
                    {delta.available ? (
                      <div>
                        <p>
                          {delta.added.length} added · {delta.removed.length} removed
                        </p>
                        <ul className="mt-2 space-y-1 break-all text-xs">
                          {delta.added.map((url) => (
                            <li key={`added:${url}`}>Added: {url}</li>
                          ))}
                          {delta.removed.map((url) => (
                            <li key={`removed:${url}`}>Removed: {url}</li>
                          ))}
                        </ul>
                      </div>
                    ) : (
                      <p className="text-muted-foreground">
                        Comparison unavailable: {delta.reason?.replaceAll('_', ' ')}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {evidence.data.delta?.eligible && (
            <ul className="space-y-1 text-sm">
              {evidence.data.delta.competitors.map((entity) => (
                <li key={entity.id}>
                  {entity.name}: match {entity.change}
                </li>
              ))}
            </ul>
          )}
          {evidence.data.comparison && (
            <p className="text-body text-text-secondary">
              {Math.round(
                (Date.parse(evidence.data.observation.capturedAt) -
                  Date.parse(evidence.data.comparison.capturedAt)) /
                  3600000,
              )}{' '}
              hours between captured answers. Intermediate checks may be missing.
            </p>
          )}
          <div className={`grid min-w-0 gap-5 ${evidence.data.comparison ? 'lg:grid-cols-2' : ''}`}>
            {evidence.data.comparison && (
              <Answer observation={evidence.data.comparison} label="Before" />
            )}
            <Answer
              observation={evidence.data.observation}
              label={evidence.data.comparison ? 'After' : 'Captured answer'}
            />
          </div>
        </>
      ) : (
        !evidence.loading && <Notice>No usable answer is available for this selection.</Notice>
      )}
      <details className={box}>
        <summary className="cursor-pointer text-body font-medium text-foreground">
          All check outcomes
        </summary>
        <ul className="mt-3 space-y-2 text-sm">
          {history.data?.entries.map((e) => (
            <li key={e.id}>
              {time(e.at)} · {e.status}
              {e.failureCode ? ` · ${e.failureCode}` : ''}
              {e.kind === 'observation' && (
                <button
                  className="ml-3 underline"
                  onClick={() => {
                    select(e.id);
                  }}
                >
                  Open
                </button>
              )}
            </li>
          ))}
        </ul>
        <div className="mt-4 flex gap-2">
          {cursor && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setCursor(null);
              }}
            >
              Latest
            </Button>
          )}
          {history.data?.nextCursor && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setCursor(history.data?.nextCursor ?? null);
              }}
            >
              Older checks
            </Button>
          )}
        </div>
      </details>
      {(project.canScan || canEditDraft) && history.data && (
        <details className={box}>
          <summary className="cursor-pointer text-body font-medium text-foreground">
            {canEditDraft ? 'Edit draft question' : 'Replace this question'}
          </summary>
          <form
            className="mt-4 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void action.run(async () => {
                if (canEditDraft) {
                  await api(
                    `/questions/${questionId ?? ''}`,
                    { text: replacement, expectedUpdatedAt: history.data?.question.updatedAt },
                    'PATCH',
                  );
                  setReplacement('');
                  return;
                }
                const result = await api<{ id: string }>(
                  `/questions/${questionId ?? ''}/replacement`,
                  {
                    text: replacement,
                  },
                );
                await navigate(`/app/questions/${result.id}`);
                setCursor(null);
                setReplacement('');
              });
            }}
          >
            <p className="text-body text-text-secondary">
              {canEditDraft
                ? 'A draft can be edited until its first attempt is claimed.'
                : 'The old question and its evidence will remain archived. The replacement starts a new baseline.'}
            </p>
            <Textarea
              required
              minLength={10}
              maxLength={500}
              value={replacement}
              onChange={(e) => {
                setReplacement(e.target.value);
              }}
            />
            <Button disabled={action.busy}>
              {canEditDraft ? 'Save draft' : 'Create replacement'}
            </Button>
          </form>
        </details>
      )}
    </section>
  );
}
function Answer({ observation: o, label }: { observation: V2Observation; label: string }) {
  const capture = o.capture;
  const cited = new Set(
    capture?.links.filter((l) => l.status === 'verified').flatMap((l) => l.sourceKeys),
  );
  function markedText(text: string, start: number) {
    return highlight(text, capture?.entities.flatMap((entity) => entity.matchedTerms) ?? []).map(
      (part, index) =>
        part.marked ? (
          <mark
            key={`${String(start)}-${String(index)}`}
            className="rounded-sm bg-warning-border/70 text-inherit"
          >
            {part.text}
          </mark>
        ) : (
          part.text
        ),
    );
  }
  function textWithMarkers(part: NonNullable<V2Observation['capture']>['textParts'][number]) {
    const links =
      capture?.links
        .filter(
          (l) =>
            l.itemIndex === part.itemIndex &&
            l.contentIndex === part.contentIndex &&
            l.status === 'verified',
        )
        .sort((a, b) => a.start - b.start) ?? [];
    const fragments: ReactNode[] = [];
    let offset = 0;
    for (const link of links) {
      fragments.push(...markedText(part.text.slice(offset, link.start), offset));
      fragments.push(
        <a
          key={link.start}
          className="underline decoration-primary"
          href={`#source-${o.id}-${link.sourceKeys[0]?.replace(':', '-') ?? ''}`}
        >
          {part.text.slice(link.start, link.end)}
        </a>,
      );
      offset = link.end;
    }
    fragments.push(...markedText(part.text.slice(offset), offset));
    return fragments;
  }
  return (
    <article className={`${box} min-w-0 space-y-4`}>
      <header>
        <p className="text-meta text-muted-foreground">
          {label} · {time(o.capturedAt)}
        </p>
        <p className="mt-2 text-sm font-medium">{o.questionText}</p>
      </header>
      {!capture ? (
        <>
          <Notice>
            Legacy normalized answer. The original response and historical configuration were not
            retained. The question label may reflect later edits.
          </Notice>
          <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed">
            {o.legacyText ?? 'No answer text retained.'}
          </pre>
          <h3 className="font-medium">Legacy returned sources — citation use unverified</h3>
          <ul className="space-y-2 text-sm">
            {o.legacySources.map((source, index) => (
              <li key={index}>
                <a
                  className="inline-flex min-w-0 items-start gap-2 break-all underline"
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <SourceIcon url={source.url} />
                  {source.title ?? source.url}
                </a>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <ul className="flex flex-wrap gap-2 text-xs">
            {capture.entities.map((e) => (
              <li
                key={e.id}
                className="rounded-sm border px-2 py-0.5 text-meta text-text-secondary"
              >
                {e.name}: {e.matched ? 'match found' : 'no match found'}
              </li>
            ))}
          </ul>
          <div className="space-y-3">
            {capture.textParts.map((part) => (
              <pre
                key={`${String(part.itemIndex)}:${String(part.contentIndex)}`}
                className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed"
              >
                {textWithMarkers(part)}
              </pre>
            ))}
          </div>
          <section className="border-t pt-4">
            <h3 className="font-medium">Cited sources — matched by answer markers</h3>
            <p className="mt-1 text-meta text-muted-foreground">
              {cited.size
                ? `${String(cited.size)} linked source records. Linkage does not establish factual support.`
                : 'Citation use unverified.'}
            </p>
            {capture.citationStatus === 'unresolved' && (
              <p className="mt-2 text-sm">Some citation references could not be resolved.</p>
            )}
          </section>
          <section>
            <h3 className="font-medium">Returned sources</h3>
            {capture.sourceParseStatus === 'partial' && (
              <p className="text-body text-warning">Some source data could not be read.</p>
            )}
            {capture.sources.length === 0 && (
              <p className="mt-2 text-body text-text-secondary">
                {capture.sourceParseStatus === 'complete'
                  ? 'No source records returned.'
                  : 'Source records unavailable.'}
              </p>
            )}
            <ul className="mt-2 divide-y">
              {capture.sources.map((source) => (
                <li
                  id={`source-${o.id}-${source.key.replace(':', '-')}`}
                  key={source.key}
                  className="min-w-0 py-3 text-sm"
                >
                  <a
                    className="inline-flex min-w-0 items-start gap-2 break-words underline"
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      emitEvent('source_opened', o.id, { sourceKey: source.key });
                    }}
                  >
                    <SourceIcon url={source.url} />
                    {source.title ?? source.hostname}
                  </a>
                  <p className="mt-1 break-all text-meta text-muted-foreground">{source.url}</p>
                  <p className="mt-1 text-xs">
                    {cited.has(source.key) ? 'Cited by matched marker' : 'Citation use unverified'}
                  </p>
                </li>
              ))}
            </ul>
          </section>
          <details className="border-t pt-3 text-meta text-muted-foreground">
            <summary className="cursor-pointer">Capture metadata and methodology</summary>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-2">
              <dt>Provider</dt>
              <dd>Perplexity Agent API</dd>
              <dt>Model</dt>
              <dd className="break-all">{capture.model}</dd>
              <dt>Preset</dt>
              <dd>{o.context?.preset}</dd>
              <dt>Status</dt>
              <dd>{capture.providerStatus}</dd>
              <dt>Response ID</dt>
              <dd className="break-all">{capture.responseId}</dd>
              <dt>Output tokens</dt>
              <dd>
                {capture.outputTokens ?? 'Not reported'} / {o.context?.maxOutputTokens}
              </dd>
            </dl>
            {capture.outputTokens !== null &&
              o.context &&
              capture.outputTokens >= o.context.maxOutputTokens && (
                <p className="mt-2">Output reached the configured token limit.</p>
              )}
            <p className="mt-3">
              Text parts preserve returned whitespace and boundaries. Sources are records returned
              with this API response, not archived page contents.
            </p>
            <a className="mt-3 inline-block underline" href={`/api/v2/observations/${o.id}/raw`}>
              Download original response JSON
            </a>
          </details>
        </>
      )}
    </article>
  );
}
export interface Billing extends PlanBillingStatus {
  checkoutAvailable: boolean;
  portalAvailable: boolean;
  availabilityMessage: string | null;
  subscription: { status: string; testMode: boolean; endsAt: string | null } | null;
}
const settingsTabs = [
  ['#brand-context', 'Workspace & brand'],
  ['#monitoring', 'Monitoring'],
  ['#subscription', 'Billing & usage'],
  ['#account', 'Account'],
] as const;
const aiToolsTab = ['#ai-tools', 'AI tools'] as const;

export function V2Settings() {
  const fixture = fixtureMode();
  const { hash, pathname, search } = useLocation();
  const { data, reload } = useOutletContext<WorkspaceContext>();
  const tabs = usePublicConfig()?.mcpAvailable ? [...settingsTabs, aiToolsTab] : settingsTabs;
  const activeTab =
    tabs.find(([target]) => target === hash)?.[0] ??
    (new URLSearchParams(search).has('checkout') ? '#subscription' : '#brand-context');
  const showBrand = activeTab === '#brand-context';
  const showMonitoring = activeTab === '#monitoring';
  const showBilling = activeTab === '#subscription';
  const project = data.project;
  const checkoutReturn = new URLSearchParams(search).get('checkout') === 'complete';
  const billing = useResource<Billing>(
    showBilling && project && !checkoutReturn ? '/api/billing/status' : null,
  );
  const action = useAction(reload);
  const [identity, setIdentity] = useState<{ value: IdentityDraft; version: number } | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [forfeit, setForfeit] = useState(false);
  if (!project) return <Navigate to="/app/onboarding" replace />;
  if (checkoutReturn) return <Navigate to="/app/billing?checkout=complete" replace />;
  const locked = ['baseline', 'waiting', 'followup'].includes(data.trial?.state ?? '');

  return (
    <section className="space-y-4">
      <WorkspaceHeading title="Settings" />
      <nav aria-label="Settings sections" className="workspace-tabs flex-wrap">
        {tabs.map(([target, label]) => (
          <Link
            key={target}
            to={{ pathname, search, hash: target }}
            preventScrollReset
            aria-current={activeTab === target ? 'location' : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>
      <Failure error={(activeTab === '#account' ? action.error : null) ?? billing.error} />
      {(showBrand || showMonitoring) && (
        <div
          className={
            showBrand
              ? 'grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]'
              : undefined
          }
        >
          {showBrand && (
            <section
              id="brand-context"
              className={`${box} scroll-mt-20 space-y-4`}
              aria-labelledby="brand-settings-title"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="brand-settings-title" className="text-section-title text-foreground">
                  Workspace identity
                </h2>
                <WorkspaceModal
                  title="Edit brand and competitors"
                  open={identity !== null}
                  onOpenChange={(open) => {
                    if (action.busy) return;
                    action.clearError();
                    setIdentity(
                      open
                        ? {
                            value: {
                              brandName: project.brandName,
                              canonicalDomain: project.canonicalDomain,
                              competitors: project.competitors,
                            },
                            version: project.contextVersion,
                          }
                        : null,
                    );
                  }}
                  trigger={
                    <Button variant="outline" size="sm">
                      Edit brand and competitors
                    </Button>
                  }
                >
                  {identity && (
                    <form
                      aria-label="Brand configuration"
                      className="space-y-4"
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (locked || action.busy) return;
                        void action.run(async () => {
                          await api(
                            '/project',
                            { ...identity.value, expectedContextVersion: identity.version },
                            'PATCH',
                          );
                          setIdentity(null);
                          notify('success', 'Workspace settings saved');
                        });
                      }}
                    >
                      <IdentityFields
                        value={identity.value}
                        set={(value) => {
                          setIdentity({ ...identity, value });
                        }}
                        disabled={locked || action.busy}
                      />
                      <p className="text-sm text-muted-foreground">
                        Brand changes start a new baseline for future checks.
                      </p>
                      <Failure error={action.error} />
                      <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
                        <Button
                          type="button"
                          variant="outline"
                          disabled={action.busy}
                          onClick={() => {
                            setIdentity(null);
                          }}
                        >
                          Cancel
                        </Button>
                        {locked ? (
                          <Button
                            type="button"
                            variant="outline"
                            disabled={action.busy}
                            onClick={() => void action.run(() => api('/trial/cancel', {}))}
                          >
                            Stop trial to change configuration
                          </Button>
                        ) : (
                          <Button type="submit" disabled={action.busy}>
                            {action.busy ? 'Saving…' : 'Save configuration'}
                          </Button>
                        )}
                      </div>
                    </form>
                  )}
                </WorkspaceModal>
              </div>
              <div className="flex min-w-0 items-center gap-3">
                <BrandAvatar
                  name={project.brandName}
                  domain={project.canonicalDomain}
                  entityId={project.id}
                />
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold">{project.brandName}</p>
                  <p className="break-words text-sm text-muted-foreground">
                    {project.canonicalDomain}
                  </p>
                </div>
              </div>
              <div className="space-y-1 border-t pt-3">
                <h3 className="text-sm font-semibold">Competitors</h3>
                {project.competitors.length > 0 ? (
                  <ul className="divide-y">
                    {project.competitors.map((competitor) => (
                      <li key={competitor.id} className="flex min-w-0 items-center gap-3 py-2">
                        <BrandAvatar
                          name={competitor.name}
                          domain={competitor.canonicalDomain}
                          entityId={competitor.id}
                        />
                        <div className="min-w-0">
                          <p className="break-words text-sm font-medium">{competitor.name}</p>
                          {competitor.canonicalDomain && (
                            <p className="break-words text-xs text-muted-foreground">
                              {competitor.canonicalDomain}
                            </p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">No competitors added</p>
                )}
              </div>
              {locked && (
                <p className="text-sm text-muted-foreground">
                  Brand changes are locked during the trial.
                </p>
              )}
            </section>
          )}
          <GeoSettingsPanel summary={showBrand} />
        </div>
      )}
      {showBilling && (
        <section id="subscription" className={`${box} max-w-3xl scroll-mt-20 space-y-4`}>
          <h2 className="text-section-title text-foreground">Monitoring and billing</h2>
          <p className="text-sm">
            {billing.loading
              ? 'Loading plan…'
              : billing.error
                ? 'Subscription status unavailable.'
                : billing.data?.subscription
                  ? subscriptionLabel(billing.data.plan)
                  : 'No subscription'}
          </p>
          {!billing.loading && !billing.error && (
            <p className="text-body text-text-secondary">
              Subscription: {billing.data?.subscription?.status ?? 'No subscription'}
              {billing.data?.subscription?.testMode ? ' · Test-mode billing' : ''}
            </p>
          )}
          {billing.data?.availabilityMessage && <Notice>{billing.data.availabilityMessage}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <Link to="/app/billing">View plans &amp; usage</Link>
            </Button>
            {billing.error && (
              <Button variant="ghost" onClick={() => void billing.reload()}>
                Retry
              </Button>
            )}
          </div>
        </section>
      )}
      {activeTab === '#ai-tools' && (
        <div id="ai-tools" className="max-w-3xl">
          <AiTools />
        </div>
      )}
      {activeTab === '#account' && <EmailUpdates fixture={fixture.requested} />}
      {activeTab === '#account' && (
        <section id="account" className={`${box} max-w-3xl scroll-mt-20 space-y-4`}>
          <h2 className="text-section-title text-foreground">Delete account permanently</h2>
          <p className="text-body text-text-secondary">
            This removes your project, evidence and product events. Cancel renewal in the billing
            portal first. You must have signed in within the last 15 minutes.
          </p>
          <label className="block max-w-xs space-y-1 text-sm">
            Type DELETE
            <Input
              value={confirmation}
              onChange={(event) => {
                setConfirmation(event.target.value);
              }}
            />
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 shrink-0 accent-primary"
              checked={forfeit}
              onChange={(event) => {
                setForfeit(event.target.checked);
              }}
            />
            I forfeit any remaining access and understand my evidence will be deleted.
          </label>
          <Button
            variant="destructive"
            disabled={confirmation !== 'DELETE' || !forfeit || action.busy || fixture.requested}
            onClick={() => {
              if (fixture.requested) return;
              void action.run(async () => {
                await api('/api/account', { confirmation, forfeitRemainingAccess: true }, 'DELETE');
                window.location.assign('/');
              }, 'Could not delete account');
            }}
          >
            Delete account
          </Button>
          {fixture.requested && (
            <p className="text-meta text-muted-foreground">
              Account deletion is unavailable in this fixture.
            </p>
          )}
        </section>
      )}
    </section>
  );
}

interface EmailPreferences {
  weeklyDigest: boolean;
  competitorAlerts: boolean;
}
const emailOptions = [
  {
    key: 'weeklyDigest',
    title: 'Weekly summary',
    text: 'Every Monday: how often AI answers named your brand, by engine, and the competitor recommended most.',
  },
  {
    key: 'competitorAlerts',
    title: 'Competitor alerts',
    text: 'When a tracked competitor moves ahead of your brand in saved answers. At most one a day.',
  },
] as const;

function EmailUpdates({ fixture }: { fixture: boolean }) {
  const prefs = useResource<EmailPreferences>(fixture ? null : '/api/email/preferences');
  const action = useAction(prefs.reload);
  return (
    <section
      id="email-updates"
      className={`${box} max-w-3xl space-y-4`}
      aria-labelledby="email-updates-title"
    >
      <h2 id="email-updates-title" className="text-section-title text-foreground">
        Email updates
      </h2>
      <p className="text-body text-text-secondary">
        These emails are about your own saved checks. Turn either one off here, or use the
        unsubscribe link in any of them.
      </p>
      {fixture ? (
        <p className="text-meta text-muted-foreground">
          Email settings are unavailable in this fixture.
        </p>
      ) : prefs.error ? (
        <Failure error={prefs.error} />
      ) : (
        <ul className="divide-y">
          {emailOptions.map((option) => (
            <li key={option.key} className="flex items-start justify-between gap-4 py-3">
              <div className="min-w-0">
                <p id={`email-${option.key}`} className="text-sm font-medium">
                  {option.title}
                </p>
                <p className="text-sm text-muted-foreground">{option.text}</p>
              </div>
              <Switch
                aria-labelledby={`email-${option.key}`}
                checked={prefs.data?.[option.key] ?? false}
                disabled={!prefs.data || action.busy}
                onCheckedChange={(checked) => {
                  const current = prefs.data;
                  if (!current) return;
                  void action.run(async () => {
                    await api(
                      '/api/email/preferences',
                      { ...current, [option.key]: checked },
                      'PUT',
                    );
                    notify('success', 'Email settings saved');
                  }, 'Could not save email settings');
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function LegacyEvidenceRedirect() {
  const [params] = useSearchParams();
  const id = params.get('observation');
  const evidence = useResource<V2ObservationPayload>(id ? `/observations/${id}` : null);
  if (!id) return <Navigate to="/app/questions" replace />;
  if (evidence.data)
    return (
      <Navigate
        to={`/app/questions/${evidence.data.observation.questionId}?observation=${id}`}
        replace
      />
    );
  return evidence.error ? (
    <Failure error={evidence.error} />
  ) : (
    <p role="status">Opening saved evidence…</p>
  );
}

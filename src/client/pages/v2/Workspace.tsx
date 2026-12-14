import { useEffect, useRef, useState, type ReactNode, type SubmitEvent } from 'react';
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
  PanelLeft,
  FileText,
  ScrollText,
  ChartNoAxesCombined,
  Check,
  LogOut,
  ChevronDown,
  CircleHelp,
  UserRound,
} from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { z } from 'zod';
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
import { BrandLogo } from '../../components/BrandLogo';
import { BrandAvatar } from '../../components/brand-icons';
import { FeedbackButton } from '../../components/FeedbackButton';
import { WorkspaceHeading } from './WorkspaceHeading';
import { Input } from '../../components/ui/input';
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
  billingSelection,
  billingSelectionQuery,
} from '../../lib/billing-selection';
import { SourceIcon } from '../../components/SourceIdentity';
import { WorkspaceBreadcrumb } from './WorkspaceBreadcrumb';
import { MonitoringNavigation } from './MonitoringNavigation';
import { WorkspaceSearch, WorkspaceNotifications } from './WorkspaceTools';
import { WorkspaceGuide, WorkspaceGuideTrigger } from './WorkspaceGuide';
import { answerQuery } from '../../lib/answer-navigation';
import { saveGuide } from './workspace-guide';
import { normalizeDomain, normalizeText } from '../../../domain/normalization';
import { usesLegacyMonitoring } from '../../lib/monitoring-activity';
import { notify } from '../../lib/notify';
import { usePublicConfig } from '../../lib/public-config';
import { trialRunPath, trialSummary, useTrialStatus } from './geo-trial';
import type { GeoTrial } from '../../../shared/geo-trial';
import { usePageTitle } from '../../use-page-title';
import type { OnboardingSuggestion } from '../../../shared/onboarding';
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
const box = 'min-w-0 break-words rounded-xl border bg-card p-5 shadow-sm';
function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg border bg-muted/40 p-4 text-sm text-muted-foreground">{children}</p>
  );
}
function Failure({ error }: { error: Error | null }) {
  return error ? (
    <p
      role="alert"
      className="rounded-lg border border-destructive/40 p-3 text-sm text-destructive"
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
  const account = useResource<{ user?: { id?: string; email?: string } }>(
    resource.data && !fixture.requested ? '/api/me' : null,
  );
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
  const [monitoringOpen, setMonitoringOpen] = useState(true);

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
  const overviewLink = { label: 'Overview', path: '/app/overview', Icon: LayoutDashboard };
  const monitoringLink = { label: 'Monitoring', path: '/app/questions', Icon: Radar };
  const workspaceLinks = [
    overviewLink,
    monitoringLink,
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
  if (!context) {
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
  const route = pathname.replace(/\/+$/u, '').toLowerCase();
  const isOnboarding = route === '/app/onboarding';
  const billingBeforeSetup =
    route === '/app/billing' && (Boolean(plan) || params.get('checkout') === 'complete');
  if (!project && !isOnboarding && !billingBeforeSetup)
    return <Navigate to={`/app/onboarding${billingSelectionQuery(params)}`} replace />;
  if (isOnboarding && account.loading)
    return (
      <main id="main" className="workspace-theme mx-auto max-w-lg px-5 py-12" role="status">
        Loading your workspace…
      </main>
    );
  if (isOnboarding)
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
  if (!project && billingBeforeSetup) {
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
    'workspace-nav-link flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sidebar-ring';
  const navColors = 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-foreground';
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
        <Icon className="size-[18px] shrink-0" aria-hidden="true" />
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
      className="workspace-sidebar-brand flex h-10 min-w-0 items-center rounded-md"
      aria-label="CiteScout home"
    >
      <BrandLogo className="[&_img]:size-7 [&_span]:text-xl" />
    </Link>
  );
  const sidebarToggle = (
    <Button
      variant="ghost"
      size="icon"
      className="workspace-sidebar-toggle"
      onClick={toggleSidebar}
      aria-label={compactSidebar ? 'Expand sidebar' : 'Collapse sidebar'}
      title={compactSidebar ? 'Expand sidebar' : 'Collapse sidebar'}
      aria-controls="workspace-sidebar"
      aria-expanded={!compactSidebar}
    >
      <PanelLeft aria-hidden />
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
        className="workspace-sidebar-project flex min-h-[54px] shrink-0 items-center gap-2.5 rounded-xl border bg-card p-2.5 transition-colors hover:border-sidebar-ring/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sidebar-ring"
      >
        <BrandAvatar
          entityId={project?.id}
          name={project?.brandName ?? 'CiteScout'}
          domain={project?.canonicalDomain ?? 'cite-scout.com'}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium leading-5">
            {project?.brandName ?? 'Your workspace'}
          </span>
          <span className="block truncate text-[11px] leading-[14px] text-muted-foreground">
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
          {renderNavLink(overviewLink, 'lg:min-h-9')}
          <div className="workspace-nav-section flex items-center gap-1">
            {renderNavLink(monitoringLink, 'lg:min-h-9 grow')}
            <Button
              className="workspace-nav-disclosure"
              variant="ghost"
              size="icon"
              aria-expanded={monitoringOpen}
              aria-label="Monitoring pages"
              onClick={() => {
                setMonitoringOpen(!monitoringOpen);
              }}
            >
              <ChevronDown className={monitoringOpen ? '' : '-rotate-90'} aria-hidden />
            </Button>
          </div>
          {monitoringOpen && (
            <div className="workspace-nav-subgroup ml-4 border-l pl-2">
              {renderNavLink(
                { label: 'Answers', path: '/app/observations', Icon: FileText },
                'lg:min-h-8',
              )}
              {renderNavLink(
                { label: 'Trends', path: '/app/trends', Icon: ChartNoAxesCombined },
                'lg:min-h-8',
              )}
            </div>
          )}
          {workspaceLinks.slice(2, 4).map((item) => renderNavLink(item, 'lg:min-h-9'))}
          {canOpenReports && renderNavLink(reportsLink, 'lg:min-h-9')}
          <p className="workspace-nav-group-label mt-4 px-2.5 pb-1 text-xs font-medium text-muted-foreground">
            Opportunities
          </p>
          {workspaceLinks.slice(4).map((item) => renderNavLink(item, 'lg:min-h-9'))}
        </div>
        <div className="grid gap-1">
          {accountLinks.map((item) => renderNavLink(item, 'lg:min-h-9'))}
          {plan && usage && monthlyPercent !== null && (
            <Link
              to="/app/billing"
              onClick={() => {
                setMobileOpen(false);
              }}
              className="workspace-sidebar-usage mt-5 block rounded-md border bg-background p-2.5 text-xs hover:border-sidebar-ring/40"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate font-medium">{plan.name} plan</span>
                <span className="text-muted-foreground">{monthlyPercent}%</span>
              </div>
              <div aria-hidden="true" className="my-2 h-1 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${String(Math.min(monthlyPercent, 100))}%` }}
                />
              </div>
              <p className="text-[11px] text-muted-foreground">
                {usage.month.toLocaleString()} / {usage.monthlyLimit.toLocaleString()} checks this
                month
              </p>
            </Link>
          )}
        </div>
      </nav>
      <div className="shrink-0 border-t pt-3">
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger asChild>
            <Button
              type="button"
              aria-label="Account"
              variant="ghost"
              className="workspace-sidebar-account h-9 w-full justify-start gap-2.5 px-0 text-left hover:bg-sidebar-accent"
              disabled={action.busy}
            >
              <span
                className="grid size-8 shrink-0 place-items-center rounded-full bg-sidebar-accent text-xs font-semibold"
                aria-hidden="true"
              >
                {email ? email.slice(0, 2).toUpperCase() : <UserRound className="size-4" />}
              </span>
              <span className="min-w-0 flex-1">
                {email && (
                  <span className="block truncate text-xs" title={email}>
                    {email}
                  </span>
                )}
                <span
                  className={email ? 'block text-[11px] text-muted-foreground' : 'block text-sm'}
                >
                  Account
                </span>
              </span>
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Content
            side="top"
            align="start"
            sideOffset={8}
            className="z-[60] min-w-[var(--radix-dropdown-menu-trigger-width)] rounded-md border bg-popover p-1 text-sm text-popover-foreground shadow-lg"
          >
            <DropdownMenu.Item
              className="flex min-h-10 cursor-default items-center gap-2.5 rounded-sm px-2.5 outline-none data-[highlighted]:bg-muted"
              onSelect={() => void signOut()}
            >
              <LogOut className="size-4" aria-hidden="true" />
              Sign out
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Root>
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
              <WorkspaceNotifications hasProject={Boolean(project)} />
              <FeedbackButton
                support
                className="w-11 justify-center px-0 text-muted-foreground sm:w-9 lg:w-auto lg:px-2.5"
                ariaLabel="Help & feedback"
              >
                <CircleHelp className="size-[18px]" aria-hidden="true" />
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
            {compactSidebar && sidebarToggle}
            {sidebar}
          </aside>
        )}
        <DialogContent className="workspace-theme inset-y-0 left-0 top-0 flex h-svh w-72 max-w-[calc(100%-3rem)] translate-x-0 translate-y-0 flex-col gap-5 rounded-none bg-[var(--shell)] p-4 text-foreground sm:max-w-72">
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
              className="mx-auto max-w-[1440px] space-y-4 px-4 py-5 outline-none sm:px-6 sm:py-6"
            >
              {fixture.requested && (
                <div
                  role="status"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-50 px-3 py-2 text-xs text-amber-950"
                >
                  <span className="font-medium">
                    Fixture workspace — synthetic data · no provider calls
                  </span>
                  <Button variant="outline" size="sm" onClick={leaveFixture}>
                    Exit fixture
                  </Button>
                  {!fixture.enabled && (
                    <span className="w-full text-xs">
                      This local fixture is unavailable in this environment. Live requests remain
                      blocked.
                    </span>
                  )}
                </div>
              )}
              {resource.error && (
                <div className="flex items-center gap-3 text-sm" role="status">
                  Showing the last loaded workspace.
                  <Button size="sm" variant="outline" onClick={() => void resource.reload()}>
                    Retry
                  </Button>
                </div>
              )}
              <div>
                {/^\/app\/(?:questions|observations)\/[^/]+\/?$/u.test(pathname) && (
                  <div className="mb-4">
                    <MonitoringNavigation />
                  </div>
                )}
                <Outlet context={context} />
              </div>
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
const emptyIdentity = (domain = ''): IdentityDraft => ({
  brandName: '',
  canonicalDomain: domain,
  competitors: [{ name: '', canonicalDomain: null }],
});
const emptyQuestions = () => ['', '', ''];
const setupSteps = ['Website', 'Brand', 'Prompts', 'Review'] as const;
const setupDraftSchema = z.object({
  step: z
    .number()
    .int()
    .min(0)
    .max(setupSteps.length - 1),
  website: z.string().max(253),
  identity: z.object({
    brandName: z.string().max(80),
    canonicalDomain: z.string(),
    competitors: z
      .array(
        z.object({
          id: z.string().optional(),
          name: z.string().max(80),
          canonicalDomain: z.string().nullable(),
        }),
      )
      .min(1)
      .max(3),
  }),
  questions: z.array(z.string().max(500)).length(3),
  creationRequest: z.object({ payload: z.string(), id: z.uuid() }).nullable(),
});
type SetupDraft = z.infer<typeof setupDraftSchema>;

function readSetupDraft(key: string | null): SetupDraft | null {
  if (!key) return null;
  try {
    const value = sessionStorage.getItem(key);
    if (!value) return null;
    const parsed = setupDraftSchema.safeParse(JSON.parse(value) as unknown);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function writeSetupDraft(key: string | null, draft?: SetupDraft) {
  if (!key) return;
  try {
    if (draft) sessionStorage.setItem(key, JSON.stringify(draft));
    else sessionStorage.removeItem(key);
  } catch {
    // Setup remains available in memory when the browser blocks storage.
  }
}

function setupDomain(input: string) {
  const domain = normalizeDomain(input);
  const value = input.trim();
  const url = new URL(value.includes('://') ? value : `https://${value}`);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port ||
    !domain.split('.').every((label) => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(label)) ||
    /^\d+$/u.test(domain.split('.').at(-1) ?? '')
  ) {
    throw new Error('Enter a valid domain.');
  }
  return domain;
}

export function V2Onboarding() {
  const { data, refreshProject, draftOwner, signOut, signingOut, signOutError } = useOutletContext<
    WorkspaceContext & {
      refreshProject: () => Promise<V2ProjectPayload | null>;
      draftOwner?: string;
      signOut: () => Promise<void>;
      signingOut: boolean;
      signOutError: Error | null;
    }
  >();
  const [params] = useSearchParams();
  const reviewRequested = params.get('review') === '1';
  const reviewMode = reviewRequested && data.internalTestAccess;
  const selectedPlan = billingSelection(params);
  const baseline =
    !selectedPlan &&
    !reviewMode &&
    !data.internalTestAccess &&
    (data.canScan ? data.plan?.id === 'legacy_perplexity' : data.trial?.state === 'eligible');
  const navigate = useNavigate();
  const suggestionsAvailable =
    usePublicConfig()?.onboardingSuggestionsAvailable !== false || reviewMode;
  const trial = useTrialStatus(
    !selectedPlan &&
      !reviewMode &&
      !baseline &&
      !data.internalTestAccess &&
      !data.canScan &&
      !data.project &&
      !fixtureMode().requested,
  );
  const canStartTrial = trial.data?.state === 'eligible';
  const draftKey = draftOwner && !reviewMode ? `citescout:setup-draft:v1:${draftOwner}` : null;
  const [draft] = useState(() => readSetupDraft(draftKey));
  const [step, setStep] = useState(draft?.step ?? 0);
  const [website, setWebsite] = useState(draft?.website ?? '');
  const [identity, setIdentity] = useState<IdentityDraft>(() => draft?.identity ?? emptyIdentity());
  const [questions, setQuestions] = useState(() => draft?.questions ?? emptyQuestions());
  const [suggestion, setSuggestion] = useState<OnboardingSuggestion | null>(null);
  const [reviewFinished, setReviewFinished] = useState(false);
  const [projectDestination, setProjectDestination] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [websiteInvalid, setWebsiteInvalid] = useState(false);
  const [domainChange, setDomainChange] = useState<{ domain: string; automatic: boolean } | null>(
    null,
  );
  const inFlight = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const scrollArea = useRef<HTMLDivElement>(null);
  const websiteInput = useRef<HTMLInputElement>(null);
  const suggestionRequest = useRef<{ domain: string; id: string } | null>(null);
  const creationRequest = useRef(draft?.creationRequest ?? null);

  useEffect(() => {
    if (data.project) writeSetupDraft(draftKey);
    else
      writeSetupDraft(draftKey, {
        step,
        website,
        identity,
        questions,
        creationRequest: creationRequest.current,
      });
  }, [data.project, draftKey, step, website, identity, questions]);

  useEffect(() => {
    scrollArea.current?.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  }, [step, reviewFinished]);

  function goTo(next: number) {
    setError(null);
    setStep(next);
  }

  async function run(task: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Something went wrong. Please try again.',
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function openBrand(domain: string, automatic: boolean) {
    setDomainChange(null);
    await run(async () => {
      if (domain !== identity.canonicalDomain) {
        if (automatic) {
          if (suggestionRequest.current?.domain !== domain)
            suggestionRequest.current = { domain, id: crypto.randomUUID() };
          const result = await api<OnboardingSuggestion>('/onboarding/suggestions', {
            website,
            requestId: suggestionRequest.current.id,
            ...(reviewMode ? { review: true } : {}),
          });
          setSuggestion(result);
          setIdentity({
            brandName: result.draft.brandName,
            canonicalDomain: result.source.domain,
            competitors: result.draft.competitors.map(({ name }) => ({
              name,
              canonicalDomain: null,
            })),
          });
          setQuestions(result.draft.questions.map(({ text }) => text));
        } else {
          setSuggestion(null);
          suggestionRequest.current = null;
          setIdentity(emptyIdentity(domain));
          setQuestions(emptyQuestions());
        }
      }
      goTo(1);
    });
  }

  function prepare(automatic: boolean) {
    if (inFlight.current) return;
    try {
      const domain = setupDomain(website);
      setWebsiteInvalid(false);
      const hasDraft =
        identity.brandName.trim() ||
        identity.competitors.some((c) => c.name.trim() || c.canonicalDomain?.trim()) ||
        questions.some((q) => q.trim());
      if (identity.canonicalDomain && domain !== identity.canonicalDomain && hasDraft) {
        setError(null);
        setDomainChange({ domain, automatic });
        return;
      }
      void openBrand(domain, automatic);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Enter a valid domain.');
      setWebsiteInvalid(true);
      websiteInput.current?.focus();
    }
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (inFlight.current || domainChange) return;
    if (step === 0) {
      prepare(suggestionsAvailable);
      return;
    }
    if (step === 1) {
      const names = [identity.brandName, ...identity.competitors.map((c) => c.name)].map(
        normalizeText,
      );
      if (names.some((name) => !name) || new Set(names).size !== names.length) {
        setError('Enter distinct names for your company and competitors.');
        return;
      }
      try {
        identity.competitors.forEach((c) => {
          if (c.canonicalDomain?.trim()) setupDomain(c.canonicalDomain);
        });
      } catch {
        setError('Enter a valid competitor domain or leave it blank.');
        return;
      }
      goTo(2);
      return;
    }
    if (step === 2) {
      const prompts = questions.map(normalizeText);
      if (
        questions.some((q) => q.trim().length < 10) ||
        prompts.some((q) => !q) ||
        new Set(prompts).size !== 3
      ) {
        setError('Enter three different questions of at least 10 characters.');
        return;
      }
      goTo(3);
      return;
    }
    if (reviewMode) {
      setReviewFinished(true);
      return;
    }
    await finishSetup(canStartTrial);
  }

  async function finishSetup(startTrial: boolean) {
    await run(async () => {
      if (projectDestination) {
        if (!(await refreshProject())?.project)
          throw new Error('Your project was saved. Try opening the workspace again.');
        await navigate(projectDestination, { replace: true });
        return;
      }
      const fields = { ...identity, questions };
      const payload = JSON.stringify(fields);
      if (creationRequest.current?.payload !== payload)
        creationRequest.current = { payload, id: crypto.randomUUID() };
      writeSetupDraft(draftKey, {
        step,
        website,
        identity,
        questions,
        creationRequest: creationRequest.current,
      });
      const created = await api<{ projectId: string }>('/project', {
        ...fields,
        idempotencyKey: creationRequest.current.id,
      });
      writeSetupDraft(draftKey);
      if (!baseline && created.projectId)
        saveGuide(created.projectId, { completed: 1, display: 'minimized' });
      let next = selectedPlan ? `/app/billing${billingSelectionQuery(params)}` : '/app/overview';
      if (baseline) {
        next = '/app/questions';
        try {
          const result = await api<{ runId: string }>('/scans', {
            mode: data.canScan ? 'today' : 'baseline',
          });
          sessionStorage.setItem('citescout-run', result.runId);
          next = `/app/questions?run=${result.runId}`;
        } catch (reason) {
          notify(
            'error',
            'Project saved, but the check could not start',
            reason instanceof Error ? reason.message : 'Try again from Prompts.',
          );
        }
      } else if (startTrial) {
        try {
          const started = await api<GeoTrial>('/geo/trial/start', {});
          next = trialRunPath(started.baselineRunId);
        } catch (reason) {
          notify(
            'error',
            'Workspace saved. Trial did not start.',
            reason instanceof Error ? reason.message : 'You can try again from Overview.',
          );
        }
      } else if (!selectedPlan && data.canScan && data.plan?.id !== 'legacy_perplexity') {
        next = '/app/settings#monitoring';
      }
      setProjectDestination(next);
      if (!(await refreshProject())?.project)
        throw new Error('Your project was saved. Try opening the workspace again.');
      await navigate(next, { replace: true });
    });
  }

  if (reviewRequested && !reviewMode)
    return data.project ? (
      <main id="main" className="workspace-theme mx-auto my-12 max-w-lg p-4">
        <Notice>
          Onboarding review is available only to the staging owner.{' '}
          <Link className="underline" to="/app/overview">
            Return to dashboard
          </Link>
        </Notice>
      </main>
    ) : (
      <Navigate to={`/app/onboarding${billingSelectionQuery(params)}`} replace />
    );
  if (data.project && !reviewMode && !busy && !projectDestination)
    return (
      <Navigate
        to={selectedPlan ? `/app/billing${billingSelectionQuery(params)}` : '/app/overview'}
        replace
      />
    );

  const title = reviewFinished
    ? 'Onboarding review complete'
    : [
        'Which website do you want to check?',
        'Set up your brand',
        'Add your buyer questions',
        baseline
          ? 'Review your first check'
          : canStartTrial
            ? 'Review your trial setup'
            : 'Review your project',
      ][step];
  const actionLabel = [
    suggestionsAvailable ? 'Suggest setup' : 'Continue to brand',
    'Continue to prompts',
    baseline ? 'Review baseline' : 'Review project',
    reviewMode
      ? 'Finish review'
      : baseline
        ? 'Run my baseline'
        : canStartTrial
          ? 'Create workspace & start trial'
          : 'Create project',
  ][step];

  return (
    <>
      <div className="setup-backdrop workspace-theme" inert aria-hidden="true">
        <div className="setup-backdrop-sidebar">
          <BrandLogo />
          <i />
          <i />
          <i />
          <i />
        </div>
        <div className="setup-backdrop-canvas">
          <i />
          <div>
            <i />
            <i />
            <i />
          </div>
          <i />
        </div>
      </div>
      <Dialog open>
        <DialogContent
          id="main"
          overlayClassName="setup-overlay"
          className="setup-dialog workspace-theme"
          showCloseButton={false}
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            heading.current?.focus({ preventScroll: true });
          }}
          onEscapeKeyDown={(event) => {
            event.preventDefault();
          }}
          onInteractOutside={(event) => {
            event.preventDefault();
          }}
        >
          <header className="setup-dialog-header">
            <BrandLogo />
            {!reviewFinished && (
              <div className="min-w-0 text-right">
                <p className="text-right text-xs font-medium text-muted-foreground">
                  Step {step + 1} of 4 · {setupSteps[step]}
                </p>
              </div>
            )}
          </header>
          {!reviewFinished && (
            <ol className="setup-progress" aria-label="Project setup steps">
              {setupSteps.map((label, index) => (
                <li
                  key={label}
                  aria-current={index === step ? 'step' : undefined}
                  data-complete={index < step}
                >
                  <span>
                    {index < step ? (
                      <Check className="size-3.5" aria-label="Completed" />
                    ) : (
                      index + 1
                    )}
                  </span>
                  {label}
                </li>
              ))}
            </ol>
          )}
          <form className="setup-form" onSubmit={(event) => void submit(event)}>
            <div ref={scrollArea} className="setup-dialog-body">
              <DialogTitle
                ref={heading}
                tabIndex={-1}
                className="text-2xl font-semibold tracking-tight outline-none"
              >
                {title}
              </DialogTitle>
              {reviewMode && !reviewFinished && (
                <p className="text-sm text-muted-foreground">
                  <strong className="text-foreground">Staging onboarding review.</strong> The
                  existing project stays unchanged.
                </p>
              )}
              {reviewFinished ? (
                <p className="text-sm text-muted-foreground">
                  No project changes were saved and no monitoring check was started.
                </p>
              ) : step === 0 ? (
                <>
                  <div className="space-y-2">
                    <label className="block text-sm font-medium" htmlFor="onboarding-website">
                      Website to monitor
                    </label>
                    <Input
                      id="onboarding-website"
                      ref={websiteInput}
                      required
                      maxLength={253}
                      disabled={busy}
                      inputMode="url"
                      autoComplete="url"
                      placeholder="yourwebsite.com"
                      aria-invalid={websiteInvalid || undefined}
                      aria-describedby={
                        websiteInvalid
                          ? 'setup-error onboarding-website-help'
                          : 'onboarding-website-help'
                      }
                      value={website}
                      onChange={(event) => {
                        setWebsite(event.target.value);
                        setDomainChange(null);
                        setError(null);
                        setWebsiteInvalid(false);
                      }}
                    />
                    {websiteInvalid && (
                      <p id="setup-error" role="alert" className="text-sm text-destructive">
                        {error}
                      </p>
                    )}
                    <p id="onboarding-website-help" className="text-sm text-muted-foreground">
                      {suggestionsAvailable
                        ? 'Suggest setup uses a short excerpt from your public homepage to draft editable suggestions with OpenAI.'
                        : 'Enter your company’s website. You’ll add your brand and buyer questions next.'}
                    </p>
                  </div>
                  {selectedPlan && !reviewMode && (
                    <p className="text-sm text-muted-foreground">
                      You can review your selected plan in Billing after setup.
                    </p>
                  )}
                  {domainChange && (
                    <div className="space-y-3 rounded-lg border bg-muted/40 p-3 text-sm">
                      <p>Changing websites will start a new draft for {domainChange.domain}.</p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() =>
                            void openBrand(domainChange.domain, domainChange.automatic)
                          }
                        >
                          Start new draft
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setWebsite(identity.canonicalDomain);
                            setDomainChange(null);
                            goTo(1);
                          }}
                        >
                          Keep current draft
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              ) : step === 1 ? (
                <>
                  {suggestion && (
                    <section
                      className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm"
                      aria-label="Suggested setup"
                    >
                      <p className="font-medium">
                        {suggestion.synthetic
                          ? 'Synthetic example — no website or AI request was made'
                          : 'Draft suggestions — review before saving'}
                      </p>
                      <p className="text-muted-foreground">
                        {suggestion.draft.category} · {suggestion.source.domain}
                      </p>
                      <details>
                        <summary className="cursor-pointer font-medium">
                          Why these suggestions?
                        </summary>
                        <p className="mt-2">
                          Homepage excerpt from{' '}
                          <a
                            className="text-primary underline"
                            href={suggestion.source.url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {suggestion.source.domain}
                          </a>{' '}
                          ·{' '}
                          <time dateTime={suggestion.generatedAt}>
                            {time(suggestion.generatedAt)}
                          </time>
                        </p>
                        <p className="mt-2">“{suggestion.draft.brandEvidence}”</p>
                        <ul className="mt-2 list-disc space-y-1 pl-5">
                          {suggestion.draft.competitors.map((item) => (
                            <li key={item.name}>
                              {item.name} — {item.reason}
                            </li>
                          ))}
                          {suggestion.draft.questions.map((item) => (
                            <li key={item.text}>
                              {item.text} — {item.reason}
                            </li>
                          ))}
                        </ul>
                        <p className="mt-2 text-muted-foreground">
                          Competitors are inferred from homepage content and should be verified.
                        </p>
                      </details>
                    </section>
                  )}
                  <IdentityFields
                    value={identity}
                    set={setIdentity}
                    disabled={busy}
                    domainReadOnly
                  />
                </>
              ) : step === 2 ? (
                <>
                  <p className="text-sm text-muted-foreground">
                    Use questions a buyer would ask when comparing options.
                  </p>
                  {questions.map((question, index) => (
                    <label key={index} className="block space-y-2 text-sm font-medium">
                      Buyer question {index + 1}
                      <Textarea
                        required
                        minLength={10}
                        maxLength={500}
                        disabled={busy}
                        value={question}
                        placeholder="Which tools work well for a small marketing team?"
                        onChange={(event) => {
                          setQuestions(
                            questions.map((value, i) => (i === index ? event.target.value : value)),
                          );
                        }}
                      />
                      {identity.brandName.trim().length > 1 &&
                        question.toLowerCase().includes(identity.brandName.toLowerCase()) && (
                          <span className="block text-xs font-normal text-muted-foreground">
                            Mentioning your brand can influence the answer.
                          </span>
                        )}
                    </label>
                  ))}
                </>
              ) : (
                <>
                  <dl className="grid gap-3 rounded-lg border bg-muted/30 p-4 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-muted-foreground">Website</dt>
                      <dd className="break-words font-medium">{identity.canonicalDomain}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Brand</dt>
                      <dd className="mt-1 flex min-w-0 items-center gap-2 break-words font-medium">
                        <BrandAvatar name={identity.brandName} domain={identity.canonicalDomain} />
                        {identity.brandName}
                      </dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="text-muted-foreground">Competitors</dt>
                      <dd>
                        <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-2">
                          {identity.competitors.map((item, index) => (
                            <li key={item.id ?? index} className="flex min-w-0 items-center gap-2">
                              <BrandAvatar name={item.name} domain={item.canonicalDomain} />
                              <span className="min-w-0 break-words">{item.name}</span>
                            </li>
                          ))}
                        </ul>
                      </dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="text-muted-foreground">Buyer questions</dt>
                      <dd>
                        <ol className="mt-1 list-decimal space-y-1 break-words pl-5">
                          {questions.map((question, index) => (
                            <li key={index}>{question}</li>
                          ))}
                        </ol>
                      </dd>
                    </div>
                  </dl>
                  <p className="text-sm text-muted-foreground">
                    {reviewMode
                      ? 'Finish this review without saving a project or running checks.'
                      : baseline && !data.canScan
                        ? 'We will save a baseline and re-check successful questions 72 hours after the baseline finishes. Your trial ends after 14 days.'
                        : baseline
                          ? 'Create the project and run your first Perplexity check.'
                          : canStartTrial
                            ? trialSummary
                            : 'Save your project without starting a check. Daily monitoring stays off until you enable it.'}
                  </p>
                </>
              )}
            </div>
            <footer className="setup-dialog-footer">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <a className="underline underline-offset-4" href={`mailto:${data.supportEmail}`}>
                  Get help
                </a>
                {reviewMode ? (
                  <Link to="/app/overview" className="underline underline-offset-4">
                    Exit review
                  </Link>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void signOut()}
                    disabled={signingOut || busy}
                  >
                    Sign out
                  </Button>
                )}
              </div>
              {signOutError && (
                <p role="alert" className="basis-full text-sm text-destructive">
                  Could not sign out. {signOutError.message}
                </p>
              )}
              {error && !websiteInvalid && (
                <p role="alert" className="basis-full text-sm text-destructive">
                  {error}
                </p>
              )}
              <div className="setup-dialog-actions">
                {reviewFinished ? (
                  <>
                    <Button asChild variant="outline">
                      <Link reloadDocument to="/app/onboarding?review=1">
                        Start again
                      </Link>
                    </Button>
                    <Button asChild>
                      <Link to="/app/overview">Return to dashboard</Link>
                    </Button>
                  </>
                ) : (
                  <>
                    {(step > 0 || suggestionsAvailable) && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy || Boolean(domainChange) || Boolean(projectDestination)}
                        onClick={() => {
                          if (step === 0) prepare(false);
                          else goTo(step - 1);
                        }}
                      >
                        {['Set up manually', 'Back to website', 'Back to brand', 'Edit'][step]}
                      </Button>
                    )}
                    {step === 3 && canStartTrial && !projectDestination && (
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => void finishSetup(false)}
                        disabled={busy}
                      >
                        Save for later
                      </Button>
                    )}
                    <Button
                      type="submit"
                      disabled={busy || Boolean(domainChange)}
                      className={
                        step === 3 && canStartTrial
                          ? 'max-sm:col-span-2 max-sm:min-h-11'
                          : undefined
                      }
                    >
                      {busy
                        ? step === 0 && suggestionsAvailable
                          ? 'Reading website and drafting…'
                          : 'Saving…'
                        : projectDestination
                          ? 'Open workspace'
                          : actionLabel}
                    </Button>
                  </>
                )}
              </div>
            </footer>
          </form>
        </DialogContent>
      </Dialog>
    </>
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
      <h2 className="font-medium">
        {run.data.counts.successful} of {run.data.counts.selected} answers captured ·{' '}
        {run.data.status}
      </h2>
      <p className="text-sm text-muted-foreground">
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
          <p id="legacy-prompt-monitor-status" className="max-w-sm text-xs text-muted-foreground">
            {reason ?? 'Perplexity · daily checks within your allowance.'}
          </p>
          {reason && (
            <Link className="text-xs text-primary underline" to="/app/settings">
              Review monitoring settings
            </Link>
          )}
        </div>
      }
      legacy={
        <>
          <p className="text-sm text-muted-foreground">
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
            <div className="grid gap-3">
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
    <article className={`${box} space-y-3`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="max-w-3xl font-medium leading-relaxed">{q.text}</h2>
        <span className="text-xs text-muted-foreground">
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
      <p className="text-sm text-muted-foreground">
        {q.delta?.summary ?? 'Baseline investigation'}
        {q.stale ? ' · Last answer is stale' : ''}
      </p>
      <p className="text-xs text-muted-foreground">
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
      <Link to="/app/questions" className="text-sm underline">
        ← Back to Prompts
      </Link>
      <h1 className="text-2xl font-semibold leading-snug">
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
            className="ml-2 max-w-full rounded-md border bg-background p-2"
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
          <h2 className="text-lg font-medium">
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
            <p className="text-sm text-muted-foreground">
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
        <summary className="cursor-pointer font-medium">All check outcomes</summary>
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
          <summary className="cursor-pointer font-medium">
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
            <p className="text-sm text-muted-foreground">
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
            className="rounded bg-amber-100 text-inherit dark:bg-amber-900/40"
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
        <p className="text-xs font-medium text-muted-foreground">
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
              <li key={e.id} className="rounded-full border px-3 py-1">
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
            <p className="mt-1 text-xs text-muted-foreground">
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
              <p className="text-sm text-amber-700">Some source data could not be read.</p>
            )}
            {capture.sources.length === 0 && (
              <p className="mt-2 text-sm text-muted-foreground">
                {capture.sourceParseStatus === 'complete'
                  ? 'No source records returned.'
                  : 'Source records unavailable.'}
              </p>
            )}
            <ul className="mt-3 space-y-3">
              {capture.sources.map((source) => (
                <li
                  id={`source-${o.id}-${source.key.replace(':', '-')}`}
                  key={source.key}
                  className="min-w-0 rounded-lg border p-3 text-sm"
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
                  <p className="mt-1 break-all text-xs text-muted-foreground">{source.url}</p>
                  <p className="mt-1 text-xs">
                    {cited.has(source.key) ? 'Cited by matched marker' : 'Citation use unverified'}
                  </p>
                </li>
              ))}
            </ul>
          </section>
          <details className="border-t pt-3 text-xs text-muted-foreground">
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

export function V2Settings() {
  const fixture = fixtureMode();
  const { hash, pathname, search } = useLocation();
  const { data, reload } = useOutletContext<WorkspaceContext>();
  const activeTab =
    settingsTabs.find(([target]) => target === hash)?.[0] ??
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
      <nav aria-label="Settings sections" className="workspace-tabs">
        {settingsTabs.map(([target, label]) => (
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
                <h2 id="brand-settings-title" className="text-base font-semibold">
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
          <h2 className="text-base font-semibold">Monitoring and billing</h2>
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
            <p className="text-sm text-muted-foreground">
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
      {activeTab === '#account' && (
        <section id="account" className={`${box} max-w-3xl scroll-mt-20 space-y-4`}>
          <h2 className="text-base font-semibold">Delete account permanently</h2>
          <p className="text-sm text-muted-foreground">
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
            <p className="text-xs text-muted-foreground">
              Account deletion is unavailable in this fixture.
            </p>
          )}
        </section>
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

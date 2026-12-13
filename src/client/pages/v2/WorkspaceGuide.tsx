import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  CircleDot,
  Link2,
  ListChecks,
  Radar,
  X,
} from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { Button } from '../../components/ui/button';
import { GuideContext, readGuide, saveGuide, type Milestone } from './workspace-guide';

const steps = [
  { label: 'Create your project', to: '/app/settings' },
  { label: 'Choose AI engines', to: '/app/settings#monitoring' },
  { label: 'Get your first result', to: '/app/overview' },
  { label: 'Inspect a saved answer', to: '/app/observations' },
];
const tips = [
  {
    title: 'Monitoring',
    to: '/app/questions',
    Icon: Radar,
    body: 'Prompts are questions your buyers might ask. Open Answers to read what each AI engine actually returned.',
  },
  {
    title: 'Sources',
    to: '/app/sources',
    Icon: Link2,
    body: 'See which pages appear in AI answers. Check the original answer to distinguish a citation from a page returned in search.',
  },
  {
    title: 'Action Playbook',
    to: '/app/playbook',
    Icon: ListChecks,
    body: 'Open a task to see the evidence behind it. After a change, compare a follow-up check with the original answer.',
  },
];

export function WorkspaceGuide({
  projectId,
  children,
}: {
  projectId: string;
  children: ReactNode;
}) {
  const { pathname } = useLocation();
  const [guide, setGuide] = useState(() => readGuide(projectId));
  const [openedOn, setOpenedOn] = useState(() =>
    pathname === '/app/overview' && window.matchMedia('(min-width: 768px)').matches ? pathname : '',
  );
  const [tipIndex, setTipIndex] = useState<number | null>(null);
  const tip = tipIndex === null ? undefined : tips[tipIndex];
  const panel = useRef<HTMLElement>(null);
  const tourButton = useRef<HTMLButtonElement>(null);
  const tipLink = useRef<HTMLAnchorElement>(null);
  const latest = useRef<Milestone>(guide?.completed ?? 1);
  const advance = useCallback((completed: Milestone, offer: boolean) => {
    if (completed > latest.current) latest.current = completed;
    setGuide((previous) => {
      if (!previous && !offer) return null;
      if (previous && previous.completed >= completed) return previous;
      const display =
        completed === 4
          ? 'dismissed'
          : completed === 3 && previous?.display !== 'dismissed'
            ? 'minimized'
            : (previous?.display ?? 'open');
      return { completed, display };
    });
  }, []);
  useEffect(() => {
    if (guide) saveGuide(projectId, guide);
  }, [guide, projectId]);

  function open() {
    setGuide({ completed: latest.current, display: 'open' });
    setOpenedOn(pathname);
    setTipIndex(null);
    requestAnimationFrame(() => panel.current?.focus({ preventScroll: true }));
  }
  function close(display: 'dismissed' | 'minimized', destination?: string) {
    setTipIndex(null);
    setGuide((state) => state && { ...state, display });
    requestAnimationFrame(() => {
      if (destination) {
        if (destination === pathname) {
          const target =
            document.querySelector<HTMLElement>('.workspace-start') ??
            document.getElementById('main');
          target?.scrollIntoView({ block: 'start' });
          target?.focus({ preventScroll: true });
        }
      } else if (display === 'minimized') panel.current?.querySelector('button')?.focus();
      else document.getElementById('main')?.focus({ preventScroll: true });
    });
  }
  function showTip(index: number | null) {
    setTipIndex(index);
    requestAnimationFrame(() => {
      if (index === null) tourButton.current?.focus();
      else tipLink.current?.focus();
    });
  }
  const expanded = guide?.display === 'open' && openedOn === pathname;
  const completed = guide?.completed ?? 1;
  return (
    <GuideContext.Provider value={{ advance, open }}>
      {children}
      {guide && guide.display !== 'dismissed' && (
        <aside
          ref={panel}
          aria-label="Getting started"
          tabIndex={-1}
          data-expanded={expanded}
          data-guide-target={expanded ? tip?.to : undefined}
          className="workspace-guide workspace-theme outline-none"
          onKeyDown={(event) => {
            if (event.key === 'Escape' && expanded) {
              event.preventDefault();
              close('minimized');
            }
          }}
        >
          {!expanded ? (
            <Button
              variant="outline"
              className="rounded-full px-4"
              onClick={open}
              aria-expanded="false"
            >
              <ListChecks className="size-4 text-primary" aria-hidden />
              Getting started <span className="text-muted-foreground">{completed}/4</span>
              <ChevronUp className="size-4" aria-hidden />
            </Button>
          ) : (
            <>
              <header className="flex items-center gap-1 pl-4 pr-2 py-2">
                <h2 className="mr-auto text-sm">Getting started</h2>
                <span className="text-xs text-muted-foreground" aria-live="polite">
                  {completed} of 4
                </span>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Minimize guide"
                  onClick={() => {
                    close('minimized');
                  }}
                >
                  <ChevronDown className="size-4" aria-hidden />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Dismiss guide"
                  onClick={() => {
                    close('dismissed');
                  }}
                >
                  <X className="size-4" aria-hidden />
                </Button>
              </header>
              {tip && tipIndex !== null ? (
                <div className="space-y-3 border-t p-4">
                  <div aria-live="polite" className="space-y-2">
                    <p className="text-xs text-muted-foreground">
                      Tip {tipIndex + 1} of {tips.length}
                    </p>
                    <Link
                      ref={tipLink}
                      className="flex items-center gap-2 font-medium text-primary hover:underline"
                      to={tip.to}
                    >
                      <tip.Icon className="size-4" aria-hidden /> {tip.title}{' '}
                      <ArrowRight className="size-4" aria-hidden />
                    </Link>
                    <p className="text-sm leading-relaxed">{tip.body}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="mr-auto"
                      onClick={() => {
                        showTip(null);
                      }}
                    >
                      Skip tips
                    </Button>
                    {tipIndex > 0 && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          showTip(tipIndex - 1);
                        }}
                      >
                        Back
                      </Button>
                    )}
                    <Button
                      size="sm"
                      onClick={() => {
                        showTip(tipIndex === tips.length - 1 ? null : tipIndex + 1);
                      }}
                    >
                      {tipIndex === tips.length - 1 ? 'Done' : 'Next'}
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="mx-4 grid grid-cols-4 gap-1" aria-hidden>
                    {steps.map(({ label }, index) => (
                      <span
                        key={label}
                        className={`h-1 rounded-full ${index < completed ? 'bg-primary' : 'bg-muted'}`}
                      />
                    ))}
                  </div>
                  <ol className="space-y-0.5 p-2.5 text-sm">
                    {steps.map(({ label, to }, index) => (
                      <li key={label}>
                        {index === completed ? (
                          <Link
                            to={to}
                            className="flex min-h-10 items-center gap-2 rounded-lg bg-accent px-2 font-medium text-primary"
                            aria-current="step"
                            onClick={() => {
                              close('minimized', to);
                            }}
                          >
                            <CircleDot className="size-4" aria-hidden />
                            {label}
                            <ArrowRight className="ml-auto size-4" aria-hidden />
                          </Link>
                        ) : (
                          <span className="flex min-h-8 items-center gap-2 px-2 text-muted-foreground">
                            {index < completed ? (
                              <Check aria-label="Completed" className="size-4 text-primary" />
                            ) : (
                              <Circle className="size-4" aria-hidden />
                            )}
                            {label}
                          </span>
                        )}
                      </li>
                    ))}
                  </ol>
                  <div className="border-t px-3 py-1.5">
                    <Button
                      ref={tourButton}
                      size="sm"
                      variant="ghost"
                      className="w-full"
                      onClick={() => {
                        showTip(0);
                      }}
                    >
                      Show me around · 3 tips
                    </Button>
                  </div>
                </>
              )}
            </>
          )}
        </aside>
      )}
    </GuideContext.Provider>
  );
}

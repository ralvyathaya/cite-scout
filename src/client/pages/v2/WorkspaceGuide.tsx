import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  ListChecks,
  Maximize2,
  X,
} from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '../../components/ui/dialog';
import { GuideContext, readGuide, saveGuide, type Milestone } from './workspace-guide';

const GuideLayout = createContext<{ launcher: ReactNode; panel: ReactNode }>({
  launcher: null,
  panel: null,
});

const steps = [
  'Create your workspace',
  'Set up monitoring',
  'Get your first result',
  'Inspect a saved answer',
];
const tips = [
  {
    title: 'Monitoring',
    to: '/app/questions',
    body: 'Prompts are questions your buyers might ask. Open Answers to read what each AI engine returned.',
  },
  {
    title: 'Sources',
    to: '/app/sources',
    body: 'Open an original answer to check whether a page was cited or only returned in search.',
  },
  {
    title: 'Action Playbook',
    to: '/app/playbook',
    body: 'Review the evidence behind a task. Record the URL of your change to compare follow-up answers.',
  },
];

export function WorkspaceGuideSlot({ slot }: { slot: 'launcher' | 'panel' }) {
  return useContext(GuideLayout)[slot];
}

export function WorkspaceGuide({
  projectId,
  children,
}: {
  projectId: string;
  children: ReactNode;
}) {
  const [guide, setGuide] = useState(() => readGuide(projectId));
  const [mode, setMode] = useState<'closed' | 'panel' | 'full'>('closed');
  const [wide, setWide] = useState(() => matchMedia('(min-width: 1120px)').matches);
  const [tipIndex, setTipIndex] = useState<number | null>(null);
  const [activeOn, setActiveOn] = useState('');
  const latest = useRef<Milestone>(guide?.completed ?? 1);
  const { pathname, key } = useLocation();
  const [lastLocation, setLastLocation] = useState(key);
  if (lastLocation !== key) {
    setLastLocation(key);
    setMode('closed');
    setTipIndex(null);
  }
  const launcher = useRef<HTMLButtonElement>(null);
  const minimize = useRef<HTMLButtonElement>(null);
  const tour = useRef<HTMLButtonElement>(null);
  const tipLink = useRef<HTMLAnchorElement>(null);
  const panelId = useId();
  const activeMode = activeOn === pathname && guide?.display !== 'dismissed' ? mode : 'closed';
  const pinned = activeMode === 'panel' && wide;
  const modal = activeMode === 'full' || (activeMode === 'panel' && !wide);
  const completed = guide?.completed ?? 1;
  const tip = tipIndex === null ? undefined : tips[tipIndex];
  const next =
    completed === 1
      ? 'Review your monitoring options'
      : completed === 2
        ? 'See first check status'
        : 'Inspect a saved answer';
  const nextPath = completed === 3 ? '/app/observations' : '/app/overview';

  const advance = useCallback((step: Milestone, offer: boolean) => {
    latest.current = Math.max(step, latest.current) as Milestone;
    setGuide((previous) => {
      if ((!previous && !offer) || (previous && previous.completed >= step)) return previous;
      return {
        completed: step,
        display: step === 4 || previous?.display === 'dismissed' ? 'dismissed' : 'minimized',
      };
    });
  }, []);
  useEffect(() => {
    const breakpoint = matchMedia('(min-width: 1120px)');
    const update = () => {
      setWide(breakpoint.matches);
    };
    breakpoint.addEventListener('change', update);
    return () => {
      breakpoint.removeEventListener('change', update);
    };
  }, []);
  useEffect(() => {
    if (guide) saveGuide(projectId, guide);
  }, [guide, projectId]);

  function open() {
    setGuide({ completed: latest.current, display: 'minimized' });
    setActiveOn(pathname);
    setMode('panel');
    setTipIndex(null);
    if (wide) requestAnimationFrame(() => minimize.current?.focus());
  }
  function close(dismiss = false, destination?: string) {
    setMode('closed');
    setTipIndex(null);
    if (dismiss) setGuide((state) => state && { ...state, display: 'dismissed' });
    requestAnimationFrame(() => {
      if (destination && destination !== pathname) return;
      const main = document.getElementById('main');
      const target = destination
        ? (main?.querySelector<HTMLElement>('.workspace-start, [data-trial-status]') ?? main)
        : dismiss
          ? main
          : launcher.current;
      if (destination) target?.scrollIntoView({ block: 'start' });
      target?.focus({ preventScroll: true });
    });
  }
  function showTip(index: number) {
    setTipIndex(index);
    requestAnimationFrame(() => tipLink.current?.focus({ preventScroll: true }));
  }

  function closeTips() {
    setTipIndex(null);
    requestAnimationFrame(() => tour.current?.focus());
  }

  const content = (
    <>
      <div className="workspace-guide-header">
        {modal ? (
          <DialogTitle>Getting started</DialogTitle>
        ) : (
          <h2 className="text-body font-semibold text-foreground">Getting started</h2>
        )}
        <div className="ml-auto flex items-center gap-1">
          <Button
            ref={minimize}
            size="icon"
            variant="ghost"
            aria-label="Minimize guide"
            title="Minimize"
            onClick={() => {
              close();
            }}
          >
            <ChevronDown aria-hidden />
          </Button>
          {pinned && (
            <Button
              size="icon"
              variant="ghost"
              aria-label="Maximize guide"
              title="Maximize"
              onClick={() => {
                setMode('full');
              }}
            >
              <Maximize2 aria-hidden />
            </Button>
          )}
          <Button
            size="icon"
            variant="ghost"
            aria-label="Dismiss guide"
            title="Hide guide"
            onClick={() => {
              close(true);
            }}
          >
            <X aria-hidden />
          </Button>
        </div>
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain p-4">
        {tip && tipIndex !== null ? (
          <div className="space-y-3">
            <p className="text-meta text-muted-foreground" role="status">
              Tip {tipIndex + 1} of {tips.length}
            </p>
            <Link
              ref={tipLink}
              to={tip.to}
              onClick={() => {
                close(false, tip.to);
              }}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              {tip.title}
            </Link>
            <p className="text-body text-text-secondary">{tip.body}</p>
            <div className="flex flex-wrap items-center justify-end gap-1">
              <Button variant="ghost" className="mr-auto" onClick={closeTips}>
                Skip tips
              </Button>
              {tipIndex > 0 && (
                <Button
                  variant="outline"
                  onClick={() => {
                    showTip(tipIndex - 1);
                  }}
                >
                  Back
                </Button>
              )}
              <Button
                onClick={() => {
                  if (tipIndex < tips.length - 1) showTip(tipIndex + 1);
                  else closeTips();
                }}
              >
                {tipIndex === tips.length - 1 ? 'Done' : 'Next'}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <p className="text-meta text-muted-foreground">{completed} of 4 complete</p>
            <progress
              className="workspace-guide-progress my-3 h-1.5 w-full"
              max={4}
              value={completed}
              aria-label="Setup progress"
            />
            <ol className="divide-y text-sm">
              {steps.map((label, index) => {
                const Icon = index < completed ? Check : Circle;
                return (
                  <li
                    key={label}
                    className="flex min-h-10 items-center gap-2.5"
                    aria-current={index === completed ? 'step' : undefined}
                  >
                    <Icon
                      className={
                        index < completed ? 'size-4 text-primary' : 'size-4 text-muted-foreground'
                      }
                      aria-hidden
                    />
                    <span>
                      {label}
                      {index < completed && <span className="sr-only"> (completed)</span>}
                    </span>
                  </li>
                );
              })}
            </ol>
            <div className="mt-4 flex flex-col items-stretch gap-2">
              {completed < 4 && (
                <Button asChild>
                  <Link
                    to={nextPath}
                    onClick={() => {
                      close(false, nextPath);
                    }}
                  >
                    {next}
                    <ArrowRight aria-hidden />
                  </Link>
                </Button>
              )}
              <Button
                ref={tour}
                variant="outline"
                onClick={() => {
                  showTip(0);
                }}
              >
                Show me around
              </Button>
            </div>
          </>
        )}
      </div>
    </>
  );
  return (
    <GuideContext.Provider value={{ advance, open }}>
      <GuideLayout.Provider
        value={{
          launcher:
            guide && guide.display !== 'dismissed' && !pinned ? (
              <div className="workspace-guide-dock">
                <Button
                  ref={launcher}
                  variant="outline"
                  aria-expanded={modal}
                  aria-controls={modal ? panelId : undefined}
                  onClick={open}
                >
                  <ListChecks className="text-primary" aria-hidden /> Getting started
                  <span className="text-muted-foreground tabular-nums">{completed}/4</span>
                  <ChevronUp aria-hidden />
                </Button>
              </div>
            ) : null,
          panel: pinned ? (
            <aside
              id={panelId}
              aria-label="Getting started"
              className="workspace-guide-panel"
              data-guide-target={tip?.to}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  close();
                }
              }}
            >
              {content}
            </aside>
          ) : null,
        }}
      >
        {children}
      </GuideLayout.Provider>
      <Dialog
        open={modal}
        onOpenChange={(value) => {
          if (!value) close();
        }}
      >
        <DialogContent
          id={panelId}
          aria-describedby={undefined}
          showCloseButton={false}
          className="workspace-theme workspace-guide-dialog"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
          }}
        >
          {content}
        </DialogContent>
      </Dialog>
    </GuideContext.Provider>
  );
}

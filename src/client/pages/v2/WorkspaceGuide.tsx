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
import { ArrowRight, Check, ChevronDown, ListChecks, Maximize2, X } from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '../../components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import {
  advanceGuide,
  describeGuide,
  GuideContext,
  readGuide,
  saveGuide,
  type GuideState,
  type Milestone,
} from './workspace-guide';
import './setup-checklist.css';

const GuideTrigger = createContext<ReactNode>(null);
const desktopQuery = '(min-width: 768px)';

/** Progress ring for the checklist header; the arc eases to each new count. */
function ProgressRing({ completed, total }: { completed: number; total: number }) {
  return (
    <svg viewBox="0 0 24 24" className="setup-checklist-ring" aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" pathLength={1} className="setup-checklist-ring-track" />
      <m.circle
        cx="12"
        cy="12"
        r="9.5"
        className="setup-checklist-ring-value"
        initial={false}
        animate={{ pathLength: completed / total }}
        transition={{ type: 'spring', visualDuration: 0.5, bounce: 0 }}
      />
    </svg>
  );
}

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

export function WorkspaceGuideTrigger() {
  return useContext(GuideTrigger);
}

export function WorkspaceGuide({
  projectId,
  children,
}: {
  projectId: string;
  children: ReactNode;
}) {
  const [guide, setGuide] = useState(() => readGuide(projectId));
  const [view, setView] = useState<'closed' | 'checklist' | 'full'>('closed');
  const [desktop, setDesktop] = useState(() => matchMedia(desktopQuery).matches);
  const [tipIndex, setTipIndex] = useState<number | null>(null);
  const { pathname, key } = useLocation();
  const [lastLocation, setLastLocation] = useState(key);
  const latest = useRef<GuideState>(guide ?? { completed: 1, display: 'minimized' });
  const launcher = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const tour = useRef<HTMLButtonElement>(null);
  const tipLink = useRef<HTMLAnchorElement>(null);
  const id = useId();
  const tip = tipIndex === null ? undefined : tips[tipIndex];

  if (lastLocation !== key) {
    setLastLocation(key);
    setView('closed');
    setTipIndex(null);
  }

  const showLauncher = guide && guide.display !== 'dismissed';
  const popoverOpen = Boolean(showLauncher && view === 'checklist' && desktop);
  const modalOpen = Boolean(
    showLauncher && (view === 'full' || (view === 'checklist' && !desktop)),
  );
  const { steps, completed, total, next } = describeGuide(guide);

  const advance = useCallback((step: Milestone, offer: boolean) => {
    latest.current = advanceGuide(latest.current, step);
    setGuide((previous) => {
      if (previous) return advanceGuide(previous, step);
      return offer ? { ...latest.current, display: 'minimized' } : null;
    });
  }, []);
  useEffect(() => {
    const breakpoint = matchMedia(desktopQuery);
    const update = () => {
      setDesktop(breakpoint.matches);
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
    setGuide({ ...latest.current, display: 'minimized' });
    setView('checklist');
    setTipIndex(null);
  }
  function close() {
    setView('closed');
    setTipIndex(null);
  }
  function returnFocus() {
    requestAnimationFrame(() => launcher.current?.focus({ preventScroll: true }));
  }
  function minimizeGuide() {
    close();
    returnFocus();
  }
  function dismissGuide() {
    close();
    setGuide((previous) => previous && { ...previous, display: 'dismissed' });
    requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>('.workspace-topbar [aria-label="Help & feedback"]')
        ?.focus({ preventScroll: true });
    });
  }
  function followLink(destination: string) {
    close();
    if (destination !== pathname) return;
    requestAnimationFrame(() => {
      const main = document.getElementById('main');
      const target =
        main?.querySelector<HTMLElement>('.workspace-start, [data-trial-status]') ?? main;
      target?.scrollIntoView({ block: 'start' });
      target?.focus({ preventScroll: true });
    });
  }
  function showTip(index: number) {
    setTipIndex(index);
    requestAnimationFrame(() => tipLink.current?.focus({ preventScroll: true }));
  }
  function closeTips() {
    setTipIndex(null);
    requestAnimationFrame(() => tour.current?.focus({ preventScroll: true }));
  }
  function focusHeading(event: Event) {
    event.preventDefault();
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  }

  function renderChecklist(modal: boolean) {
    return (
      <>
        <div className="setup-checklist-header">
          <ProgressRing completed={completed} total={total} />
          {modal ? (
            <DialogTitle ref={heading} tabIndex={-1}>
              Setup progress
            </DialogTitle>
          ) : (
            <h2 id={id} ref={heading} tabIndex={-1}>
              Setup progress
            </h2>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Minimize guide"
              title="Minimize guide"
              onClick={minimizeGuide}
            >
              <ChevronDown aria-hidden />
            </Button>
            {!modal && (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Maximize guide"
                title="Maximize guide"
                onClick={() => {
                  setView('full');
                }}
              >
                <Maximize2 aria-hidden />
              </Button>
            )}
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Dismiss guide"
              title="Hide guide"
              onClick={dismissGuide}
            >
              <X aria-hidden />
            </Button>
          </div>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pt-3 pb-4 sm:px-5">
          {tip && tipIndex !== null ? (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground" role="status">
                Tip {tipIndex + 1} of {tips.length}
              </p>
              <Link
                ref={tipLink}
                to={tip.to}
                onClick={() => {
                  followLink(tip.to);
                }}
                className="font-semibold text-primary underline-offset-4 hover:underline"
              >
                {tip.title}
              </Link>
              <p className="text-sm leading-relaxed">{tip.body}</p>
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
              <p className="text-xs text-muted-foreground">
                {next ? `${String(completed)} of ${String(total)} complete` : 'All set'}
                {!next && (
                  <span className="sr-only">
                    : {total} of {total} complete
                  </span>
                )}
              </p>
              <ol className="setup-checklist-steps">
                {steps.map(({ label, description, status, action }) => (
                  <li
                    key={label}
                    data-status={status}
                    aria-current={status === 'current' ? 'step' : undefined}
                  >
                    <span className="setup-checklist-mark" aria-hidden>
                      <AnimatePresence initial={false}>
                        {status === 'done' && (
                          <m.span
                            key="done"
                            className="grid place-items-center"
                            initial={{ scale: 0.4, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{ type: 'spring', visualDuration: 0.3, bounce: 0.35 }}
                          >
                            <Check strokeWidth={3} />
                          </m.span>
                        )}
                      </AnimatePresence>
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="setup-checklist-title">
                        {label}
                        {status === 'done' && <span className="sr-only"> (completed)</span>}
                        {status === 'current' && (
                          <Badge size="sm" variant="info" className="ml-2 align-middle">
                            Up next
                          </Badge>
                        )}
                      </p>
                      {status === 'current' && (
                        <m.div
                          initial={{ opacity: 0, y: -2 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
                        >
                          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                            {description}
                          </p>
                          {action && (
                            <Button asChild size="sm" className="mt-2">
                              <Link
                                to={action.to}
                                onClick={() => {
                                  followLink(action.to);
                                }}
                              >
                                {action.label}
                                <ArrowRight aria-hidden />
                              </Link>
                            </Button>
                          )}
                        </m.div>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
              <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t pt-2">
                <Button
                  ref={tour}
                  variant="ghost"
                  onClick={() => {
                    showTip(0);
                  }}
                >
                  Take a quick tour
                </Button>
              </div>
            </>
          )}
        </div>
      </>
    );
  }

  const button = showLauncher ? (
    <Button
      ref={launcher}
      type="button"
      variant="outline"
      className="setup-checklist-launcher"
      aria-label={`Setup progress ${String(completed)}/${String(steps.length)}`}
      aria-haspopup="dialog"
      aria-expanded={popoverOpen || modalOpen}
      onClick={desktop ? undefined : open}
    >
      <ListChecks aria-hidden />
      <span className="hidden md:inline">Setup</span>
      <span className="tabular-nums">
        {completed}/{steps.length}
      </span>
    </Button>
  ) : null;
  const trigger = desktop ? (
    <Popover
      open={popoverOpen}
      onOpenChange={(opened) => {
        if (opened) open();
        else close();
      }}
    >
      {button && <PopoverTrigger asChild>{button}</PopoverTrigger>}
      <PopoverContent
        className="workspace-theme setup-checklist-popover"
        align="end"
        sideOffset={10}
        collisionPadding={12}
        aria-labelledby={id}
        onOpenAutoFocus={focusHeading}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
        }}
        onEscapeKeyDown={(event) => {
          event.preventDefault();
          minimizeGuide();
        }}
      >
        {renderChecklist(false)}
      </PopoverContent>
    </Popover>
  ) : (
    button
  );

  return (
    <GuideContext.Provider value={{ advance, open }}>
      <GuideTrigger.Provider value={trigger}>{children}</GuideTrigger.Provider>
      <Dialog
        open={modalOpen}
        onOpenChange={(opened) => {
          if (!opened) minimizeGuide();
        }}
      >
        <DialogContent
          aria-describedby={undefined}
          showCloseButton={false}
          className={`workspace-theme setup-checklist-dialog ${desktop ? '' : 'setup-checklist-sheet'}`}
          overlayClassName="setup-checklist-overlay"
          onOpenAutoFocus={focusHeading}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
          }}
        >
          {renderChecklist(true)}
        </DialogContent>
      </Dialog>
    </GuideContext.Provider>
  );
}

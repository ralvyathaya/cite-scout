import { createContext, useContext, useEffect } from 'react';

type EvidenceMilestone = 1 | 2 | 3 | 4;
export type Milestone = EvidenceMilestone | 5;
export interface GuideState {
  completed: EvidenceMilestone;
  display: 'minimized' | 'dismissed';
  reportOpened?: boolean;
}

const key = (id: string, version: 1 | 2) => `citescout:guide:v${String(version)}:${id}`;

export function readGuide(id: string): GuideState | null {
  try {
    const raw = localStorage.getItem(key(id, 2)) ?? localStorage.getItem(key(id, 1));
    if (!raw) return null;
    const value = JSON.parse(raw) as Record<string, unknown> | null;
    if (!value) return null;
    const { completed, display } = value;
    if (completed !== 1 && completed !== 2 && completed !== 3 && completed !== 4) return null;
    if (display !== 'open' && display !== 'minimized' && display !== 'dismissed') return null;
    return {
      completed,
      display: display === 'dismissed' ? 'dismissed' : 'minimized',
      reportOpened: value.reportOpened === true,
    };
  } catch {
    return null;
  }
}

export function saveGuide(id: string, state: GuideState) {
  try {
    localStorage.setItem(key(id, 2), JSON.stringify(state));
  } catch {
    // Keep the guide usable in memory.
  }
}

export function advanceGuide(previous: GuideState, step: Milestone): GuideState {
  // A report can be opened before the user inspects the original answer.
  if (step === 5)
    return previous.reportOpened
      ? previous
      : { ...previous, completed: previous.completed === 4 ? 4 : 3, reportOpened: true };
  return step > previous.completed ? { ...previous, completed: step } : previous;
}

export interface GuideStep {
  label: string;
  description: string;
  status: 'done' | 'current' | 'todo';
  /** The link that does the step, on the current step only. */
  action?: { label: string; to: string };
}

const guideSteps = [
  {
    label: 'Create your workspace',
    description: 'Your brand, website and competitors are saved.',
  },
  {
    label: 'Set up monitoring',
    description: 'Choose the AI engines and market your checks use.',
    action: { label: 'Review monitoring options', to: '/app/overview' },
  },
  {
    label: 'Get your first result',
    description: 'The first check saves real AI answers for your prompts.',
    action: { label: 'See first check status', to: '/app/overview' },
  },
  {
    label: 'Inspect a saved answer',
    description: 'Open an answer to see whether your brand was mentioned or cited.',
    action: { label: 'Inspect a saved answer', to: '/app/observations' },
  },
  {
    label: 'Open your first report',
    description: 'See your AI visibility on one page you can share.',
    action: { label: 'Open your first report', to: '/app/report' },
  },
] as const;

/** Each step's state for the checklist. The report can be opened before step 4 is done. */
export function describeGuide(state: GuideState | null) {
  const evidence = state?.completed ?? 1;
  const reportOpened = state?.reportOpened ?? false;
  const completed = evidence + Number(reportOpened);
  const steps: GuideStep[] = guideSteps.map((step, index) => {
    const done = index < evidence || (index === 4 && reportOpened);
    const current = !done && index === evidence;
    return {
      label: step.label,
      description: step.description,
      status: done ? 'done' : current ? 'current' : 'todo',
      action: current && 'action' in step ? step.action : undefined,
    };
  });
  return {
    steps,
    completed,
    total: steps.length,
    next: steps.find((step) => step.status === 'current'),
  };
}

export const GuideContext = createContext<{
  advance: (step: Milestone, offer: boolean) => void;
  open: () => void;
} | null>(null);

export function useGuideMilestone(step: Milestone | null, offer = false) {
  const advance = useContext(GuideContext)?.advance;
  useEffect(() => {
    if (step) advance?.(step, offer);
  }, [advance, step, offer]);
}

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

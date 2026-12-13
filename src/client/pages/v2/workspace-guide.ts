import { createContext, useContext, useEffect } from 'react';

export type Milestone = 1 | 2 | 3 | 4;
export interface GuideState {
  completed: Milestone;
  display: 'open' | 'minimized' | 'dismissed';
}

// Only store the checklist state. Engine choices, answers and access come from the workspace.
const key = (id: string) => `citescout:guide:v1:${id}`;

export function readGuide(id: string): GuideState | null {
  try {
    const raw = localStorage.getItem(key(id));
    if (!raw) return null;
    const { completed, display } = JSON.parse(raw) as GuideState;
    if ([1, 2, 3, 4].includes(completed) && ['open', 'minimized', 'dismissed'].includes(display))
      return { completed, display };
  } catch {
    // Storage may be unavailable in private browsing.
  }
  return null;
}

export function saveGuide(id: string, state: GuideState) {
  try {
    localStorage.setItem(key(id), JSON.stringify(state));
  } catch {
    // Keep the guide usable in memory.
  }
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

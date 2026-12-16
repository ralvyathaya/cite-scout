import { describe, expect, it } from 'vitest';
import { advanceGuide, describeGuide } from '../../src/client/pages/v2/workspace-guide';

const status = (guide: Parameters<typeof describeGuide>[0]) =>
  describeGuide(guide).steps.map((step) => step.status);

describe('describeGuide', () => {
  it('starts a new workspace on monitoring setup with its action', () => {
    const guide = describeGuide(null);
    expect(guide.completed).toBe(1);
    expect(guide.total).toBe(5);
    expect(status(null)).toEqual(['done', 'current', 'todo', 'todo', 'todo']);
    expect(guide.next?.action).toEqual({ label: 'Review monitoring options', to: '/app/overview' });
    expect(guide.steps[0]?.action).toBeUndefined();
  });

  it('follows saved milestones to the report step', () => {
    const state = { completed: 4, display: 'minimized' } as const;
    expect(status(state)).toEqual(['done', 'done', 'done', 'done', 'current']);
    expect(describeGuide(state).next?.action?.to).toBe('/app/report');
  });

  it('counts a report opened early without skipping the answer step', () => {
    const state = advanceGuide({ completed: 2, display: 'minimized' }, 5);
    const guide = describeGuide(state);
    expect(guide.completed).toBe(4);
    expect(status(state)).toEqual(['done', 'done', 'done', 'current', 'done']);
    expect(guide.next?.label).toBe('Inspect a saved answer');
  });

  it('has no next step once everything is done', () => {
    const guide = describeGuide({ completed: 4, display: 'minimized', reportOpened: true });
    expect(guide.completed).toBe(5);
    expect(guide.next).toBeUndefined();
    expect(guide.steps.every((step) => step.status === 'done' && !step.action)).toBe(true);
  });
});

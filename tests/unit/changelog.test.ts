import { describe, expect, it } from 'vitest';
import { changelog } from '@/shared/changelog';

describe('changelog', () => {
  it('lists real dates, newest first, each with at least one item', () => {
    const dates = changelog.map((entry) => entry.date);
    for (const date of dates) expect(new Date(`${date}T00:00:00Z`).toISOString()).toContain(date);
    expect([...dates].sort().reverse()).toEqual(dates);
    expect(new Set(dates).size).toBe(dates.length);
    for (const entry of changelog) expect(entry.items.length).toBeGreaterThan(0);
  });

  it('does not promise what production does not offer yet', () => {
    // Plan sales are closed and monitoring checks are paused in production.
    const text = changelog.flatMap((entry) => [entry.title, ...entry.items]).join(' ');
    expect(text).not.toMatch(
      /\b(buy|purchase|subscribe now|now available|daily checks run|monitoring is live)\b/i,
    );
  });
});

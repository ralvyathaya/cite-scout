import { describe, expect, it } from 'vitest';
import {
  executiveReportCsv,
  reportActions,
  reportCompetitors,
  summarizeVisibility,
  type ReportTrends,
} from '../../src/client/lib/executive-report';
import { encodeCsv } from '../../src/client/lib/trend-report';
import { GeoFixtureWorkspace } from '../../src/client/pages/v2/geo-fixture';
import type { GeoAction } from '../../src/shared/geo-actions';
import type { GeoAnalysis } from '../../src/shared/geo-analysis';

const date = new Date('2026-11-30T12:00:00Z');

describe('executive report', () => {
  it('uses only eligible daily samples, preserving the difference between zero and unavailable', async () => {
    const fixture = new GeoFixtureWorkspace(date);
    const trends = (await fixture.request('/geo/trends?days=7&engine=perplexity')) as ReportTrends;
    const metrics = summarizeVisibility(trends.samples);
    const mention = metrics.find((metric) => metric.metric === 'mention');
    const expected = trends.engineMentions?.find(({ engine }) => engine === 'perplexity');
    expect(expected?.samples).toBeGreaterThan(0);
    expect(mention).toMatchObject({ count: 0, eligible: expected?.samples });
    expect(summarizeVisibility([])[0]).toMatchObject({ count: 0, eligible: 0 });
  });

  it('includes only open tasks with scoped evidence inside the report window', async () => {
    const fixture = new GeoFixtureWorkspace(date);
    const actions = (await fixture.request('/geo/actions')) as GeoAction[];
    const from = date.getTime() - 7 * 86_400_000;
    const active = reportActions(actions, { from, to: date.getTime(), engine: 'perplexity' });
    expect(active.length).toBeGreaterThan(0);
    expect(active.every(({ evidence }) => evidence.context.engine === 'perplexity')).toBe(true);
    expect(reportActions(actions, { from, to: date.getTime(), promptId: 'unmatched' })).toEqual([]);
    expect(reportActions(actions, { from, to: from + 1 })).toEqual([]);
  });

  it('uses the analysis IDs pinned to samples when comparing a brand and a competitor', async () => {
    const fixture = new GeoFixtureWorkspace(date);
    const trends = (await fixture.request('/geo/trends?days=7&engine=perplexity')) as ReportTrends;
    const analyses = (await fixture.request('/geo/analyses')) as GeoAnalysis[];
    const comparison = reportCompetitors(trends.samples, analyses);
    expect(comparison.expected).toBeGreaterThan(0);
    expect(comparison.coverage).toBe(comparison.expected);
    expect(comparison.competitors.get('fixture-rival')).toMatchObject({
      eligible: comparison.expected,
      brandRecommended: 0,
      recommended: comparison.expected,
    });
    expect(reportCompetitors(trends.samples, []).coverage).toBe(0);
  });

  it('creates safe CSV rows with UTC scope, dataset provenance and workspace evidence links', async () => {
    const fixture = new GeoFixtureWorkspace(date);
    const trends = (await fixture.request('/geo/trends?days=7&engine=perplexity')) as ReportTrends;
    const rows = executiveReportCsv({
      brand: '=SUM(1,1)',
      days: '7',
      from: '2026-11-23T12:00:00Z',
      trends,
      engine: 'perplexity',
      origin: 'https://example.test',
      simulated: true,
    });
    expect(rows.length).toBeGreaterThan(1);
    const csv = encodeCsv(rows);
    expect(csv).toContain('"\'=SUM(1,1)","Simulated","7"');
    expect(csv).toContain('"Perplexity","Brand mentions"');
    expect(csv).toContain('https://example.test/app/observations/');
    expect(encodeCsv([['  +1', 'acme "org"', 'line\nname']])).toBe(
      '"\'  +1","acme ""org""","line\nname"',
    );
  });
});

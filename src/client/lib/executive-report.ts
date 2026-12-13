import { geoSurfaces, type GeoEngine } from '../../shared/geo';
import type { GeoAction } from '../../shared/geo-actions';
import type { GeoAnalysis } from '../../shared/geo-analysis';
import type { GeoEngineMentions } from '../../shared/geo-measurement';
import type { TrendSample } from './trend-report';

export const reportMetrics = [
  { metric: 'mention', label: 'Brand mentions' },
  { metric: 'recommendation', label: 'Recommendations' },
  { metric: 'owned_answer_reference', label: 'Website references' },
] as const;

export interface ReportTrends {
  asOf: string;
  samples: TrendSample[];
  engineMentions?: GeoEngineMentions[];
  captures: number;
  classifiedCaptures: number;
  method: string;
}

export function summarizeVisibility(samples: readonly TrendSample[]) {
  return reportMetrics.map(({ metric, label }) => {
    const eligible = samples.filter((sample) => sample.metric === metric);
    return {
      metric,
      label,
      count: eligible.reduce((total, sample) => total + sample.value, 0),
      eligible: eligible.length,
    };
  });
}

export function reportActions(
  actions: readonly GeoAction[],
  filter: { from: number; to: number; engine?: GeoEngine; promptId?: string },
) {
  return actions
    .flatMap((action) => {
      if (action.status === 'completed' || action.status === 'dismissed') return [];
      const evidence = action.scopes.find((scope) => {
        const capturedAt = Date.parse(scope.capturedAt);
        return (
          capturedAt >= filter.from &&
          capturedAt <= filter.to &&
          (!filter.engine || scope.context.engine === filter.engine) &&
          (!filter.promptId || scope.context.promptId === filter.promptId)
        );
      });
      return evidence ? [{ action, evidence }] : [];
    })
    .sort(
      (a, b) =>
        a.action.priority - b.action.priority ||
        b.action.updatedAt.localeCompare(a.action.updatedAt),
    );
}

export function reportCompetitors(
  samples: readonly TrendSample[],
  analyses: readonly GeoAnalysis[],
) {
  const byId = new Map(analyses.map((analysis) => [analysis.id, analysis]));
  const compared = new Set<string>();
  const expected = new Set<string>();
  const competitors = new Map<
    string,
    { eligible: number; brandRecommended: number; recommended: number; evidenceId: string }
  >();
  for (const sample of samples) {
    if (sample.metric !== 'recommendation') continue;
    expected.add(sample.observationId);
    const analysis = sample.analysisId ? byId.get(sample.analysisId) : undefined;
    if (
      analysis?.state !== 'completed' ||
      analysis.observationId !== sample.observationId ||
      analysis.classification.scope !== 'complete' ||
      analysis.classification.answerQuality !== 'usable' ||
      compared.has(sample.observationId)
    )
      continue;
    compared.add(sample.observationId);
    // Each brand pair uses only answers with a known stance on both sides.
    const seen = new Set<string>();
    for (const competitor of analysis.classification.competitors) {
      const recommended =
        competitor.stance === 'recommended' || competitor.stance === 'conditional_recommendation';
      if (
        seen.has(competitor.id) ||
        !(
          recommended ||
          ['not_applicable', 'neutral_mention', 'discouraged'].includes(competitor.stance)
        )
      )
        continue;
      seen.add(competitor.id);
      const previous = competitors.get(competitor.id) ?? {
        eligible: 0,
        recommended: 0,
        brandRecommended: 0,
        evidenceId: sample.observationId,
      };
      previous.eligible++;
      previous.brandRecommended += sample.value;
      if (recommended) {
        previous.recommended++;
        previous.evidenceId = sample.observationId;
      }
      competitors.set(competitor.id, previous);
    }
  }
  return { coverage: compared.size, expected: expected.size, competitors };
}

export function executiveReportCsv({
  brand,
  days,
  from,
  trends,
  origin,
  engine,
  simulated = false,
}: {
  brand: string;
  days: string;
  from: string;
  trends: ReportTrends;
  origin: string;
  engine?: GeoEngine;
  simulated?: boolean;
}) {
  const labels = new Map<string, string>(reportMetrics.map(({ metric, label }) => [metric, label]));
  return [
    [
      'Brand',
      'Dataset',
      'Period (days)',
      'From (UTC)',
      'As of (UTC)',
      'Sample date (UTC)',
      'Captured at (UTC)',
      'Engine',
      'Metric',
      'Present',
      'Comparable series',
      'Saved answer URL',
    ],
    ...trends.samples.flatMap((sample) => {
      const label = labels.get(sample.metric);
      const sampleEngine = sample.engine ?? engine;
      return label
        ? [
            [
              brand,
              simulated ? 'Simulated' : 'Saved workspace evidence',
              days,
              from,
              trends.asOf,
              sample.day,
              sample.capturedAt,
              sampleEngine ? geoSurfaces[sampleEngine].label : 'Unreported',
              label,
              sample.value ? 'Yes' : 'No',
              sample.cohort,
              new URL('/app/observations/' + encodeURIComponent(sample.observationId), origin).href,
            ],
          ]
        : [];
    }),
  ];
}

import { geoSurfaces, type GeoEngine } from '../../shared/geo';
import type { GeoDailySample } from '../../shared/geo-measurement';

export type TrendSample = GeoDailySample & { engine?: GeoEngine };

export function downloadTrendReport({
  samples,
  label,
  days,
  asOf,
  engineFor,
}: {
  samples: readonly TrendSample[];
  label: string;
  days: string;
  asOf: string;
  engineFor: (sample: TrendSample) => GeoEngine | undefined;
}) {
  const rows = [
    [
      'As of (UTC)',
      'Period (days)',
      'Sample date (UTC)',
      'Engine',
      'Metric',
      'Present',
      'Eligible samples in series',
      'Saved answer URL',
    ],
    ...samples.map((sample) => {
      const engine = engineFor(sample);
      return [
        asOf,
        days,
        sample.day,
        engine ? geoSurfaces[engine].label : '',
        label,
        sample.value ? 'Yes' : 'No',
        String(samples.length),
        new URL(
          `/app/observations/${encodeURIComponent(sample.observationId)}`,
          window.location.origin,
        ).href,
      ];
    }),
  ];
  const csv = rows
    .map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(','))
    .join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'citescout-visibility-samples.csv';
  link.click();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

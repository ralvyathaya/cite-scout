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
  downloadCsv('citescout-visibility-samples.csv', rows);
}

export function downloadCsv(filename: string, rows: readonly (readonly string[])[]) {
  const url = URL.createObjectURL(
    new Blob(['\uFEFF', encodeCsv(rows)], { type: 'text/csv;charset=utf-8' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

export function encodeCsv(rows: readonly (readonly string[])[]) {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const safe = /^[\t\r\n]|^\s*[=+@-]/u.test(cell) ? "'" + cell : cell;
          return '"' + safe.replaceAll('"', '""') + '"';
        })
        .join(','),
    )
    .join('\r\n');
}

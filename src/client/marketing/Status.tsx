import { useEffect, useState } from 'react';
import { usePageMeta } from '@/client/use-page-title';
import { Header, Footer } from './Navigation';

interface PublicStatus {
  api: string;
  database: string;
  scheduledJobs: string;
  monitoring: string;
  checkedAt: string;
}

// The page shows only what /api/status reports, row by row; it never adds its own verdict.
const rows = [
  ['api', 'Website and API'],
  ['database', 'Database'],
  ['scheduledJobs', 'Scheduled jobs'],
  ['monitoring', 'Monitoring checks'],
] as const;

const words: Record<string, { label: string; tone: 'ok' | 'warn' | 'down' }> = {
  ok: { label: 'Operational', tone: 'ok' },
  delayed: { label: 'Delayed', tone: 'warn' },
  paused: { label: 'Paused', tone: 'warn' },
  down: { label: 'Down', tone: 'down' },
};

function isStatus(value: unknown): value is PublicStatus {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return [...rows.map(([key]) => key), 'checkedAt'].every((key) => typeof record[key] === 'string');
}

export function Status() {
  usePageMeta({
    title: 'Status',
    description: 'Current status of the CiteScout website, database and scheduled jobs.',
  });
  const [status, setStatus] = useState<PublicStatus | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/status', { headers: { Accept: 'application/json' } })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('status'))))
      .then((json: unknown) => {
        const data = (json as { data?: unknown } | null)?.data;
        if (!active) return;
        if (isStatus(data)) setStatus(data);
        else setFailed(true);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <>
      <Header />
      <main id="main" className="mx-auto max-w-3xl px-4 py-10 sm:px-6 lg:py-14">
        <h1 className="font-display text-3xl leading-tight sm:text-4xl">Status</h1>
        <p className="mt-3 text-sm text-muted-foreground sm:text-base">
          Updated about once a minute.
        </p>
        <section aria-label="System status" aria-busy={!status && !failed} className="mt-8">
          {failed ? (
            <p role="status" className="rounded-md border p-4 text-sm">
              Status could not be loaded. Try again in a minute.
            </p>
          ) : (
            <ul className="status-list">
              {rows.map(([key, label]) => {
                const word = status ? (words[status[key]] ?? null) : null;
                return (
                  <li key={key}>
                    <span>{label}</span>
                    <span className="status-word" data-tone={word?.tone ?? 'none'}>
                      <span aria-hidden="true" />
                      {status ? (word?.label ?? 'Unknown') : 'Checking…'}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {status && (
            <p className="mt-4 text-xs text-muted-foreground">
              Last checked{' '}
              <time dateTime={status.checkedAt}>
                {new Date(status.checkedAt).toLocaleString('en-US', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  timeZone: 'UTC',
                })}{' '}
                UTC
              </time>
            </p>
          )}
        </section>
      </main>
      <Footer />
    </>
  );
}

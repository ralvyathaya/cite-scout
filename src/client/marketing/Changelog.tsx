import { changelog } from '@/shared/changelog';
import { usePageMeta } from '@/client/use-page-title';
import { Header, Footer } from './Navigation';

function formatDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function Changelog() {
  usePageMeta({
    title: 'Changelog',
    description: 'What changed in CiteScout, newest first.',
  });
  return (
    <>
      <Header />
      <main id="main" className="mx-auto max-w-3xl px-4 py-10 sm:px-6 lg:py-14">
        <h1 className="font-display text-3xl leading-tight sm:text-4xl">Changelog</h1>
        <p className="mt-3 text-sm text-muted-foreground sm:text-base">
          What changed in CiteScout, newest first.
        </p>
        <ol className="mt-10 space-y-10">
          {changelog.map((entry) => (
            <li
              key={entry.date}
              className="border-t pt-6 sm:grid sm:grid-cols-[10rem_1fr] sm:gap-6"
            >
              <time dateTime={entry.date} className="text-sm text-muted-foreground">
                {formatDate(entry.date)}
              </time>
              <div className="mt-2 sm:mt-0">
                <h2 className="text-lg font-semibold tracking-tight">{entry.title}</h2>
                <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
                  {entry.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </li>
          ))}
        </ol>
      </main>
      <Footer />
    </>
  );
}

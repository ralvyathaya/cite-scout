import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import type { GeoAction, GeoSourceOpportunity } from '../../../shared/geo-actions';
import type { V2Project } from '../../../shared/v2';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { useResource } from './api';
import { WorkspaceModal } from './WorkspaceControls';

interface SearchResult {
  key?: string;
  label: string;
  path: string;
  context?: string;
}

export function WorkspaceSearch({
  project,
  destinations,
}: {
  project?: V2Project | null;
  destinations: SearchResult[];
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const navigate = useNavigate();
  const needle = query.trim().toLowerCase();
  const readEvidence = open && Boolean(needle) && Boolean(project);
  const actions = useResource<GeoAction[]>(readEvidence ? '/geo/actions' : null);
  const sources = useResource<GeoSourceOpportunity[]>(readEvidence ? '/geo/sources?days=30' : null);
  const loading = actions.loading || sources.loading;
  const partial = Boolean(actions.error ?? sources.error);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        event.key.toLowerCase() === 'k' &&
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        !document.querySelector('[role="dialog"][data-state="open"]')
      ) {
        event.preventDefault();
        setOpen(true);
      }
    }
    document.addEventListener('keydown', shortcut);
    return () => {
      document.removeEventListener('keydown', shortcut);
    };
  }, []);

  const pages = [
    ...destinations,
    { label: 'Answers', path: '/app/observations' },
    { label: 'Trends', path: '/app/trends' },
  ];
  const groups: [string, SearchResult[]][] = [['Pages', pages]];
  if (needle) {
    groups.push(
      [
        'Prompts',
        (project?.questions ?? []).map((prompt) => ({
          key: prompt.id,
          label: prompt.text,
          path: `/app/questions?status=All&search=${encodeURIComponent(prompt.text)}`,
          context: prompt.archivedAt ? 'Archived' : prompt.enabled ? 'Active' : 'Paused',
        })),
      ],
      [
        'Actions',
        (actions.data ?? []).map((action) => ({
          label: action.title,
          path: `/app/playbook/${encodeURIComponent(action.id)}`,
          context: action.targetDomain ?? undefined,
        })),
      ],
      [
        'Sources · last 30 days',
        (sources.data ?? []).map((source) => ({
          label: source.title?.trim() ? source.title : source.url,
          path: `/app/sources?days=30&q=${encodeURIComponent(source.url)}`,
          context: source.title ? source.url : source.domain,
        })),
      ],
      [
        'Competitors',
        (project?.competitors ?? []).map((competitor) => ({
          key: competitor.id,
          label: competitor.name,
          path: `/app/competitors?q=${encodeURIComponent(competitor.name)}`,
          context: competitor.canonicalDomain ?? undefined,
        })),
      ],
    );
  }
  const results = groups
    .map(([label, items]) => ({
      label,
      items: needle
        ? items
            .filter((item) => `${item.label} ${item.context ?? ''}`.toLowerCase().includes(needle))
            .slice(0, 5)
        : items,
    }))
    .filter(({ items }) => items.length);

  function closeSearch() {
    setOpen(false);
    setQuery('');
  }

  return (
    <WorkspaceModal
      title="Search workspace"
      open={open}
      onOpenChange={(next) => {
        if (next) setOpen(true);
        else closeSearch();
      }}
      trigger={
        <Button
          variant="outline"
          className="w-11 justify-center px-0 text-muted-foreground sm:w-48 sm:justify-start sm:pl-3 xl:w-[270px]"
          aria-label="Search workspace"
          aria-keyshortcuts="Control+k Meta+k"
          type="button"
        >
          <Search className="size-4" aria-hidden="true" />
          <span className="text-body hidden sm:inline">Search workspace…</span>
        </Button>
      }
    >
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          const first = results[0]?.items[0];
          if (!needle || !first) return;
          closeSearch();
          void navigate(first.path);
        }}
      >
        <Input
          type="search"
          autoComplete="off"
          aria-label="Search workspace"
          placeholder="Search pages, prompts, sources…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
          }}
        />
      </form>
      <div className="mt-4 space-y-4">
        {results.map(({ label, items }) => (
          <div key={label}>
            <h3 className="text-meta px-2 text-muted-foreground">{label}</h3>
            <ul className="mt-1 space-y-0.5">
              {items.map((item) => (
                <li key={item.key ?? item.path}>
                  <Link
                    to={item.path}
                    onClick={closeSearch}
                    className="flex min-h-11 min-w-0 flex-col justify-center gap-0.5 break-words rounded-md px-2 py-1.5 text-sm hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-ring sm:min-h-9"
                  >
                    <span className="line-clamp-2">{item.label}</span>
                    {item.context && (
                      <span className="truncate text-xs text-muted-foreground">{item.context}</span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {loading ? (
          <p role="status" className="text-sm text-muted-foreground">
            Searching actions and sources…
          </p>
        ) : partial ? (
          <p role="status" className="text-sm text-muted-foreground">
            Some search results are unavailable.
          </p>
        ) : (
          !results.length && (
            <p role="status" className="text-sm text-muted-foreground">
              No results found.
            </p>
          )
        )}
      </div>
    </WorkspaceModal>
  );
}

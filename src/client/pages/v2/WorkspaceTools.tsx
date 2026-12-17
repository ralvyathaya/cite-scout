import { useEffect, useState } from 'react';
import {
  CornerDownLeft,
  History,
  Link2,
  ListChecks,
  MessageSquareText,
  Search,
  Users,
  type LucideIcon,
} from 'lucide-react';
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
  Icon?: LucideIcon;
}
type Recent = Pick<SearchResult, 'key' | 'label' | 'path' | 'context'> & { group: string };

const groupIcons: Record<string, LucideIcon> = {
  Prompts: MessageSquareText,
  Actions: ListChecks,
  'Sources · last 30 days': Link2,
  Competitors: Users,
};
const maxRecent = 5;

function isApplePlatform() {
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ??
    navigator.platform;
  return /mac|iphone|ipad|ipod/iu.test(platform);
}

// Recently opened results stay in this browser only (never sent to the server), per project.
function recentKey(projectId?: string) {
  return `citescout:search-recent:${projectId ?? 'none'}`;
}
function readRecent(projectId?: string): Recent[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(recentKey(projectId)) ?? '[]');
    if (!Array.isArray(value)) return [];
    return value
      .filter(
        (item): item is Recent =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as Recent).label === 'string' &&
          typeof (item as Recent).path === 'string' &&
          (item as Recent).path.startsWith('/app/') &&
          typeof (item as Recent).group === 'string',
      )
      .slice(0, maxRecent);
  } catch {
    return [];
  }
}
function saveRecent(projectId: string | undefined, item: Recent) {
  const next = [item, ...readRecent(projectId).filter((old) => old.path !== item.path)].slice(
    0,
    maxRecent,
  );
  try {
    localStorage.setItem(recentKey(projectId), JSON.stringify(next));
  } catch {
    // Recent items are a convenience; search works without storage.
  }
}

function SearchShortcut({ className = '' }: { className?: string }) {
  const [apple] = useState(isApplePlatform);
  return (
    <kbd
      aria-hidden="true"
      className={`rounded border bg-surface-subtle px-1.5 font-sans text-[11px] leading-5 font-medium text-muted-foreground ${className}`}
    >
      {apple ? '⌘ K' : 'Ctrl K'}
    </kbd>
  );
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

  // The shell passes every sidebar and account page, each with its sidebar icon.
  const pages = destinations;
  const groups: [string, SearchResult[]][] = [];
  if (needle) {
    groups.push(
      ['Pages', pages],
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
  const pageIcon = (path: string) => pages.find((page) => page.path === path)?.Icon;
  const results = needle
    ? groups
        .map(([label, items]) => ({
          label,
          items: items
            .filter((item) => `${item.label} ${item.context ?? ''}`.toLowerCase().includes(needle))
            .slice(0, 5),
        }))
        .filter(({ items }) => items.length)
    : [];
  const recent = open && !needle ? readRecent(project?.id) : [];

  function closeSearch() {
    setOpen(false);
    setQuery('');
  }
  function openResult(group: string, item: SearchResult) {
    saveRecent(project?.id, {
      key: item.key,
      label: item.label,
      path: item.path,
      context: item.context,
      group,
    });
    closeSearch();
  }
  function renderItem(group: string, item: SearchResult) {
    const Icon = item.Icon ?? (group === 'Pages' ? pageIcon(item.path) : groupIcons[group]);
    return (
      <li key={item.key ?? item.path}>
        <Link
          to={item.path}
          onClick={() => {
            openResult(group, item);
          }}
          className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-ring sm:min-h-9"
        >
          {Icon && <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
          <span className="flex min-w-0 flex-col gap-0.5 break-words">
            <span className="line-clamp-2">{item.label}</span>
            {item.context && (
              <span className="truncate text-xs text-muted-foreground">{item.context}</span>
            )}
          </span>
        </Link>
      </li>
    );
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
          className="w-11 justify-center px-0 text-muted-foreground sm:w-48 sm:justify-start sm:pr-2 sm:pl-3 xl:w-[270px]"
          aria-label="Search workspace"
          aria-keyshortcuts="Control+k Meta+k"
          type="button"
        >
          <Search className="size-4" aria-hidden="true" />
          <span className="text-body hidden sm:inline">Search workspace…</span>
          <SearchShortcut className="ml-auto hidden sm:inline" />
        </Button>
      }
    >
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          const group = results[0];
          const first = group?.items[0];
          if (!needle || !group || !first) return;
          openResult(group.label, first);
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
        {!needle && (
          <>
            <div>
              <h3 className="text-meta px-2 text-muted-foreground">Search tips</h3>
              <ul className="mt-1 space-y-0.5 text-sm text-text-secondary">
                <li className="flex min-h-9 items-center gap-2.5 px-2">
                  <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  Type a page, prompt, source or competitor name
                </li>
                <li className="flex min-h-9 items-center gap-2.5 px-2">
                  <CornerDownLeft
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  Press Enter to open the first result
                </li>
                <li className="flex min-h-9 items-center gap-2.5 px-2">
                  <SearchShortcut />
                  <span className="sr-only">Control or Command K</span>
                  Opens search from any page
                </li>
              </ul>
            </div>
            {recent.length > 0 && (
              <div>
                <h3 className="text-meta flex items-center gap-1.5 px-2 text-muted-foreground">
                  <History className="size-3.5" aria-hidden="true" />
                  Recent
                </h3>
                <ul className="mt-1 space-y-0.5">
                  {recent.map(({ group, ...item }) => renderItem(group, item))}
                </ul>
              </div>
            )}
          </>
        )}
        {results.map(({ label, items }) => (
          <div key={label}>
            <h3 className="text-meta px-2 text-muted-foreground">{label}</h3>
            <ul className="mt-1 space-y-0.5">{items.map((item) => renderItem(label, item))}</ul>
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
          needle &&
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

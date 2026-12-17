import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronsUpDown } from 'lucide-react';
import { cn } from '@/client/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

export interface ComboboxProps<T> {
  items: readonly T[];
  itemKey: (item: T) => string;
  /** True when the item matches the lowercased, trimmed search text (never called with ''). */
  matches: (item: T, needle: string) => boolean;
  selected: (item: T) => boolean;
  disabled?: (item: T) => boolean;
  onPick: (item: T) => void;
  renderItem: (item: T) => ReactNode;
  /** Visible trigger content. */
  trigger: ReactNode;
  /** Accessible name of the trigger. Must contain the visible trigger text. */
  triggerLabel: string;
  /** Accessible name of the search box and the list. */
  searchLabel: string;
  listLabel: string;
  placeholder?: string;
  /** Status line under the search box, for example "12 found". */
  status: (count: number, needle: string) => string;
  triggerClassName?: string;
  describedBy?: string;
}

/**
 * Multi-select combobox: a small trigger opens a popover with a search box and a scrollable
 * listbox. Picking toggles an item and keeps the popover open. Keys: Up/Down move, Home/End jump,
 * Enter picks, Esc closes and returns focus to the trigger (Radix Popover). No cmdk dependency.
 */
export function Combobox<T>({
  items,
  itemKey,
  matches,
  selected,
  disabled = () => false,
  onPick,
  renderItem,
  trigger,
  triggerLabel,
  searchLabel,
  listLabel,
  placeholder,
  status,
  triggerClassName,
  describedBy,
}: ComboboxProps<T>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const listRef = useRef<HTMLUListElement>(null);
  const baseId = useId();
  const listId = `${baseId}-list`;
  const optionId = (i: number) => `${baseId}-opt-${String(i)}`;
  const needle = query.trim().toLowerCase();
  const shown = useMemo(
    () => (needle ? items.filter((item) => matches(item, needle)) : items),
    [items, matches, needle],
  );
  const enabled = (i: number) => {
    const item = shown[i];
    return item !== undefined && !disabled(item);
  };

  function firstEnabled(from: number, step: 1 | -1) {
    for (let i = from; i >= 0 && i < shown.length; i += step) if (enabled(i)) return i;
    return -1;
  }

  function moveTo(i: number) {
    if (i < 0) return;
    setActive(i);
    document.getElementById(optionId(i))?.scrollIntoView({ block: 'nearest' });
  }

  function pick(i: number) {
    const item = shown[i];
    if (item === undefined || disabled(item)) return;
    onPick(item);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const current = enabled(active) ? active : -1;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveTo(firstEnabled(current + 1, 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveTo(current <= 0 ? firstEnabled(0, 1) : firstEnabled(current - 1, -1));
    } else if (event.key === 'Home') {
      event.preventDefault();
      moveTo(firstEnabled(0, 1));
    } else if (event.key === 'End') {
      event.preventDefault();
      moveTo(firstEnabled(shown.length - 1, -1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      pick(current >= 0 ? current : firstEnabled(0, 1));
    }
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setQuery('');
          setActive(-1);
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          data-slot="combobox-trigger"
          aria-label={triggerLabel}
          aria-haspopup="listbox"
          aria-describedby={describedBy}
          className={cn(
            'inline-flex h-9 max-w-full items-center gap-2 rounded-md border border-border-strong bg-background px-3 text-sm hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
            triggerClassName,
          )}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setOpen(true);
            }
          }}
        >
          {trigger}
          <ChevronsUpDown aria-hidden="true" className="size-3.5 shrink-0 opacity-60" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[min(22rem,calc(100vw-2rem))] p-0"
        onOpenAutoFocus={(event) => {
          // Focus the search box, not the first focusable row.
          event.preventDefault();
          (event.currentTarget as HTMLElement).querySelector('input')?.focus();
        }}
      >
        <div className="border-b p-2">
          <input
            type="text"
            role="combobox"
            aria-label={searchLabel}
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={enabled(active) ? optionId(active) : undefined}
            autoComplete="off"
            spellCheck={false}
            placeholder={placeholder}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(-1);
              listRef.current?.scrollTo({ top: 0 });
            }}
            onKeyDown={onKeyDown}
            className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <p
            className="mt-1.5 px-0.5 text-xs text-muted-foreground"
            role="status"
            aria-live="polite"
          >
            {status(shown.length, needle)}
          </p>
        </div>
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={listLabel}
          aria-multiselectable="true"
          className="max-h-80 overflow-y-auto p-1"
        >
          {shown.map((item, i) => {
            const off = disabled(item);
            const on = selected(item);
            return (
              <li
                key={itemKey(item)}
                id={optionId(i)}
                role="option"
                aria-selected={on}
                aria-disabled={off || undefined}
                data-active={i === active || undefined}
                className={cn(
                  'flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm',
                  'data-[active]:bg-surface-hover aria-selected:bg-surface-selected',
                  off && 'cursor-not-allowed text-muted-foreground',
                )}
                onMouseDown={(event) => {
                  // Keep focus in the search box.
                  event.preventDefault();
                }}
                onMouseMove={() => {
                  if (!off && i !== active) setActive(i);
                }}
                onClick={() => {
                  pick(i);
                }}
              >
                {renderItem(item)}
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

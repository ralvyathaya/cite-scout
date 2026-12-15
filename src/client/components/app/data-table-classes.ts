/**
 * Class helpers for tables built on ui/table. TableHeader and TableHead already give the
 * header row bg-surface-subtle and text-meta; Table gives text-table and tabular-nums;
 * TableCell gives the 40px row height.
 */
export const dataTableClasses = {
  /** Outer frame for a table that is not already inside a bordered Section. */
  shell: 'overflow-hidden rounded-lg border border-border bg-background',
  /** Row hover on surface-subtle so muted text keeps 4.5:1 contrast (not surface-hover). */
  row: 'min-h-10 hover:bg-surface-subtle has-aria-expanded:bg-surface-subtle',
  /** Numeric head and cell: right-aligned tabular figures. */
  numeric: 'text-right tabular-nums',
  /** Date or time cell: one line. */
  date: 'whitespace-nowrap tabular-nums',
} as const;

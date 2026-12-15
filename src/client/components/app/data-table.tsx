import type * as React from 'react';
import { cn } from '@/client/lib/utils';
import { dataTableClasses } from './data-table-classes';

export type DataTableShellProps = React.ComponentProps<'div'>;

/** Bordered frame around a ui/table Table. Do not nest it inside a bordered Section. */
function DataTableShell({ className, ...props }: DataTableShellProps) {
  return (
    <div
      data-slot="data-table-shell"
      className={cn(dataTableClasses.shell, className)}
      {...props}
    />
  );
}

export { DataTableShell };

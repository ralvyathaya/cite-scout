import type { ReactNode } from 'react';

// App UI v2 page header: optional breadcrumb, title, one-line description, actions on the
// right. Under 768px the actions wrap below the title.
export function PageHeader({
  title,
  description,
  breadcrumb,
  actions,
}: {
  title: string;
  description?: string;
  breadcrumb?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex min-w-0 flex-col gap-2">
      {breadcrumb}
      <div className="flex min-w-0 flex-col gap-3 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-x-4">
        <div className="min-w-0 max-w-3xl space-y-1">
          <h1 className="text-page-title break-words text-foreground">{title}</h1>
          {description && <p className="text-body text-text-secondary">{description}</p>}
        </div>
        {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

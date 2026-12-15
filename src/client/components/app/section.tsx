import { useId } from 'react';
import type * as React from 'react';
import { cn } from '@/client/lib/utils';

export interface SectionProps extends Omit<React.ComponentProps<'section'>, 'title'> {
  title?: React.ReactNode;
  description?: React.ReactNode;
  /** Buttons or links shown at the right of the title row. */
  actions?: React.ReactNode;
  /** Adds one 1px border and padding. Off by default: prefer whitespace and dividers. */
  bordered?: boolean;
  headingLevel?: 2 | 3;
}

function Section({
  title,
  description,
  actions,
  bordered = false,
  headingLevel = 2,
  className,
  children,
  ...props
}: SectionProps) {
  const headingId = useId();
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  const hasHeader = Boolean(title ?? description ?? actions);
  return (
    <section
      data-slot="section"
      aria-labelledby={title ? headingId : undefined}
      className={cn(
        'flex flex-col gap-4',
        bordered && 'rounded-lg border border-border p-4 md:p-5',
        className,
      )}
      {...props}
    >
      {hasHeader ? (
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-col gap-1">
            {title ? (
              <Heading id={headingId} className="text-section-title text-foreground">
                {title}
              </Heading>
            ) : null}
            {description ? <p className="text-body text-text-secondary">{description}</p> : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export { Section };

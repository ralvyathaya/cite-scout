import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/client/lib/utils';
import { Slot } from 'radix-ui';

// Tones and the status dot are adapted from the Arc UI Badge (uiarc.dev, MIT, (c) 2026 Elia
// Kuratli), rebuilt on this app's semantic tokens without motion.
const badgeVariants = cva(
  'inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-sm border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap tabular-nums transition-[color,box-shadow] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-3',
  {
    variants: {
      variant: {
        default: 'border-info-border bg-info-bg text-info [a&]:hover:bg-surface-selected',
        secondary: 'border-border bg-secondary text-text-secondary [a&]:hover:bg-border',
        destructive:
          'border-danger-border bg-danger-bg text-danger focus-visible:ring-destructive [a&]:hover:bg-danger-border',
        outline: 'border-border text-foreground [a&]:hover:bg-surface-hover',
        ghost: '[a&]:hover:bg-surface-hover',
        link: 'text-primary underline-offset-4 [a&]:hover:underline',
        success: 'border-success-border bg-success-bg text-success',
        warning: 'border-warning-border bg-warning-bg text-warning',
        info: 'border-info-border bg-info-bg text-info',
      },
      size: {
        default: '',
        sm: 'h-5 px-1.5 py-0 text-[11px] leading-none',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

function Badge({
  className,
  variant = 'default',
  size = 'default',
  dot = false,
  asChild = false,
  children,
  ...props
}: React.ComponentProps<'span'> &
  VariantProps<typeof badgeVariants> & {
    asChild?: boolean;
    /** A small dot in the badge colour before the label, for live or attention states. */
    dot?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : 'span';

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant, size }), dot && 'pl-1.5', className)}
      {...props}
    >
      {dot && !asChild && (
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" />
      )}
      {children}
    </Comp>
  );
}

export { Badge, badgeVariants };

import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="light"
      position="bottom-right"
      visibleToasts={2}
      offset={24}
      mobileOffset={{
        left: '16px',
        right: '16px',
        bottom: 'calc(16px + env(safe-area-inset-bottom))',
      }}
      containerAriaLabel="Action notifications"
      toastOptions={{ style: { boxShadow: '0 4px 20px rgb(0 0 0 / 8%)' } }}
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4 text-emerald-700" />,
        info: <InfoIcon className="size-4 text-blue-700" />,
        warning: <TriangleAlertIcon className="size-4 text-amber-700" />,
        error: <OctagonXIcon className="size-4 text-destructive" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': 'var(--radius)',
        } as React.CSSProperties
      }
      {...props}
    />
  );
};

export { Toaster };

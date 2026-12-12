import { toast } from 'sonner';

const durations = { success: 3000, info: 4000, warning: 6000, error: 8000 } as const;

export function notify(
  kind: keyof typeof durations,
  title: string,
  description?: string,
  id = title,
) {
  // The offline status already explains failed network actions.
  if (kind === 'error' && !navigator.onLine) return;
  toast[kind](title, {
    id,
    description,
    duration: durations[kind],
    closeButton: kind === 'error' || kind === 'warning',
  });
}

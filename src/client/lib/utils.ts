import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// The app type scale (styles.css --text-*) is a font size, not a text color. Without this,
// twMerge treats `text-meta text-muted-foreground` as two colors and drops `text-meta`.
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [
        { text: ['page-title', 'section-title', 'body', 'table', 'nav', 'meta', 'kpi'] },
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

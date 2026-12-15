interface TurnstileOptions {
  sitekey: string;
  action: string;
  size?: 'normal' | 'compact' | 'flexible';
  theme?: 'auto' | 'light' | 'dark';
  callback: (token: string) => void;
  'expired-callback': () => void;
  'error-callback'?: () => void;
}

interface Window {
  turnstile?: {
    render(container: HTMLElement, options: TurnstileOptions): string;
    reset?(widgetId: string): void;
    remove?(widgetId: string): void;
  };
}

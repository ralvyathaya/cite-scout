import { useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { fixtureRequested } from './fixture-session';
import { configContext, type PublicConfig } from './public-config';

export function PublicConfigProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const enabled =
    pathname !== '/login' &&
    (!pathname.startsWith('/app') ||
      (/^\/app\/(?:onboarding|settings)\/?$/u.test(pathname) && !fixtureRequested()));
  const [config, setConfig] = useState<PublicConfig | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void fetch('/api/public-config', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const result = (await response.json()) as { data?: PublicConfig };
        if (!controller.signal.aborted) setConfig(result.data ?? null);
      })
      .catch(() => undefined);
    return () => {
      controller.abort();
    };
  }, [enabled]);

  return (
    <configContext.Provider value={enabled ? config : null}>{children}</configContext.Provider>
  );
}

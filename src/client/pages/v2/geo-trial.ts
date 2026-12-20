import { useEffect } from 'react';
import type { GeoTrial } from '../../../shared/geo-trial';
import { useResource } from './api';

export const trialSummary =
  'Check three buyer questions in ChatGPT Search for the United States in English. We schedule one follow-up about 72 hours after the first checks finish. Up to six checks in total. One free trial per account. No card required.';

export function trialRunPath(runId: string | null) {
  return runId ? `/app/overview?geoRun=${encodeURIComponent(runId)}` : '/app/overview';
}

export function useTrialStatus(enabled = true) {
  const resource = useResource<GeoTrial>(enabled ? '/geo/trial' : null);
  const { data, error, reload } = resource;
  useEffect(() => {
    if (data?.state !== 'active') return;
    const now = Date.now();
    const deadlines = [data.expiresAt];
    if (!data.followUpRunId && data.followUpState !== 'unavailable')
      deadlines.push(data.followUpAt ?? new Date(now + 15_000).toISOString());
    const next = Math.min(...deadlines.map((value) => (value ? Date.parse(value) : Infinity)));
    const delay = error || next <= now ? 30_000 : Math.min(next - now + 500, 604_800_000);
    const refreshVisible = () => {
      if (document.visibilityState === 'visible') void reload();
    };
    const timer = window.setTimeout(refreshVisible, delay);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [data, error, reload]);
  return resource;
}

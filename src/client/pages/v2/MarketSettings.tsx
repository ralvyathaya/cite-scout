import { useState } from 'react';
import { MarketName } from '../../components/CountryFlag';
import { Button } from '../../components/ui/button';
import { notify } from '../../lib/notify';
import { api, useResource } from './api';
import { OnboardingMarkets } from './OnboardingMarkets';
import { marketProblem } from './onboarding-model';
import { marketIds, patchBody, withPrimary, type ProjectMarketsPayload } from './project-markets';
import './onboarding.css';

/** View, add, remove and set the main market after onboarding. Reuses the onboarding picker. */
export function MarketSettings({ onChanged }: { onChanged?: () => void }) {
  const markets = useResource<ProjectMarketsPayload>('/project/markets');
  const stored = markets.data;
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Reset the picker whenever a new server copy arrives (render-time sync, no effect).
  const [synced, setSynced] = useState<ProjectMarketsPayload | undefined>(undefined);
  if (stored && stored !== synced) {
    setSynced(stored);
    setChosen(marketIds(stored.markets));
  }

  if (!stored) {
    return (
      <section className="space-y-2 border-t pt-4" aria-labelledby="market-settings-title">
        <h2 id="market-settings-title" className="text-section-title text-foreground">
          Markets
        </h2>
        <p className="text-body text-text-secondary" role={markets.error ? 'alert' : 'status'}>
          {markets.error ? markets.error.message : 'Loading markets.'}
        </p>
      </section>
    );
  }

  const limits = { markets: stored.limit, prompts: 0, paid: true };
  const saved = marketIds(stored.markets);
  const dirty = chosen.join() !== saved.join();
  const problem = marketProblem(chosen, limits);

  async function save() {
    if (!stored || busy || problem || chosen.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      await api<ProjectMarketsPayload>(
        '/project/markets',
        patchBody(chosen, stored.contextVersion),
        'PATCH',
      );
      await markets.reload();
      notify('success', 'Markets saved');
      onChanged?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save markets.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 border-t pt-4" aria-labelledby="market-settings-title">
      <h2 id="market-settings-title" className="text-section-title text-foreground">
        Markets
      </h2>
      <p className="text-body text-text-secondary">
        Each market is a country and a language. Changing markets starts a new comparison series.
      </p>
      <div className="onb-root">
        <OnboardingMarkets chosen={chosen} onChange={setChosen} limits={limits} suggested="" />
        {chosen.length > 1 && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Main market">
            <span className="text-sm">Main market:</span>
            {chosen.map((id, i) => (
              <Button
                key={id}
                type="button"
                size="sm"
                variant="outline"
                className="h-auto min-h-8 max-w-full whitespace-normal py-1 text-left aria-pressed:bg-surface-selected aria-pressed:text-accent-foreground"
                aria-pressed={i === 0}
                onClick={() => {
                  setChosen(withPrimary(chosen, id));
                }}
              >
                <MarketName id={id} />
              </Button>
            ))}
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="text-body text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {dirty && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setChosen(saved);
              setError(null);
            }}
          >
            Cancel
          </Button>
        )}
        <Button
          type="button"
          disabled={busy || !dirty || chosen.length === 0 || Boolean(problem)}
          onClick={() => void save()}
        >
          {busy ? 'Saving.' : 'Save markets'}
        </Button>
      </div>
    </section>
  );
}

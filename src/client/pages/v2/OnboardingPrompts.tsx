import { useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { countryName, flagEmoji, languageName, parseMarketId } from '../../../shared/markets';
import {
  newId,
  selectedCount,
  type Draft,
  type Limits,
  type MarketDraft,
} from './onboarding-model';

const INTENT_LABEL: Record<string, string> = {
  discovery: 'Discovery',
  comparison: 'Comparison',
  alternatives: 'Alternatives',
  problem: 'Problem',
  pricing: 'Pricing',
  custom: 'Yours',
};

function marketTitle(id: string) {
  const p = parseMarketId(id);
  return p ? `${countryName(p.country)} · ${languageName(p.language)}` : id;
}

export function OnboardingPrompts({
  draft,
  limits,
  planName,
  update,
  onRegenerate,
  onRetry,
  regenerating,
  retrying,
}: {
  draft: Draft;
  limits: Limits;
  planName: string;
  update: (change: (draft: Draft) => Draft) => void;
  onRegenerate: (marketId: string, promptId: string) => void;
  onRetry: (marketId: string) => void;
  /** Prompt ids being regenerated. */
  regenerating: ReadonlySet<string>;
  /** Market id being retried, if any. */
  retrying: string | null;
}) {
  const [active, setActive] = useState(draft.chosen[0] ?? '');
  const current = draft.chosen.includes(active) ? active : (draft.chosen[0] ?? '');
  const tabs = useRef<Record<string, HTMLButtonElement | null>>({});
  const total = selectedCount(draft);
  const over = total > limits.prompts;
  const market = draft.markets[current];

  function patch(id: string, change: (m: MarketDraft) => MarketDraft) {
    update((d) => {
      const m = d.markets[id];
      return m ? { ...d, markets: { ...d.markets, [id]: change(m) } } : d;
    });
  }

  function onTabKey(event: KeyboardEvent, index: number) {
    const last = draft.chosen.length - 1;
    const next =
      event.key === 'ArrowRight'
        ? index === last
          ? 0
          : index + 1
        : event.key === 'ArrowLeft'
          ? index === 0
            ? last
            : index - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : -1;
    if (next < 0) return;
    event.preventDefault();
    const id = draft.chosen[next] ?? current;
    setActive(id);
    tabs.current[id]?.focus();
  }

  return (
    <div className="onb-prompts">
      <div className="onb-limit" data-over={over || undefined} role={over ? 'alert' : undefined}>
        <strong>
          {total} of {limits.prompts} prompts selected
        </strong>
        <span>
          {over ? (
            <>
              {planName} scans up to {limits.prompts}. Unselect {total - limits.prompts} or{' '}
              <Link to="/pricing" className="underline">
                see plans
              </Link>
              .
            </>
          ) : (
            <>
              {planName} scans up to {limits.prompts} prompts. Unselected ones are dropped.
            </>
          )}
        </span>
      </div>

      {draft.chosen.length > 1 && (
        <div role="tablist" aria-label="Markets" className="onb-tabs">
          {draft.chosen.map((id, i) => {
            const count = draft.markets[id]?.prompts.filter((p) => p.selected).length ?? 0;
            const p = parseMarketId(id);
            return (
              <button
                key={id}
                ref={(el) => {
                  tabs.current[id] = el;
                }}
                type="button"
                role="tab"
                id={`onb-tab-${id}`}
                aria-selected={id === current}
                aria-controls="onb-panel"
                tabIndex={id === current ? 0 : -1}
                onClick={() => {
                  setActive(id);
                }}
                onKeyDown={(e) => {
                  onTabKey(e, i);
                }}
              >
                <span aria-hidden="true">{p ? flagEmoji(p.country) : ''}</span> {marketTitle(id)} (
                {count})
              </button>
            );
          })}
        </div>
      )}

      <div
        id="onb-panel"
        role={draft.chosen.length > 1 ? 'tabpanel' : undefined}
        aria-labelledby={draft.chosen.length > 1 ? `onb-tab-${current}` : undefined}
      >
        {draft.chosen.length === 1 && <h2 className="onb-h2">{marketTitle(current)}</h2>}
        {!market || (market.error && market.prompts.length === 0) ? (
          <div className="onb-error" role="alert">
            <p>
              {market?.error
                ? 'We could not write prompts for this market. Nothing was lost. You can try again or add your own below.'
                : 'No prompts yet for this market.'}
            </p>
            <Button
              type="button"
              variant="outline"
              disabled={retrying !== null}
              onClick={() => {
                onRetry(current);
              }}
            >
              {retrying === current ? 'Writing prompts…' : 'Try this market again'}
            </Button>
          </div>
        ) : market.prompts.length === 0 ? (
          <p className="onb-empty">No prompts left. Add your own below.</p>
        ) : null}

        <ul className="onb-prompt-list">
          {market?.prompts.map((p, index) => {
            const busy = regenerating.has(p.id);
            const lang = parseMarketId(current)?.language;
            const n = String(index + 1);
            return (
              <li key={p.id} className="onb-prompt" data-selected={p.selected || undefined}>
                <input
                  type="checkbox"
                  checked={p.selected}
                  aria-label={`Include prompt ${n}`}
                  onChange={(e) => {
                    patch(current, (m) => ({
                      ...m,
                      prompts: m.prompts.map((x) =>
                        x.id === p.id ? { ...x, selected: e.target.checked } : x,
                      ),
                    }));
                  }}
                />
                <div className="onb-prompt-body">
                  <span className="onb-tag">{INTENT_LABEL[p.intent] ?? p.intent}</span>
                  <textarea
                    aria-label={`Prompt ${n} text`}
                    lang={lang}
                    dir="auto"
                    rows={2}
                    maxLength={500}
                    value={p.text}
                    disabled={busy}
                    aria-invalid={p.selected && p.text.trim().length < 10 ? true : undefined}
                    onChange={(e) => {
                      patch(current, (m) => ({
                        ...m,
                        prompts: m.prompts.map((x) =>
                          x.id === p.id ? { ...x, text: e.target.value } : x,
                        ),
                      }));
                    }}
                  />
                </div>
                <div className="onb-prompt-actions">
                  {p.intent !== 'custom' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        onRegenerate(current, p.id);
                      }}
                      aria-label={`Write a new version of prompt ${n}`}
                      title="Write a new version"
                    >
                      <RefreshCw
                        aria-hidden="true"
                        className={busy ? 'size-4 animate-spin' : 'size-4'}
                      />
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      patch(current, (m) => ({
                        ...m,
                        prompts: m.prompts.filter((x) => x.id !== p.id),
                      }));
                    }}
                    aria-label={`Delete prompt ${n}`}
                    title="Delete"
                  >
                    <Trash2 aria-hidden="true" className="size-4" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>

        {current && (
          <AddPrompt
            language={parseMarketId(current)?.language}
            disabled={(market?.prompts.length ?? 0) >= 30}
            onAdd={(text) => {
              patch(current, (m) => ({
                ...m,
                prompts: [
                  ...m.prompts,
                  { id: newId(), text, intent: 'custom', selected: total < limits.prompts },
                ],
              }));
            }}
          />
        )}
      </div>
    </div>
  );
}

function AddPrompt({
  onAdd,
  disabled,
  language,
}: {
  onAdd: (text: string) => void;
  disabled: boolean;
  language: string | undefined;
}) {
  const [text, setText] = useState('');
  const valid = text.trim().length >= 10;
  function submit() {
    if (!valid) return;
    onAdd(text.trim());
    setText('');
  }
  return (
    <div className="onb-add">
      <label htmlFor="onb-add-input" className="onb-label">
        Add your own prompt
      </label>
      <div className="onb-add-row">
        <input
          id="onb-add-input"
          lang={language}
          dir="auto"
          maxLength={500}
          value={text}
          disabled={disabled}
          placeholder="A question a buyer would ask"
          onChange={(e) => {
            setText(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              submit();
            }
          }}
        />
        <Button type="button" variant="outline" disabled={!valid || disabled} onClick={submit}>
          <Plus aria-hidden="true" /> Add
        </Button>
      </div>
      <p className="onb-hint">
        At least 10 characters. Avoid your brand name so the check stays fair.
      </p>
    </div>
  );
}

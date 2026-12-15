import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { X } from 'lucide-react';
import { Input } from '../../components/ui/input';
import {
  countryName,
  flagEmoji,
  languageName,
  listMarkets,
  type Market,
} from '../../../shared/markets';
import { MAX_MARKETS, marketProblem, type Limits } from './onboarding-model';

interface Row {
  market: Market;
  country: string;
  language: string;
  native: string;
  haystack: string;
}

// Built once: about 300 country and language pairs.
const ROWS: Row[] = listMarkets()
  .map((market) => {
    const country = countryName(market.country);
    const language = languageName(market.language);
    const native = languageName(market.language, true);
    return {
      market,
      country,
      language,
      native,
      haystack:
        `${country} ${language} ${native} ${market.country} ${market.language}`.toLowerCase(),
    };
  })
  .sort(
    (a, b) =>
      Number(b.market.supported) - Number(a.market.supported) ||
      a.country.localeCompare(b.country) ||
      a.language.localeCompare(b.language),
  );

const PAGE = 40;

export function OnboardingMarkets({
  chosen,
  onChange,
  limits,
  suggested,
}: {
  chosen: string[];
  onChange: (next: string[]) => void;
  limits: Limits;
  /** Market id matching the site language. */
  suggested: string;
}) {
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const searchId = useId();
  const statusId = useId();
  const needle = query.trim().toLowerCase();
  const rows = useMemo(
    () =>
      needle ? ROWS.filter((r) => needle.split(/\s+/).every((w) => r.haystack.includes(w))) : ROWS,
    [needle],
  );
  const problem = marketProblem(chosen, limits);
  const over = chosen.length > limits.markets;

  function toggle(id: string) {
    if (chosen.includes(id)) onChange(chosen.filter((x) => x !== id));
    else if (chosen.length < MAX_MARKETS) onChange([...chosen, id]);
  }

  return (
    <div className="onb-markets">
      <div
        className="onb-limit"
        data-over={over || undefined}
        role={over ? 'alert' : undefined}
        id={statusId}
      >
        <strong>
          {chosen.length} of {limits.markets} market{limits.markets === 1 ? '' : 's'} used
        </strong>
        <span>
          {over ? (
            <>
              {problem}{' '}
              <Link to="/pricing" className="underline">
                See plans
              </Link>
            </>
          ) : (
            <>
              Your plan includes {limits.markets}. The first one is your main market.{' '}
              {chosen.length >= limits.markets && (
                <Link to="/pricing" className="underline">
                  Need more? See plans
                </Link>
              )}
            </>
          )}
        </span>
      </div>

      {chosen.length > 0 && (
        <ul className="onb-chips" aria-label="Your markets">
          {chosen.map((id, i) => {
            const row = ROWS.find((r) => r.market.id === id);
            if (!row) return null;
            return (
              <li key={id} className="onb-chip">
                <span aria-hidden="true">{flagEmoji(row.market.country)}</span>
                {row.country} · {row.language}
                {i === 0 && <em>main</em>}
                <button
                  type="button"
                  onClick={() => {
                    toggle(id);
                  }}
                  aria-label={`Remove ${row.country}, ${row.language}`}
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <label htmlFor={searchId} className="onb-label">
        Search countries and languages
      </label>
      <Input
        id={searchId}
        type="search"
        autoComplete="off"
        placeholder="Try Germany, Español or 日本語"
        value={query}
        aria-describedby={statusId}
        onChange={(e) => {
          setQuery(e.target.value);
          setShown(PAGE);
        }}
      />
      <p className="onb-hint" role="status" aria-live="polite">
        {rows.length === 0
          ? 'No match. Check the spelling or try the English name.'
          : `${String(rows.length)} market${rows.length === 1 ? '' : 's'}${needle ? ' found' : ''}. Available ones come first.`}
      </p>

      <ul className="onb-list" aria-label="Markets">
        {rows.slice(0, shown).map((r) => {
          const id = r.market.id;
          const checked = chosen.includes(id);
          const disabled = !r.market.supported || (!checked && chosen.length >= MAX_MARKETS);
          return (
            <li key={id}>
              <label
                className="onb-row"
                data-disabled={disabled || undefined}
                data-checked={checked || undefined}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  onChange={() => {
                    toggle(id);
                  }}
                  aria-describedby={statusId}
                />
                <span className="onb-flag" aria-hidden="true">
                  {flagEmoji(r.market.country)}
                </span>
                <span className="onb-row-text">
                  <span>{r.country}</span>
                  <span className="onb-row-sub">
                    {r.language}
                    {r.native.toLowerCase() !== r.language.toLowerCase() && ` · ${r.native}`}
                  </span>
                </span>
                {r.market.supported ? (
                  id === suggested && <span className="onb-tag">Matches your site</span>
                ) : (
                  <span className="onb-tag onb-tag-soon">Coming soon</span>
                )}
              </label>
            </li>
          );
        })}
      </ul>
      {rows.length > shown && (
        <button
          type="button"
          className="onb-more"
          onClick={() => {
            setShown(shown + PAGE);
          }}
        >
          Show more ({rows.length - shown} left)
        </button>
      )}
    </div>
  );
}

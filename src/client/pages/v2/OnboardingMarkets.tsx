import { useId } from 'react';
import { Link } from 'react-router';
import { Check, Plus, X } from 'lucide-react';
import { CountryFlag, MarketName } from '../../components/CountryFlag';
import { Combobox } from '../../components/ui/combobox';
import { countryName, languageName, listMarkets, type Market } from '../../../shared/markets';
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

const rowKey = (r: Row) => r.market.id;
const rowMatches = (r: Row, needle: string) =>
  needle.split(/\s+/).every((w) => r.haystack.includes(w));
const rowStatus = (count: number, needle: string) =>
  count === 0
    ? 'No match. Check the spelling or try the English name.'
    : `${String(count)} market${count === 1 ? '' : 's'}${needle ? ' found' : ''}. Available ones come first.`;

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
  const statusId = useId();
  const problem = marketProblem(chosen, limits);
  const over = chosen.length > limits.markets;
  const full = chosen.length >= MAX_MARKETS;
  const last = ROWS.find((r) => r.market.id === chosen.at(-1));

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
                <MarketName id={id} primary={i === 0} />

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

      <Combobox
        items={ROWS}
        itemKey={rowKey}
        matches={rowMatches}
        status={rowStatus}
        selected={(r) => chosen.includes(r.market.id)}
        disabled={(r) => !r.market.supported || (full && !chosen.includes(r.market.id))}
        onPick={(r) => {
          toggle(r.market.id);
        }}
        triggerClassName="onb-combo-trigger"
        trigger={
          last ? (
            <>
              <CountryFlag country={last.market.country} />
              <span className="truncate">{last.country}</span>
            </>
          ) : (
            <>
              <Plus aria-hidden="true" className="size-3.5" />
              <span>Add a market</span>
            </>
          )
        }
        triggerLabel={last ? `${last.country}: add or remove markets` : 'Add a market'}
        describedBy={statusId}
        searchLabel="Search countries and languages"
        listLabel="Markets"
        placeholder="Try Germany, Español or 日本語"
        renderItem={(r) => {
          const id = r.market.id;
          return (
            <>
              <span className="onb-flag">
                <CountryFlag country={r.market.country} />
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
              <Check
                aria-hidden="true"
                className="onb-combo-check size-4 shrink-0"
                data-on={chosen.includes(id) || undefined}
              />
            </>
          );
        }}
      />
    </div>
  );
}

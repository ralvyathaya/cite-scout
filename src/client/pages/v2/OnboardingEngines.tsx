import { useEffect, useState } from 'react';
import { EngineIcon } from '../../components/EngineIcon';
import { geoSurfaces, optionalGeoEngines, type GeoEngine } from '../../../shared/geo';
import { api } from './api';
import { chosenEngines, roundOverDaily, selectedCount, type Draft } from './onboarding-model';

/** What the Prompts step shows about engines. `edit` is the paid branch, the only one that saves. */
export type EngineChoice =
  | { mode: 'edit'; planEngines: readonly GeoEngine[]; dailyChecks: number }
  | { mode: 'locked'; engines: readonly GeoEngine[]; note: string };

interface Capabilities {
  engines: Partial<Record<GeoEngine, { available: boolean } | undefined>>;
}

export function OnboardingEngines({
  choice,
  draft,
  update,
}: {
  choice: EngineChoice;
  draft: Draft;
  update: (change: (draft: Draft) => Draft) => void;
}) {
  const editing = choice.mode === 'edit';
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  // Read only on this step and only for paid users, so trial and baseline make no extra request.
  useEffect(() => {
    if (!editing) return;
    let live = true;
    api<Capabilities>('/geo/capabilities').then(
      (value) => {
        if (live) setCapabilities(value);
      },
      () => {
        // Unknown availability: chosen engines stay, nothing new can be ticked.
      },
    );
    return () => {
      live = false;
    };
  }, [editing]);

  if (choice.mode === 'locked')
    return (
      <fieldset className="onb-fieldset onb-engines">
        <legend className="onb-label">AI engines</legend>
        {choice.engines.map((engine) => (
          <label key={engine} className="onb-engine">
            <input type="checkbox" checked disabled readOnly />
            <EngineIcon engine={engine} tile />
            <span>{geoSurfaces[engine].label}</span>
          </label>
        ))}
        <p className="onb-hint">{choice.note}</p>
      </fieldset>
    );

  const chosen = chosenEngines(draft, choice.planEngines);
  const rows = choice.planEngines.filter(
    (engine) =>
      !optionalGeoEngines.includes(engine) ||
      chosen.includes(engine) ||
      capabilities?.engines[engine]?.available,
  );
  const over = chosen.includes('claude_web_search')
    ? roundOverDaily(selectedCount(draft), chosen.length, choice.dailyChecks)
    : null;

  return (
    <fieldset className="onb-fieldset onb-engines">
      <legend className="onb-label">AI engines</legend>
      <p className="onb-hint">
        Every selected prompt is checked on each engine. Change this later in Settings.
      </p>
      {rows.map((engine) => {
        const checked = chosen.includes(engine);
        const capability = capabilities?.engines[engine];
        const optional = optionalGeoEngines.includes(engine);
        return (
          <label key={engine} className="onb-engine">
            <input
              type="checkbox"
              checked={checked}
              disabled={!checked && (!capability?.available || chosen.length >= 4)}
              onChange={(event) => {
                update((d) => {
                  const current = chosenEngines(d, choice.planEngines);
                  return {
                    ...d,
                    engines: event.target.checked
                      ? [...current, engine]
                      : current.filter((item) => item !== engine),
                  };
                });
              }}
            />
            <EngineIcon engine={engine} tile />
            <span>
              {geoSurfaces[engine].label}{' '}
              {(optional || (capability && !capability.available)) && (
                <span className="onb-engine-note">
                  {optional ? 'Optional' : 'Not available yet'}
                </span>
              )}
            </span>
          </label>
        );
      })}
      {chosen.length === 0 && <p className="onb-hint">Pick at least one engine.</p>}
      {over !== null && (
        <p className="onb-warning" role="status">
          With Claude, one round is {over} checks. Your plan allows {choice.dailyChecks} per day, so
          not every prompt runs on every engine each day. Remove Claude or select fewer prompts.
        </p>
      )}
    </fieldset>
  );
}

import { Plus, X } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { languageName } from '../../../shared/markets';
import type { ProfileDraft } from './onboarding-model';

/** What the AI understood. Brand name and competitors are saved; the rest only guides the prompts. */
export function OnboardingBrand({
  domain,
  profile,
  manual,
  synthetic,
  onChange,
}: {
  domain: string;
  profile: ProfileDraft;
  manual: boolean;
  synthetic: boolean;
  onChange: (next: ProfileDraft) => void;
}) {
  const set = (patch: Partial<ProfileDraft>) => {
    onChange({ ...profile, ...patch });
  };
  const understood: [string, string][] = manual
    ? []
    : [
        ['Category', profile.category],
        ['Audience', profile.audience],
        ['Offers', profile.offers.join(', ')],
        ['Site language', languageName(profile.siteLanguage)],
      ];

  return (
    <div className="onb-brand">
      <p className="onb-ai-note">
        {manual
          ? `Setting up ${domain} by hand. Add your brand and at least one competitor.`
          : synthetic
            ? 'Example result. No website or AI request was made.'
            : 'AI guess from your homepage. Please check it.'}
      </p>

      <label className="onb-label" htmlFor="onb-brand-name">
        Brand name
      </label>
      <Input
        id="onb-brand-name"
        maxLength={80}
        value={profile.brandName}
        onChange={(e) => {
          set({ brandName: e.target.value });
        }}
        autoComplete="organization"
      />
      {!manual && profile.brandEvidence && (
        <p className="onb-hint">Found on your site: “{profile.brandEvidence}”</p>
      )}

      {understood.length > 0 && (
        <dl className="onb-facts">
          {understood.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value || 'Not found'}</dd>
            </div>
          ))}
        </dl>
      )}

      <fieldset className="onb-fieldset">
        <legend className="onb-label">Competitors (1 to 3)</legend>
        {!manual && (
          <p className="onb-hint">
            Guessed from your homepage and not verified. Fix any that are wrong.
          </p>
        )}
        {profile.competitors.map((name, i) => (
          <div className="onb-add-row" key={i}>
            <Input
              aria-label={`Competitor ${String(i + 1)}`}
              maxLength={80}
              value={name}
              placeholder="Competitor name"
              onChange={(e) => {
                set({
                  competitors: profile.competitors.map((c, j) => (j === i ? e.target.value : c)),
                });
              }}
            />
            <Button
              type="button"
              variant="outline"
              aria-label={`Remove competitor ${String(i + 1)}`}
              disabled={profile.competitors.length <= 1}
              onClick={() => {
                set({ competitors: profile.competitors.filter((_, j) => j !== i) });
              }}
            >
              <X aria-hidden="true" />
            </Button>
          </div>
        ))}
        {profile.competitors.length < 3 && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              set({ competitors: [...profile.competitors, ''] });
            }}
          >
            <Plus aria-hidden="true" /> Add a competitor
          </Button>
        )}
      </fieldset>
    </div>
  );
}

import { Fragment } from 'react';
import { Plus, X } from 'lucide-react';
import { BrandAvatar } from '../../components/brand-icons';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { languageName } from '../../../shared/markets';
import { competitorReason, type ProfileDraft } from './onboarding-model';

// Competitor names that match a logo bundled with the app (brandMarks in brand-icons.tsx).
// Onboarding competitors have no website and no saved id yet, so BrandAvatar cannot fetch a
// remote logo; other names show its globe. shortcut: names only, upgrade when competitors
// get a website field (plan O2 option b).
const BUNDLED_MARKS: Record<string, string> = {
  otter: 'otter.ai',
  otterai: 'otter.ai',
  otterly: 'otterly.ai',
  otterlyai: 'otterly.ai',
  peec: 'peec.ai',
  peecai: 'peec.ai',
  promptwatch: 'promptwatch.com',
  promptwatchcom: 'promptwatch.com',
  ahrefs: 'ahrefs.com',
  ahrefscom: 'ahrefs.com',
};
const bundledMarkDomain = (name: string) =>
  BUNDLED_MARKS[name.toLowerCase().replace(/[^a-z0-9]/gu, '')] ?? null;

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
        {profile.competitors.map((name, i) => {
          const reason = manual ? null : competitorReason(profile, name);
          const reasonId = `onb-competitor-reason-${String(i)}`;
          return (
            <Fragment key={i}>
              <div className="onb-add-row">
                <BrandAvatar name={name} domain={bundledMarkDomain(name)} />
                <Input
                  aria-label={`Competitor ${String(i + 1)}`}
                  aria-describedby={reason ? reasonId : undefined}
                  maxLength={80}
                  value={name}
                  placeholder="Competitor name"
                  onChange={(e) => {
                    set({
                      competitors: profile.competitors.map((c, j) =>
                        j === i ? e.target.value : c,
                      ),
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
              {reason && (
                <p id={reasonId} className="onb-hint onb-reason">
                  Why: {reason}
                </p>
              )}
            </Fragment>
          );
        })}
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

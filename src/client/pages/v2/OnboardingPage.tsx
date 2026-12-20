import { useCallback, useEffect, useRef, useState, type SubmitEvent } from 'react';
import { Navigate, useNavigate, useOutletContext, useSearchParams } from 'react-router';
import { Check } from 'lucide-react';
import { AuthShell } from '../../components/AuthShell';
import { MarketName } from '../../components/CountryFlag';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { billingSelection, billingSelectionQuery } from '../../lib/billing-selection';
import { notify } from '../../lib/notify';
import { usePageTitle } from '../../use-page-title';
import { countryName, languageName, parseMarketId } from '../../../shared/markets';
import type { OnboardingPromptsSuggestion, RegeneratedPrompt } from '../../../shared/onboarding';
import type { V2ProjectPayload } from '../../../shared/v2';
import { geoTrialEngine, type GeoTrial } from '../../../shared/geo-trial';
import { defaultGeoEngines, geoSurfaces, type GeoSettings } from '../../../shared/geo';
import { publicPlans } from '../../../shared/plans';
import { ApiError, api } from './api';
import { fixtureMode } from './geo-fixture-mode';
import { trialRunPath, trialSummary, useTrialStatus } from './geo-trial';
import { saveGuide } from './workspace-guide';
import { OnboardingBrand } from './OnboardingBrand';
import { OnboardingMarkets } from './OnboardingMarkets';
import { OnboardingPrompts } from './OnboardingPrompts';
import { OnboardingEngines, type EngineChoice } from './OnboardingEngines';
import {
  READ_MARKET_ID,
  STEPS,
  applyPreselection,
  chosenEngines,
  clearDraft,
  emptyProfile,
  enginesToSave,
  limitsFor,
  loadDraft,
  marketProblem,
  marketsToFetch,
  newId,
  parseWebsite,
  profileProblem,
  projectBody,
  promptProblem,
  saveDraft,
  selectedCount,
  suggestedMarket,
  toMarketDraft,
  toProfile,
  type Draft,
  type StepIndex,
} from './onboarding-model';
import './onboarding.css';

interface Context {
  data: V2ProjectPayload;
  refreshProject: () => Promise<V2ProjectPayload | null>;
  signOut: () => Promise<void>;
  signingOut: boolean;
}

const TITLES = [
  'Which website should we check?',
  'Is this your business?',
  'Where do you want to be found?',
  'Review your prompts',
  'Ready to start',
];
const INTROS = [
  'We read your homepage and write the questions buyers ask AI assistants.',
  'Check what we understood. Fix anything that looks wrong.',
  'Pick the countries and languages you sell in.',
  'These are the questions we will ask AI assistants. Edit, remove or add your own.',
  'One last look before we save your project.',
];
const ART = [
  'See your brand through your buyers’ questions.',
  'Start with what we understood about you.',
  'Win in every market you sell in.',
  'Ask what your buyers ask.',
  'Your first answers are close.',
];

const pair = (id: string) => {
  const p = parseMarketId(id);
  return { country: p?.country ?? id.slice(0, 2), language: p?.language ?? id.slice(-2) };
};
const label = (id: string) => {
  const p = parseMarketId(id);
  return p ? `${countryName(p.country)} (${languageName(p.language)})` : id;
};

/** Stage text for a long AI call. The server does not stream, so stages follow elapsed time. */
function stageFor(seconds: number, markets: string[]) {
  const names = markets.map(label).join(', ');
  const list = ['Reading your homepage', 'Finding competitors', `Writing prompts for ${names}`];
  return { list, index: seconds < 6 ? 0 : seconds < 14 ? 1 : 2 };
}

function AiProgress({ markets, onCancel }: { markets: string[]; onCancel: () => void }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => {
      setSeconds((s) => s + 1);
    }, 1000);
    return () => {
      window.clearInterval(t);
    };
  }, []);
  const { list, index } = stageFor(seconds, markets);
  return (
    <div className="onb-progress" role="status" aria-live="polite">
      <ol>
        {list.map((text, i) => (
          <li key={text} data-state={i < index ? 'done' : i === index ? 'now' : 'next'}>
            <span aria-hidden="true">{i < index ? <Check className="size-3.5" /> : i + 1}</span>
            {i === index ? <span className="onb-shimmer">{text}</span> : text}
            {i === index && <span className="sr-only"> (in progress)</span>}
          </li>
        ))}
      </ol>
      <p className="onb-hint">
        {seconds}s. This usually takes 15 to 40 seconds. Stages are estimates; we cannot see inside
        the AI call.
      </p>
      <Button type="button" variant="outline" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  );
}

export function V2Onboarding() {
  const { data, refreshProject, signOut, signingOut } = useOutletContext<Context>();
  usePageTitle('Set up your project');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const reviewMode = params.get('review') === '1' && data.internalTestAccess;
  const selectedPlan = billingSelection(params);
  const baseline =
    !selectedPlan &&
    !reviewMode &&
    !data.internalTestAccess &&
    (data.canScan ? data.plan?.id === 'legacy_perplexity' : data.trial?.state === 'eligible');
  const trial = useTrialStatus(
    !selectedPlan &&
      !reviewMode &&
      !baseline &&
      !data.internalTestAccess &&
      !data.canScan &&
      !data.project &&
      !fixtureMode().requested,
  );
  const canStartTrial = trial.data?.state === 'eligible';
  const limits = limitsFor(data.plan);
  const planName = data.plan?.name ?? (baseline || canStartTrial ? 'Your trial' : null);
  // Only the paid branch of create() saves engines; every other case shows a locked list.
  const paidSetup =
    !selectedPlan && !baseline && data.canScan && data.plan && data.plan.id !== 'legacy_perplexity'
      ? data.plan
      : null;
  const pickedPlan =
    selectedPlan && !data.plan
      ? publicPlans.find((plan) => plan.id === selectedPlan.planId)
      : undefined;
  const engineChoice: EngineChoice | null = paidSetup
    ? { mode: 'edit', planEngines: paidSetup.engines, dailyChecks: paidSetup.dailyChecks }
    : baseline
      ? {
          mode: 'locked',
          engines: ['perplexity'],
          note: data.plan
            ? 'Your plan checks your prompts on Perplexity.'
            : 'Your guided pilot uses Perplexity and counts as your one free trial.',
        }
      : canStartTrial
        ? {
            mode: 'locked',
            engines: [geoTrialEngine],
            note: `Your trial uses ${geoSurfaces[geoTrialEngine].label}. Pick more engines after you choose a plan.`,
          }
        : pickedPlan
          ? {
              mode: 'locked',
              engines: defaultGeoEngines(pickedPlan.engines),
              note: `${pickedPlan.name} checks these engines once you subscribe. Change them later in Settings.`,
            }
          : null;

  const [draft, setDraftState] = useState<Draft>(() => loadDraft());
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<'website' | null>(null);
  const [busy, setBusy] = useState<null | { markets: string[] }>(null);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [regenerating, setRegenerating] = useState<ReadonlySet<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [destination, setDestination] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const creation = useRef<{ payload: string; id: string } | null>(null);
  const websiteInput = useRef<HTMLInputElement>(null);
  const step = draft.step;

  const update = useCallback((change: (d: Draft) => Draft) => {
    setDraftState((d) => {
      const next = change(d);
      saveDraft(next);
      return next;
    });
  }, []);
  const goTo = useCallback(
    (next: StepIndex) => {
      setError(null);
      update((d) => ({ ...d, step: next }));
    },
    [update],
  );

  // Move focus to the heading on each step, and scroll to the top.
  useEffect(() => {
    const h1 = document.getElementById('auth-title');
    h1?.setAttribute('tabindex', '-1');
    h1?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [step]);
  useEffect(() => () => abort.current?.abort(), []);

  function fail(reason: unknown) {
    if (reason instanceof DOMException && reason.name === 'AbortError')
      setError('Cancelled. Nothing was changed. You can try again.');
    else if (reason instanceof ApiError) setError(reason.message);
    else
      setError(
        reason instanceof Error ? reason.message : 'Something went wrong. Please try again.',
      );
  }

  /** One AI run for some markets. Returns the response, or null after showing the error. */
  async function suggest(ids: string[], domain = draft.domain) {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    try {
      return await api<OnboardingPromptsSuggestion>(
        '/onboarding/suggestions',
        {
          website: domain,
          requestId: newId(),
          markets: ids.map(pair),
          ...(reviewMode ? { review: true } : {}),
        },
        'POST',
        controller.signal,
      );
    } catch (reason) {
      fail(reason);
      return null;
    } finally {
      if (abort.current === controller) abort.current = null;
    }
  }

  function mergeSets(result: OnboardingPromptsSuggestion, ids: string[]) {
    update((d) => {
      const markets = { ...d.markets };
      for (const id of ids) {
        const set = result.markets.find((m) => m.marketId === id);
        markets[id] = set
          ? toMarketDraft(set)
          : { marketId: id, loaded: true, prompts: [], error: 'MARKET_MISSING' };
      }
      return { ...d, markets };
    });
  }

  async function readSite() {
    let domain: string;
    try {
      domain = parseWebsite(draft.website);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Enter a valid website address.');
      setFieldError('website');
      websiteInput.current?.focus();
      return;
    }
    setFieldError(null);
    setError(null);
    if (draft.profile && domain === draft.domain) {
      goTo(1);
      return;
    }
    const ids = [READ_MARKET_ID];
    setBusy({ markets: ids });
    const result = await suggest(ids, domain);
    setBusy(null);
    if (!result) return;
    const profile = toProfile(result.profile);
    update((d) => ({
      ...d,
      domain,
      manual: false,
      profile,
      synthetic: result.synthetic,
      chosen: [suggestedMarket(profile.siteLanguage)],
      markets: {},
      step: 1,
    }));
    mergeSets(result, ids);
  }

  function startManual() {
    try {
      const domain = parseWebsite(draft.website);
      setFieldError(null);
      setError(null);
      update((d) => ({
        ...d,
        domain,
        manual: true,
        profile: d.domain === domain && d.profile ? d.profile : emptyProfile(),
        chosen: d.chosen.length ? d.chosen : [READ_MARKET_ID],
        step: 1,
      }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Enter a valid website address.');
      setFieldError('website');
      websiteInput.current?.focus();
    }
  }

  async function toPrompts(forceManual = false) {
    const problem = marketProblem(draft.chosen, limits);
    if (problem) {
      setError(problem);
      return;
    }
    const manual = forceManual || draft.manual;
    const need = manual ? [] : marketsToFetch(draft);
    if (manual) {
      update((d) =>
        applyPreselection(
          {
            ...d,
            manual: true,
            markets: {
              ...d.markets,
              ...Object.fromEntries(
                d.chosen
                  .filter((id) => !d.markets[id])
                  .map((id) => [id, { marketId: id, loaded: true, prompts: [] }]),
              ),
            },
            step: 3,
          },
          limits.prompts,
        ),
      );
      setError(null);
      return;
    }
    if (need.length > 0) {
      setError(null);
      setBusy({ markets: need });
      const result = await suggest(need);
      setBusy(null);
      if (!result) return;
      mergeSets(result, need);
    }
    setError(null);
    update((d) => applyPreselection({ ...d, step: 3 }, limits.prompts));
  }

  async function retryMarket(id: string) {
    setRetrying(id);
    setError(null);
    const result = await suggest([id]);
    setRetrying(null);
    if (!result) return;
    mergeSets(result, [id]);
    update((d) => applyPreselection(d, limits.prompts));
  }

  async function regenerate(marketId: string, promptId: string) {
    const market = draft.markets[marketId];
    const prompt = market?.prompts.find((p) => p.id === promptId);
    if (!market || !prompt) return;
    setError(null);
    setRegenerating((s) => new Set(s).add(promptId));
    try {
      const result = await api<RegeneratedPrompt>('/onboarding/prompts/regenerate', {
        website: draft.domain,
        requestId: newId(),
        market: pair(marketId),
        ...(prompt.intent !== 'custom' ? { intent: prompt.intent } : {}),
        avoid: market.prompts
          .map((p) => p.text.trim())
          .filter(Boolean)
          .slice(0, 30),
      });
      update((d) => {
        const m = d.markets[marketId];
        if (!m) return d;
        return {
          ...d,
          markets: {
            ...d.markets,
            [marketId]: {
              ...m,
              prompts: m.prompts.map((p) =>
                p.id === promptId
                  ? { ...p, text: result.prompt.text, intent: result.prompt.intent }
                  : p,
              ),
            },
          },
        };
      });
    } catch (reason) {
      fail(reason);
    } finally {
      setRegenerating((s) => {
        const next = new Set(s);
        next.delete(promptId);
        return next;
      });
    }
  }

  async function create(startTrial = canStartTrial) {
    if (reviewMode) {
      clearDraft();
      void navigate('/app/overview');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload = JSON.stringify(projectBody(draft, ''));
      if (creation.current?.payload !== payload) creation.current = { payload, id: newId() };
      const created = await api<{ projectId: string }>(
        '/project',
        projectBody(draft, creation.current.id),
      );
      if (!baseline && created.projectId)
        saveGuide(created.projectId, { completed: 1, display: 'minimized' });
      let next = selectedPlan ? `/app/billing${billingSelectionQuery(params)}` : '/app/overview';
      if (baseline) {
        next = '/app/questions';
        try {
          const result = await api<{ runId: string }>('/scans', {
            mode: data.canScan ? 'today' : 'baseline',
          });
          sessionStorage.setItem('citescout-run', result.runId);
          next = `/app/questions?run=${result.runId}`;
        } catch (reason) {
          notify(
            'error',
            'Project saved, but the check could not start',
            reason instanceof Error ? reason.message : 'Try again from Prompts.',
          );
        }
      } else if (startTrial) {
        try {
          const started = await api<GeoTrial>('/geo/trial/start', {});
          next = trialRunPath(started.baselineRunId);
        } catch (reason) {
          notify(
            'error',
            'Workspace saved. Trial did not start.',
            reason instanceof Error ? reason.message : 'You can try again from Overview.',
          );
        }
      } else if (!selectedPlan && data.canScan && data.plan?.id !== 'legacy_perplexity') {
        next = '/app/settings#monitoring';
        // The default choice sends nothing, so first-run Settings behaves as before.
        const engines = paidSetup ? enginesToSave(draft, paidSetup.engines) : null;
        if (engines) {
          try {
            const current = await api<GeoSettings>('/geo/settings');
            await api(
              '/geo/settings',
              {
                engines,
                dailyEnabled: false,
                languageCode: current.languageCode,
                locationCode: current.locationCode,
                device: current.device,
              },
              'PUT',
            );
          } catch (reason) {
            notify(
              'error',
              'Project saved. Your engine choice was not saved.',
              reason instanceof Error ? reason.message : 'Pick your engines in Settings.',
            );
          }
        }
      }
      setDestination(next);
      clearDraft();
      if (!(await refreshProject())?.project)
        throw new Error('Your project was saved. Try opening the workspace again.');
      await navigate(next, { replace: true });
    } catch (reason) {
      fail(reason);
    } finally {
      setSaving(false);
    }
  }

  function onSubmit(event: SubmitEvent) {
    event.preventDefault();
    if (busy || saving || retrying) return;
    setError(null);
    if (step === 0) void readSite();
    else if (step === 1) {
      const problem = draft.profile ? profileProblem(draft.profile) : 'Read your website first.';
      if (problem) setError(problem);
      else goTo(2);
    } else if (step === 2) void toPrompts();
    else if (step === 3) {
      const problem =
        promptProblem(draft, limits) ??
        (paidSetup && chosenEngines(draft, paidSetup.engines).length === 0
          ? 'Pick at least one AI engine.'
          : null);
      if (problem) setError(problem);
      else goTo(4);
    } else void create();
  }

  if (params.get('review') === '1' && !reviewMode)
    return <Navigate to={data.project ? '/app/overview' : '/app/onboarding'} replace />;
  if (data.project && !reviewMode && !saving && !destination)
    return (
      <Navigate
        to={selectedPlan ? `/app/billing${billingSelectionQuery(params)}` : '/app/overview'}
        replace
      />
    );

  const total = selectedCount(draft);
  const nextLabel = [
    'Read my website',
    'Looks right',
    'Write my prompts',
    'Review and finish',
    reviewMode
      ? 'Finish review'
      : baseline
        ? 'Save and run my first check'
        : canStartTrial
          ? 'Create workspace & start trial'
          : 'Create my project',
  ][step];

  return (
    <AuthShell
      artText={ART[step]}
      title={TITLES[step]}
      intro={INTROS[step]}
      footer={
        <p className="auth-legal onb-footer">
          <a href={`mailto:${data.supportEmail}`}>Get help</a>
          {!reviewMode && (
            <>
              {' · '}
              <button
                type="button"
                className="onb-link"
                disabled={signingOut || saving}
                onClick={() => {
                  clearDraft();
                  void signOut();
                }}
              >
                Sign out
              </button>
            </>
          )}
        </p>
      }
    >
      <div className="onb-root">
        <ol className="onb-steps" aria-label="Setup steps">
          {STEPS.map((name, i) => (
            <li
              key={name}
              aria-current={i === step ? 'step' : undefined}
              data-done={i < step || undefined}
            >
              <span aria-hidden="true">{i < step ? <Check className="size-3" /> : i + 1}</span>
              <span className={i === step ? '' : 'onb-step-name'}>
                {name}
                {i < step && <span className="sr-only"> (done)</span>}
              </span>
            </li>
          ))}
        </ol>

        {reviewMode && (
          <p className="onb-hint">Staging review. Your existing project stays unchanged.</p>
        )}

        <form onSubmit={onSubmit} noValidate aria-busy={busy !== null || saving}>
          {step === 0 && (
            <div className="onb-field">
              <label className="onb-label" htmlFor="onb-website">
                Website address
              </label>
              <Input
                id="onb-website"
                ref={websiteInput}
                autoFocus={false}
                inputMode="url"
                autoComplete="url"
                maxLength={253}
                placeholder="yourwebsite.com"
                disabled={busy !== null}
                value={draft.website}
                aria-invalid={fieldError === 'website' || undefined}
                aria-describedby={`onb-website-help${fieldError ? ' onb-error' : ''}`}
                onChange={(e) => {
                  setError(null);
                  setFieldError(null);
                  update((d) => ({ ...d, website: e.target.value }));
                }}
              />
              <p id="onb-website-help" className="onb-hint">
                We read your public homepage and a few linked pages, then send a short excerpt to
                OpenAI to draft your setup. Nothing is saved until the last step.
              </p>
            </div>
          )}

          {step === 1 && draft.profile && (
            <OnboardingBrand
              domain={draft.domain}
              profile={draft.profile}
              manual={draft.manual}
              synthetic={draft.synthetic}
              onChange={(profile) => {
                update((d) => ({ ...d, profile }));
              }}
            />
          )}

          {step === 2 && (
            <OnboardingMarkets
              chosen={draft.chosen}
              limits={limits}
              suggested={suggestedMarket(draft.profile?.siteLanguage ?? 'en')}
              onChange={(chosen) => {
                update((d) => ({ ...d, chosen }));
              }}
            />
          )}

          {step === 3 && (
            <OnboardingPrompts
              draft={draft}
              limits={limits}
              planName={planName}
              update={update}
              onRegenerate={(m, p) => void regenerate(m, p)}
              onRetry={(m) => void retryMarket(m)}
              regenerating={regenerating}
              retrying={retrying}
            />
          )}
          {step === 3 && engineChoice && (
            <OnboardingEngines choice={engineChoice} draft={draft} update={update} />
          )}

          {step === 4 && draft.profile && (
            <div className="onb-summary">
              <dl className="onb-facts">
                <div>
                  <dt>Website</dt>
                  <dd>{draft.domain}</dd>
                </div>
                <div>
                  <dt>Brand</dt>
                  <dd>{draft.profile.brandName}</dd>
                </div>
                <div>
                  <dt>Competitors</dt>
                  <dd>{draft.profile.competitors.join(', ')}</dd>
                </div>
                <div>
                  <dt>Markets</dt>
                  <dd>
                    <ul className="onb-summary-markets">
                      {draft.chosen.map((id, i) => (
                        <li key={id}>
                          <MarketName id={id} primary={i === 0} />
                        </li>
                      ))}
                    </ul>
                  </dd>
                </div>
                <div>
                  <dt>Prompts</dt>
                  <dd>{total} selected</dd>
                </div>
              </dl>
              <p className="onb-hint">
                {reviewMode
                  ? 'Finish the review. Nothing is saved and no check runs.'
                  : baseline
                    ? data.canScan
                      ? 'We save your project and start your first check. Follow its progress on the Prompts page.'
                      : 'Your 14-day Perplexity pilot starts with this check. This is your one free trial. Follow its progress on the Prompts page.'
                    : canStartTrial
                      ? trialSummary
                      : 'We save your project. Then your dashboard shows what to do next: run your first check.'}
              </p>
            </div>
          )}

          {busy && <AiProgress markets={busy.markets} onCancel={() => abort.current?.abort()} />}

          {error && (
            <div id="onb-error" className="onb-error" role="alert">
              <p>{error}</p>
              {step === 0 && !busy && (
                <Button type="button" variant="outline" onClick={startManual}>
                  Set up without AI
                </Button>
              )}
              {step === 2 && !busy && !draft.manual && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    void toPrompts(true);
                  }}
                >
                  Continue without AI prompts
                </Button>
              )}
            </div>
          )}

          <div className="onb-actions">
            {step > 0 && (
              <Button
                type="button"
                variant="outline"
                disabled={busy !== null || saving}
                onClick={() => {
                  goTo((step - 1) as StepIndex);
                }}
              >
                Back
              </Button>
            )}
            {step === 0 && !busy && (
              <Button type="button" variant="outline" onClick={startManual}>
                Set up without AI
              </Button>
            )}
            {step === 4 && canStartTrial && !destination && (
              <Button
                type="button"
                variant="ghost"
                disabled={saving}
                onClick={() => void create(false)}
              >
                Save for later
              </Button>
            )}
            <Button type="submit" disabled={busy !== null || saving || retrying !== null}>
              {busy ? 'Working…' : saving ? 'Saving…' : nextLabel}
            </Button>
          </div>
        </form>
      </div>
    </AuthShell>
  );
}

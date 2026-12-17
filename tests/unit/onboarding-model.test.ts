import { describe, expect, it } from 'vitest';
import { defaultGeoEngines } from '../../src/shared/geo';
import { publicPlans } from '../../src/shared/plans';
import {
  applyPreselection,
  chosenEngines,
  competitorReason,
  emptyDraft,
  enginesToSave,
  roundOverDaily,
  limitsFor,
  marketProblem,
  marketsToFetch,
  parseWebsite,
  preselectCount,
  projectBody,
  promptProblem,
  suggestedMarket,
  toProfile,
  type Draft,
} from '../../src/client/pages/v2/onboarding-model';

describe('suggestedMarket', () => {
  it('keeps the US market for English sites and picks a market in the site language otherwise', () => {
    expect(suggestedMarket('en')).toBe('US-en');
    expect(suggestedMarket('de')).toBe('DE-de');
    expect(suggestedMarket('xx')).toBe('US-en');
  });
});

const prompts = (n: number, selected = false) =>
  Array.from({ length: n }, (_, i) => ({
    id: `p${String(i)}`,
    text: `Which tool is best for case number ${String(i)} today?`,
    intent: 'discovery' as const,
    selected,
  }));

function draft(chosen: string[], count = 10): Draft {
  return {
    ...emptyDraft(),
    domain: 'example.com',
    profile: {
      brandName: 'Acme',
      brandEvidence: '',
      category: 'x',
      audience: 'y',
      offers: [],
      siteLanguage: 'en',
      competitors: ['Rival'],
    },
    chosen,
    markets: Object.fromEntries(
      chosen.map((id) => [id, { marketId: id, loaded: true, prompts: prompts(count) }]),
    ),
  };
}

describe('onboarding model', () => {
  it('accepts normal website input and rejects unsafe input', () => {
    expect(parseWebsite('https://www.Example.com/path')).toBe('example.com');
    expect(parseWebsite('shop.example.co.uk')).toBe('shop.example.co.uk');
    for (const bad of [
      '',
      'localhost',
      'http://user:pw@example.com',
      'example.com:8080',
      '1.2.3.4',
      'not a site',
    ])
      expect(() => parseWebsite(bad)).toThrow();
  });

  it('maps plans to limits', () => {
    expect(limitsFor(null)).toEqual({ markets: 1, prompts: 3, paid: false });
    expect(limitsFor({ id: 'growth', promptLimit: 15 })).toEqual({
      markets: 2,
      prompts: 15,
      paid: true,
    });
  });

  it('blocks too many markets and explains the overage', () => {
    const limits = limitsFor({ id: 'starter', promptLimit: 5 });
    expect(marketProblem([], limits)).toMatch(/at least one/);
    expect(marketProblem(['US-en'], limits)).toBeNull();
    expect(marketProblem(['US-en', 'DE-de'], limits)).toMatch(/includes 1 market.*Remove 1/);
  });

  it('splits the plan prompt limit across markets, at least 3 each', () => {
    expect(preselectCount(5, 1)).toBe(5);
    expect(preselectCount(15, 2)).toBe(7);
    expect(preselectCount(5, 2)).toBe(3);
    const next = applyPreselection(draft(['US-en', 'DE-de']), 15);
    expect(next.markets['US-en']?.prompts.filter((p) => p.selected)).toHaveLength(7);
  });

  it('only fetches markets the server has not answered', () => {
    const d = draft(['US-en', 'DE-de']);
    d.markets['DE-de'] = { marketId: 'DE-de', loaded: false, prompts: [] };
    expect(marketsToFetch(d)).toEqual(['DE-de']);
    d.markets['DE-de'] = { marketId: 'DE-de', loaded: true, prompts: [], error: 'X' };
    expect(marketsToFetch(d)).toEqual([]);
  });

  it('checks the prompt selection against the plan', () => {
    const paid = limitsFor({ id: 'starter', promptLimit: 5 });
    const d = applyPreselection(draft(['US-en']), 5);
    expect(promptProblem(d, paid)).toBeNull();
    const few = draft(['US-en']);
    expect(promptProblem(few, paid)).toMatch(/at least 3/);
    const dup = applyPreselection(draft(['US-en']), 5);
    const list = dup.markets['US-en']?.prompts ?? [];
    dup.markets['US-en'] = {
      marketId: 'US-en',
      loaded: true,
      prompts: list.map((p, i) => (i === 1 ? { ...p, text: list[0]?.text ?? '' } : p)),
    };
    expect(promptProblem(dup, paid)).toMatch(/same/);
    const trial = limitsFor(null);
    expect(promptProblem(applyPreselection(draft(['US-en']), 3), trial)).toBeNull();
  });

  it('builds the project body with the main market first and market-tagged prompts', () => {
    const d = applyPreselection(draft(['DE-de', 'US-en']), 10);
    const body = projectBody(d, 'key-12345');
    expect(body.markets).toEqual([
      { country: 'DE', language: 'de', primary: true },
      { country: 'US', language: 'en' },
    ]);
    expect(body.prompts).toHaveLength(10);
    expect(body.prompts[0]).toMatchObject({ country: 'DE', language: 'de', source: 'ai' });
    expect(body.prompts.filter((p) => p.country === 'US')).toHaveLength(5);
    expect(body.canonicalDomain).toBe('example.com');
  });

  it('keeps the AI reason per competitor name and drops it once the name is edited', () => {
    const profile = toProfile({
      brandName: 'Acme',
      brandEvidence: '',
      category: 'x',
      audience: 'y',
      offers: [],
      siteLanguage: 'en',
      tone: 'plain',
      competitors: [{ name: ' Rival ', reason: 'Sells the same tool.' }],
    });
    expect(profile.competitors).toEqual([' Rival ']);
    expect(competitorReason(profile, profile.competitors[0] ?? '')).toBe('Sells the same tool.');
    expect(competitorReason(profile, 'Rival Inc')).toBeNull();
    expect(competitorReason(profile, '')).toBeNull();
    expect(competitorReason(profile, 'constructor')).toBeNull();
    // A draft saved before reasons existed has no field and shows no hint.
    const old = draft(['US-en']).profile;
    expect(old && competitorReason(old, 'Rival')).toBeNull();
    // The reason is never sent with the project.
    const body = projectBody({ ...draft(['US-en']), profile }, 'key-12345');
    expect(body.competitors).toEqual([{ name: 'Rival', canonicalDomain: null }]);
  });

  it('saves engines only when the choice differs from the plan default', () => {
    const plan = publicPlans[0].engines;
    const base = draft(['US-en']);
    expect(chosenEngines(base, plan)).toEqual(['perplexity', 'openai_web_search', 'google_aio']);
    expect(enginesToSave(base, plan)).toBeNull();
    // Same engines in another order is still the default.
    expect(
      enginesToSave({ ...base, engines: ['google_aio', 'perplexity', 'openai_web_search'] }, plan),
    ).toBeNull();
    expect(enginesToSave({ ...base, engines: ['perplexity'] }, plan)).toEqual(['perplexity']);
    expect(
      enginesToSave({ ...base, engines: [...defaultGeoEngines(plan), 'claude_web_search'] }, plan),
    ).toContain('claude_web_search');
    // Engines outside the plan never reach the save; an empty pick saves nothing.
    expect(chosenEngines({ ...base, engines: ['chatgpt_search', 'perplexity'] }, plan)).toEqual([
      'perplexity',
    ]);
    expect(enginesToSave({ ...base, engines: [] }, plan)).toBeNull();
  });

  it('flags a round larger than the daily checks', () => {
    // Starter: 5 prompts x 4 engines = 20 > 15; 3 engines fit exactly.
    expect(roundOverDaily(5, 4, 15)).toBe(20);
    expect(roundOverDaily(5, 3, 15)).toBeNull();
    expect(roundOverDaily(3, 4, 15)).toBeNull();
  });
});

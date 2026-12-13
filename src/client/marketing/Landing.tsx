import { ArrowRight, Play } from 'lucide-react';
import { Link } from 'react-router';
import { usePageTitle } from '@/client/use-page-title';
import { trialSignupPath, usePublicConfig } from '@/client/lib/public-config';
import { brand } from '@/shared/brand';
import { publicPlans } from '@/shared/plans';
import { Footer, Header } from './Navigation';
import {
  AnswerExcerpt,
  EngineStrip,
  ProductPreview,
  BrandComparison,
  WorkTimeline,
} from './ProductPreview';

function Actions() {
  const trialAvailable = usePublicConfig()?.geoTrialAvailable === true;
  const demo = (
    <Link to="/demo">
      <Play size={15} fill="currentColor" aria-hidden /> Explore the demo
    </Link>
  );
  return (
    <div className="landing-actions">
      {trialAvailable ? (
        <>
          <Link to={trialSignupPath}>
            Start free trial <ArrowRight size={16} aria-hidden />
          </Link>
          {demo}
        </>
      ) : (
        <>
          {demo}
          <Link to="/login?mode=signup">
            Get started <ArrowRight size={16} aria-hidden />
          </Link>
        </>
      )}
    </div>
  );
}

function Showcase() {
  const features = [
    {
      title: 'Where do competitors show up more often?',
      text: 'Compare mentions across the same buyer questions. In this example, CedarFlow leads on Perplexity, while Trailkit appears more often in Google AI Overviews.',
      visual: <BrandComparison />,
    },
    {
      title: 'Trace a claim back to its source.',
      text: 'Read the original answer alongside the pages it cites. Select [1] to see which guide Perplexity used in this example.',
      visual: <AnswerExcerpt />,
    },
    {
      title: 'Know what to work on next.',
      text: 'Review a suggested fix, record the change you made, then compare the next answer. A new mention alone can’t tell you what caused it.',
      visual: <WorkTimeline />,
    },
  ];
  return (
    <section aria-label="Product examples" className="landing-showcase">
      {features.map(({ title, text, visual }) => (
        <article key={title}>
          <div>
            <h2>{title}</h2>
            <p>{text}</p>
          </div>
          <figure className="blue-field">
            <figcaption>CedarFlow · Sample data</figcaption>
            {visual}
          </figure>
        </article>
      ))}
    </section>
  );
}

function Workflow() {
  return (
    <section id="how-it-works" className="landing-section">
      <h2>How it works</h2>
      <ol className="landing-columns">
        <li>
          <h3>Track</h3>
          <p>Add your brand, competitors, and the questions buyers ask when comparing products.</p>
        </li>
        <li>
          <h3>Inspect</h3>
          <p>Check the answer, its citations, and the other sources returned by each engine.</p>
        </li>
        <li>
          <h3>Improve</h3>
          <p>
            Choose a task from your playbook and check the same questions after you make a change.
          </p>
        </li>
      </ol>
      <p className="landing-note">
        Answers can vary between checks. Results from an engine’s API may differ from its chat app.
      </p>
    </section>
  );
}

function PlanPreview() {
  return (
    <section aria-labelledby="plan-preview" className="landing-section">
      <div className="landing-plan-heading">
        <h2 id="plan-preview">Plans in preview</h2>
        <Link to="/pricing">
          View plans <ArrowRight size={16} />
        </Link>
      </div>
      <ul className="landing-columns">
        {publicPlans.map((plan) => (
          <li key={plan.id}>
            <h3>{plan.name}</h3>
            <p>
              <strong>${plan.monthlyPriceUsd}</strong> USD / month
            </p>
            <p>
              {plan.promptLimit} active prompts · {plan.dailyChecks} checks per day
            </p>
          </li>
        ))}
      </ul>
      <p className="landing-note">
        Purchases aren’t available yet. Prices exclude applicable taxes.
      </p>
    </section>
  );
}

export default function Landing() {
  usePageTitle('AI visibility and citation tracking');
  return (
    <>
      <Header overHero />
      <main id="main" className="landing">
        <section className="landing-hero blue-field" aria-labelledby="hero-title">
          <div className="landing-copy">
            <h1 id="hero-title">
              {brand.tagline} <span>Discover which sources it cites.</span>
            </h1>
            <p>{brand.description}</p>
            <Actions />
          </div>
          <ProductPreview />
        </section>
        <div className="site-width">
          <EngineStrip />
          <Showcase />
          <Workflow />
          <PlanPreview />
          <section className="landing-closing blue-field" aria-label="Get started">
            <img src="/brand/logo-white.svg" alt="" width="44" height="48" />
            <h2>What does AI say about your brand?</h2>
            <Actions />
          </section>
        </div>
      </main>
      <Footer />
    </>
  );
}

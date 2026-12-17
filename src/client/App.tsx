import { ArrowRight, ChevronDown } from 'lucide-react';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { Link, Route, Routes } from 'react-router';
import { Badge } from '@/client/components/ui/badge';
import { Button } from '@/client/components/ui/button';
import { Card, CardContent } from '@/client/components/ui/card';
import { publicPlans } from '@/shared/plans';
import { PricingPlans } from '@/client/components/PricingPlans';
import { PlanComparisonTable } from '@/client/components/PlanComparisonTable';
import { Header, Footer } from '@/client/marketing/Navigation';
import { ErrorBoundary } from '@/client/ErrorBoundary';
import { OfflineBanner } from '@/client/OfflineBanner';
import { Login } from '@/client/pages/Login';
import { usePageMeta } from '@/client/use-page-title';
import { trialSignupPath, usePublicConfig } from '@/client/lib/public-config';
import { PublicConfigProvider } from '@/client/lib/PublicConfigProvider';

const Landing = lazy(() => import('@/client/marketing/Landing'));
const WorkspaceRoutes = lazy(() => import('@/client/pages/v2/WorkspaceRoutes'));

function ExampleEvidence() {
  return (
    <Card className="min-w-0 gap-0 overflow-hidden py-0 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-5 py-3">
        <span className="text-sm font-semibold">Example: CedarFlow</span>
        <Badge variant="secondary" className="font-normal">
          Sample data
        </Badge>
      </div>
      <CardContent className="space-y-6 p-5 sm:p-6">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Buyer question
          </p>
          <h2 className="mt-2 text-lg font-semibold tracking-tight">
            Which customer onboarding tools work for a small B2B SaaS team?
          </h2>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-md border p-4">
            <p className="text-xs font-semibold text-muted-foreground">Baseline · example answer</p>
            <time
              dateTime="2026-10-01T12:00:00Z"
              className="mt-1 block text-xs text-muted-foreground"
            >
              1 Oct 2026 · 12:00 UTC · Perplexity (illustrative)
            </time>
            <blockquote className="mt-3 text-sm leading-relaxed">
              “Trailkit offers in-app checklists for small teams. Compare its setup requirements
              with your onboarding workflow. [1]”
            </blockquote>
            <p className="mt-4 text-xs">CedarFlow: not matched · Trailkit: matched</p>
          </div>
          <div className="rounded-md border border-primary/30 bg-muted/20 p-4">
            <p className="text-xs font-semibold text-muted-foreground">
              Follow-up · example answer
            </p>
            <time
              dateTime="2026-10-08T12:00:00Z"
              className="mt-1 block text-xs text-muted-foreground"
            >
              8 Oct 2026 · 12:00 UTC · Perplexity (illustrative)
            </time>
            <blockquote className="mt-3 text-sm leading-relaxed">
              “CedarFlow offers onboarding checklists. Trailkit includes guided product tours.
              Compare both against your setup needs. [1]”
            </blockquote>
            <p className="mt-4 text-xs">CedarFlow: matched · Trailkit: matched</p>
          </div>
        </div>
        <div className="rounded-md bg-muted/50 p-4">
          <p className="text-sm font-semibold">Brand match appeared: CedarFlow</p>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Read both answers to interpret the difference. A mention does not establish a
            recommendation or explain why the answer changed.
          </p>
        </div>
        <div className="border-t pt-4 text-sm">
          <h3 className="font-semibold">Sources in this example</h3>
          <ul className="mt-3 space-y-2 break-words text-muted-foreground">
            <li>
              <span className="font-medium text-foreground">[1] Cited in answer:</span>{' '}
              onboarding-guide.example/tools
            </li>
            <li>
              <span className="font-medium text-foreground">Returned only:</span>{' '}
              product-notes.example/onboarding
            </li>
          </ul>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            A source is labeled cited only when the answer links to it. Other sources may be listed
            alongside the answer without being cited. All companies, answers and source addresses in
            this example are fictional.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

function PilotOffer({ trialAvailable }: { trialAvailable: boolean }) {
  if (trialAvailable)
    return (
      <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">
        <p>
          Check three buyer questions in ChatGPT Search with a follow-up about 72 hours after the
          first checks finish. No card required. You can keep reading your saved results after the
          trial ends.
        </p>
        <Button asChild>
          <Link to={trialSignupPath}>
            Start free trial <ArrowRight className="size-4" aria-hidden />
          </Link>
        </Button>
      </div>
    );
  return (
    <div className="space-y-2 text-xs leading-relaxed text-muted-foreground">
      <p>
        Try 3 buyer questions with an initial check and one follow-up. New monitoring plans start at
        ${publicPlans[0].monthlyPriceUsd}/month and are being prepared for public availability.
      </p>
      <p>
        The follow-up is scheduled 72 hours after the initial checks end. No card required.
        Availability and usage limits can delay checks; you can review their status in Settings.
      </p>
      <p>
        We can help you start the pilot.{' '}
        <a href="mailto:support@cite-scout.com" className="underline underline-offset-4">
          Contact us to join
        </a>
        .
      </p>
    </div>
  );
}

function Demo() {
  usePageMeta({
    title: 'Example',
    description:
      'Follow a fictional company from an AI answer to a suggested task and a follow-up check. Sample data only.',
  });
  return (
    <>
      <Header />
      <main id="main" className="mx-auto max-w-5xl space-y-8 px-4 py-10 sm:px-6 lg:py-14">
        <div className="max-w-3xl">
          <Badge variant="outline" className="mb-4 bg-card text-primary">
            AI visibility · Example workflow
          </Badge>
          <h1 className="font-display text-3xl leading-tight sm:text-4xl">
            Follow the evidence. Decide what to do next.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
            Follow a buyer question for the fictional company CedarFlow from an AI answer to a
            suggested task and follow-up. All answers, tasks and dates are examples. This demo does
            not run checks or show customer results.
          </p>
        </div>
        <nav aria-label="Example workflow" className="flex flex-wrap gap-2 text-sm">
          {(
            [
              ['example-evidence', '1. Prompt & answers'],
              ['example-diagnosis', '2. Diagnosis'],
              ['example-tasks', '3. Action playbook'],
              ['example-comparison', '4. Re-measurement'],
            ] as const
          ).map(([id, label]) => (
            <a
              key={id}
              href={`#${id}`}
              className="rounded-md border bg-card px-3 py-2 text-muted-foreground hover:border-primary hover:text-primary"
            >
              {label}
            </a>
          ))}
        </nav>
        <section
          id="example-evidence"
          className="scroll-mt-24"
          aria-label="Prompt and original answers"
        >
          <ExampleEvidence />
        </section>
        <section
          id="example-diagnosis"
          className="scroll-mt-24 rounded-xl border bg-card p-5 shadow-sm sm:p-6"
          aria-labelledby="example-diagnosis-heading"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="example-diagnosis-heading" className="text-xl font-semibold tracking-tight">
              Review the diagnosis
            </h2>
            <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-800">
              Needs review
            </Badge>
          </div>
          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Hypothesis · Evidence problem
              </p>
              <p className="mt-2 text-sm leading-relaxed">
                The baseline cites a comparison guide and omits CedarFlow. Its publicly available
                onboarding claims may need clearer supporting evidence.
              </p>
            </div>
            <div className="rounded-lg bg-background p-4 text-sm leading-relaxed text-muted-foreground">
              <p className="font-medium text-foreground">What this answer establishes</p>
              <p className="mt-1">
                CedarFlow was absent from one illustrative answer. That absence alone does not prove
                a retrieval problem, a content gap or the reason for the omission.
              </p>
            </div>
          </div>
        </section>
        <section
          id="example-tasks"
          className="scroll-mt-24 space-y-4"
          aria-labelledby="example-tasks-heading"
        >
          <div>
            <h2 id="example-tasks-heading" className="text-xl font-semibold tracking-tight">
              Choose a concrete task
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Review the brief, make changes in your own tools, then add a note with the URL and
              completion time.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0 rounded-xl border bg-card p-5 shadow-sm">
              <Badge variant="outline" className="text-primary">
                Your website
              </Badge>
              <h3 className="mt-3 text-base font-semibold">Support the onboarding comparison</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Brief: help small SaaS teams verify CedarFlow’s setup requirements and supported use
                cases.
              </p>
              <ul className="mt-4 list-disc space-y-2 pl-5 text-sm">
                <li>Review the comparison page against the buyer’s question.</li>
                <li>Add verifiable product details and links to supporting documentation.</li>
                <li>Record the changed URL and what was published.</li>
              </ul>
            </div>
            <div className="min-w-0 rounded-xl border bg-card p-5 shadow-sm">
              <Badge variant="secondary">External sources</Badge>
              <h3 className="mt-3 text-base font-semibold">Review the cited comparison guide</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Brief: check the third-party source cited in the baseline for relevant omissions or
                outdated facts.
              </p>
              <ul className="mt-4 list-disc space-y-2 pl-5 text-sm">
                <li>Read the guide and verify its relevance to this prompt.</li>
                <li>Offer a factual correction through its stated process, if appropriate.</li>
                <li>
                  Disclose your affiliation and record any response. Inclusion is not guaranteed.
                </li>
              </ul>
            </div>
          </div>
        </section>
        <section
          id="example-comparison"
          className="scroll-mt-24 rounded-xl border bg-card p-5 shadow-sm sm:p-6"
          aria-labelledby="example-comparison-heading"
        >
          <h2 id="example-comparison-heading" className="text-xl font-semibold tracking-tight">
            Measure again with context
          </h2>
          <ol className="mt-5 grid gap-5 border-l-2 border-primary/25 pl-5 text-sm sm:grid-cols-3 sm:border-l-0 sm:border-t-2 sm:pl-0 sm:pt-5">
            <li>
              <p className="font-semibold">1 Oct · Baseline</p>
              <p className="mt-2 leading-relaxed text-muted-foreground">
                Brand absent from the illustrative answer. Prompt and collection context saved.
              </p>
            </li>
            <li>
              <p className="font-semibold text-primary">5 Oct · Work completed</p>
              <p className="mt-2 leading-relaxed text-muted-foreground">
                Website task completed. Note: “Published setup details and FAQ on the comparison
                page.”
              </p>
            </li>
            <li>
              <p className="font-semibold">8 Oct · Follow-up</p>
              <p className="mt-2 leading-relaxed text-muted-foreground">
                A brand match appears. Inspect both answers and the saved action before interpreting
                it.
              </p>
            </li>
          </ol>
          <p className="mt-5 rounded-lg bg-background p-4 text-sm leading-relaxed text-muted-foreground">
            These two fictional answers show how comparison works. They do not prove that an action
            changed visibility or increased revenue. A real follow-up may show no change. Checks
            with different questions or settings cannot be treated as a direct comparison.
          </p>
        </section>
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-accent p-5">
          <p className="max-w-xl text-sm leading-relaxed">
            Explore the workflow with fictional data. Monitoring plans are being prepared; reviewing
            this demo does not start monitoring or purchase a subscription.
          </p>
          <Button asChild variant="outline">
            <Link to="/pricing">
              View plan details <ArrowRight className="size-4" />
            </Link>
          </Button>
        </div>
      </main>
      <Footer />
    </>
  );
}

const pricingFaq = [
  {
    question: 'What does every plan include?',
    answer: `Starter, Growth and Pro include one brand workspace, Answers, Sources, Competitors, Diagnoses, Action Playbook and comparable follow-up measurements. The difference is capacity: ${publicPlans.map((plan) => `${plan.name} has ${String(plan.promptLimit)} active prompts and ${String(plan.dailyChecks)} daily checks`).join('; ')}. New plan sales remain closed until release checks are complete.`,
  },
  {
    question: 'What does CiteScout observe?',
    answer:
      'The new plans cover Perplexity, OpenAI Web Search API and Google AI Overviews by default, with Claude as an optional engine. With Claude added, a full round is larger than the daily checks, so not every prompt runs on every engine each day. API results can differ from consumer apps. A saved answer is a sample; a brand mention is not a ranking, recommendation or evidence of increased revenue.',
  },
  {
    question: 'What is included in the pilot?',
    answer:
      'Three fixed questions, an initial check, and one follow-up scheduled 72 hours after the initial checks end. No card required. The trial expires 14 days after it starts. Availability and usage limits can delay checks or prevent a retry. Contact us to start the pilot.',
  },
  {
    question: 'How are checks counted?',
    answer:
      'One check means one prompt on one engine. Manual and scheduled checks share the daily allowance, with at most one new check for the same prompt and engine per UTC day. Reading or refreshing saved evidence does not use checks. Unused capacity does not roll over. An attempted check may return a partial answer or no AI answer.',
  },
  {
    question: 'How does annual billing work?',
    answer: `Annual subscriptions are billed upfront: ${publicPlans.map((plan) => `${plan.name} $${plan.annualPriceUsd.toLocaleString('en-US')}/year`).join(', ')}. This saves 16.7% compared with twelve monthly payments. Daily allowances stay the same throughout the year; annual billing does not provide a year of checks at once. Prices exclude applicable taxes.`,
  },
  {
    question: 'Can I change my prompts and competitors later?',
    answer:
      'The trial question set and brand configuration stay fixed while it runs. Paid plans allow prompt changes within the selected plan limit and up to three tracked competitors. Replacing a captured prompt keeps its history and starts a new comparison baseline. A downgrade preserves saved prompts and asks you to choose which remain active if you exceed the new limit.',
  },
  {
    question: 'Can I cancel anytime?',
    answer:
      'Yes, from the self-serve billing portal. Cancelling stops renewal; monitoring remains available until the end of the paid period, subject to usage and availability. Saved answers remain available to read after monitoring access ends.',
  },
  {
    question: 'What if my brand is missing or nothing changes?',
    answer:
      'Inspect the original answer and its supporting sources. A follow-up with no detected change is a valid result. CiteScout does not promise visibility gains, rankings or revenue.',
  },
] as const;

function Faq({ trialAvailable }: { trialAvailable: boolean }) {
  const items = pricingFaq.map((item) =>
    trialAvailable && item.question === 'What is included in the pilot?'
      ? {
          question: 'What is included in the 7-day trial?',
          answer:
            'One website, three buyer questions in ChatGPT Search and one scheduled follow-up. Your trial starts after the first check is requested. You can keep reading the results after it ends. A paid subscription starts only when you choose a plan and complete checkout.',
        }
      : item,
  );
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section
      className="mx-auto max-w-3xl px-4 pb-14 sm:px-6 lg:pb-16"
      aria-labelledby="faq-heading"
    >
      <h2 className="text-xl font-semibold tracking-tight" id="faq-heading">
        Frequently asked questions
      </h2>
      <div className="mt-6 border-t">
        {items.map((item, index) => {
          const isOpen = open === index;
          return (
            <div key={item.question} className="border-b">
              <h3>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={`pricing-answer-${String(index)}`}
                  className="flex w-full items-center justify-between gap-4 rounded-sm py-4 text-left text-sm font-medium transition-colors hover:text-primary"
                  onClick={() => {
                    setOpen(isOpen ? null : index);
                  }}
                >
                  {item.question}
                  <ChevronDown
                    className={`size-4 shrink-0 text-muted-foreground transition-transform ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
              </h3>
              <p
                id={`pricing-answer-${String(index)}`}
                hidden={!isOpen}
                className="pb-4 text-sm leading-relaxed text-muted-foreground"
              >
                {item.answer}
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Pricing() {
  usePageMeta({
    title: 'Pricing',
    description:
      'CiteScout plans for one brand: buyer prompts checked in AI search engines, with the same evidence tools in every plan.',
  });
  const trialAvailable = usePublicConfig()?.geoTrialAvailable === true;
  return (
    <>
      <Header />
      <main id="main">
        <div className="mx-auto max-w-6xl px-4 pb-12 pt-12 sm:px-6 lg:pt-16">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Plans & access
            </p>
            <h1 className="font-display mt-3 text-4xl lg:text-5xl">
              Keep checking the questions buyers ask.
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
              One brand, three AI search engines with Claude optional, and the same evidence tools
              in every plan. Choose the number of buyer prompts you need to monitor.
            </p>
          </div>

          <div className="mt-9">
            <PricingPlans />
          </div>
          <div className="mt-12">
            <PlanComparisonTable />
          </div>
          <div className="mx-auto mt-8 max-w-2xl rounded-xl border bg-card p-5">
            <h2 className="mb-3 font-semibold">
              {trialAvailable ? 'Try ChatGPT Search for 7 days' : 'Start with a small pilot'}
            </h2>
            <PilotOffer trialAvailable={trialAvailable} />
          </div>
        </div>
        <Faq trialAvailable={trialAvailable} />
      </main>
      <Footer />
    </>
  );
}

function Legal({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <Header />
      <main id="main" className="mx-auto max-w-3xl px-4 py-10 sm:px-6 lg:py-14">
        <Link to="/" className="text-sm text-primary underline-offset-4 hover:underline">
          CiteScout home
        </Link>
        <div className="mt-6 rounded-xl border bg-card p-5 shadow-sm sm:p-8">
          <p className="text-xs text-muted-foreground">Effective September 16, 2026</p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight">{title}</h1>
          <div className="mt-6 space-y-5 break-words border-t pt-6 text-sm leading-relaxed text-muted-foreground">
            {children}
          </div>
        </div>
        <nav
          aria-label="Legal pages"
          className="mt-6 flex flex-wrap gap-4 text-sm text-muted-foreground"
        >
          <Link to="/privacy" className="underline underline-offset-4">
            Privacy policy
          </Link>
          <Link to="/terms" className="underline underline-offset-4">
            Terms of service
          </Link>
        </nav>
      </main>
      <Footer />
    </>
  );
}

function Privacy() {
  usePageMeta({
    title: 'Privacy policy',
    description: 'What CiteScout stores, which providers process it, and how to ask for deletion.',
  });
  return (
    <Legal title="Privacy policy">
      <p>
        CiteScout stores the prompts you configure and the provider responses returned for your
        account. Prompts are sent to the provider needed for the check. ChatGPT Search trial prompts
        are processed through DataForSEO.
      </p>
      <p>
        Resend processes authentication emails. Dodo Payments processes billing. CiteScout does not
        store payment-card data.
      </p>
      <p>
        You can request account and product-data deletion from settings at any time. Minimal billing
        identifiers may be retained where legally or operationally required.
      </p>
      <p>
        Questions, data-access requests, or deletion help:{' '}
        <a
          href="mailto:support@cite-scout.com"
          className="text-foreground underline underline-offset-4"
        >
          support@cite-scout.com
        </a>
      </p>
    </Legal>
  );
}

function Terms() {
  usePageMeta({
    title: 'Terms of service',
    description: 'CiteScout terms: usage limits, billing, cancellation and refunds.',
  });
  return (
    <Legal title="Terms of service">
      <p>
        CiteScout stores observations from the search surfaces enabled for your account.
        AI-generated answers are nondeterministic and are not guaranteed rankings or exact copies of
        any consumer AI product.
      </p>
      <p>
        Usage is subject to configured prompt, daily, and monthly limits. Customers remain
        responsible for their prompts, domains, and use of the resulting research.
      </p>
      <p>
        Billing, refunds, and cancellation: subscriptions renew monthly or annually according to the
        selected billing interval and can be cancelled at any time from the self-serve billing
        portal. Cancelling stops future charges immediately and preserves access until the end of
        the paid period. Because each observation is a live third-party API call, completed scans
        are not refundable, but if something is clearly broken on our side, email
        support@cite-scout.com and we will make it right.
      </p>
      <p>
        Contact:{' '}
        <a
          href="mailto:support@cite-scout.com"
          className="text-foreground underline underline-offset-4"
        >
          support@cite-scout.com
        </a>
      </p>
    </Legal>
  );
}

function MarketingNotFound() {
  usePageMeta({ title: 'Page not found', notFound: true });
  return (
    <>
      <Header />
      <main id="main" className="mx-auto max-w-xl px-4 py-14 sm:px-6 lg:py-20">
        <div className="rounded-xl border bg-card p-5 text-center shadow-sm sm:p-8">
          <p className="text-sm font-semibold tracking-wider text-primary">404</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight">Page not found</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            That page does not exist. It may have moved, or the link you followed is out of date.
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Button asChild>
              <Link to="/">
                Back to home <ArrowRight className="size-4" />
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/pricing">See pricing</Link>
            </Button>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}

export function App() {
  return (
    <PublicConfigProvider>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <OfflineBanner />
      <Routes>
        <Route
          path="/"
          element={
            <Suspense
              fallback={
                <main
                  id="main"
                  className="min-h-svh bg-primary"
                  aria-busy="true"
                  aria-label="Loading CiteScout"
                />
              }
            >
              <Landing />
            </Suspense>
          }
        />
        <Route path="/demo" element={<Demo />} />
        <Route path="/pricing" element={<Pricing />} />
        <Route path="/login" element={<Login />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/terms" element={<Terms />} />
        <Route
          path="/app/*"
          element={
            <ErrorBoundary>
              <Suspense
                fallback={
                  <main id="main" className="mx-auto max-w-lg px-5 py-12" role="status">
                    Loading your workspace…
                  </main>
                }
              >
                <WorkspaceRoutes notFound={<MarketingNotFound />} />
              </Suspense>
            </ErrorBoundary>
          }
        />
        <Route path="*" element={<MarketingNotFound />} />
      </Routes>
    </PublicConfigProvider>
  );
}

import { useState } from 'react';
import { Link } from 'react-router';
import { Check, LoaderCircle } from 'lucide-react';
import { publicPlans, type BillingInterval, type BillingSelection } from '@/shared/plans';
import { defaultGeoEngines } from '@/shared/geo';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import type { PlanBillingStatus } from '@/client/lib/billing-selection';

const planTaglines: Record<(typeof publicPlans)[number]['id'], string> = {
  starter: 'Watch your key buyer questions.',
  growth: 'Cover more questions and markets.',
  pro: 'The widest prompt and market coverage.',
};

export function PricingPlans({
  initialInterval = 'month',
  billing,
  busy = false,
  pendingSelection,
  selectedPlan,
  onCheckout,
}: {
  initialInterval?: BillingInterval;
  billing?: PlanBillingStatus;
  busy?: boolean;
  pendingSelection?: BillingSelection | null;
  selectedPlan?: BillingSelection | null;
  onCheckout?: (selection: BillingSelection) => void;
}) {
  const [interval, setInterval] = useState(initialInterval);
  return (
    <section aria-label="Monitoring plans" className="min-w-0 space-y-6">
      <div className="flex flex-col items-center gap-2 text-center">
        {/* Segmented control: two equal pressed-state buttons in one track, CSS only. */}
        <div
          role="group"
          aria-label="Billing interval"
          className="grid grid-cols-2 rounded-full border bg-muted/60 p-1"
        >
          {(['month', 'year'] as const).map((value) => (
            <Button
              key={value}
              size="sm"
              variant="ghost"
              aria-pressed={interval === value}
              disabled={busy}
              className="h-8 min-w-24 rounded-full px-4 text-muted-foreground hover:bg-transparent hover:text-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm"
              onClick={() => {
                setInterval(value);
              }}
            >
              {value === 'month' ? 'Monthly' : 'Annual'}
            </Button>
          ))}
        </div>
        <span className="text-meta text-muted-foreground">
          Annual saves 16.7% · two months free
        </span>
      </div>
      <div className="grid items-stretch gap-4 md:grid-cols-3">
        {publicPlans.map((plan) => {
          const selected = selectedPlan?.planId === plan.id && selectedPlan.interval === interval;
          const pending =
            pendingSelection?.planId === plan.id && pendingSelection.interval === interval;
          const available =
            billing?.plansEnabled === true &&
            billing.checkoutOptions?.some(
              (option) =>
                option.planId === plan.id && option.interval === interval && option.available,
            );
          // The card with the filled button: the user's selection, else Growth when nothing is selected.
          const featured = selected || (!selectedPlan && plan.id === 'growth');
          return (
            <article
              key={plan.id}
              aria-label={`${plan.name} plan`}
              className={`flex min-w-0 flex-col rounded-lg border bg-card p-5 sm:p-6 ${selected ? 'border-foreground/25' : ''}`}
            >
              <div className="flex min-h-6 flex-wrap items-center justify-between gap-2">
                <h2 className="text-section-title text-foreground">{plan.name}</h2>
                {selected ? (
                  <Badge variant="secondary">Your selection</Badge>
                ) : (
                  !selectedPlan &&
                  plan.id === 'growth' && (
                    <span className="text-meta text-muted-foreground">Recommended</span>
                  )
                )}
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{planTaglines[plan.id]}</p>
              <p className="mt-5 flex flex-wrap items-baseline gap-1.5">
                <strong className="text-kpi text-foreground tabular-nums">
                  $
                  {interval === 'year'
                    ? plan.annualPriceUsd.toLocaleString('en-US')
                    : plan.monthlyPriceUsd}
                </strong>
                <span className="text-sm text-muted-foreground">
                  USD / {interval === 'year' ? 'year' : 'month'}
                </span>
              </p>
              <p className="mt-2 min-h-10 text-sm text-muted-foreground">
                {interval === 'year'
                  ? `Billed $${plan.annualPriceUsd.toLocaleString('en-US')} annually · equivalent to $${(plan.annualPriceUsd / 12).toFixed(2)}/month`
                  : 'Billed monthly. Cancel renewal anytime.'}
              </p>
              <ul className="my-5 space-y-2.5 border-t pt-5 text-sm">
                {[
                  `${String(plan.promptLimit)} active buyer prompts`,
                  `${String(plan.dailyChecks)} checks per day`,
                  `${String(defaultGeoEngines(plan.engines).length)} AI search engines by default`,
                  'One brand workspace',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check
                      aria-hidden="true"
                      className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                    />
                    {item}
                  </li>
                ))}
              </ul>
              {onCheckout ? (
                <Button
                  className="mt-auto w-full"
                  variant={
                    // An unavailable plan renders as a disabled outline, so the one filled
                    // button is always an action the user can take.
                    available && featured ? 'default' : 'outline'
                  }
                  disabled={busy || !available}
                  aria-busy={pending || undefined}
                  onClick={() => {
                    onCheckout({ planId: plan.id, interval });
                  }}
                >
                  {pending && <LoaderCircle className="animate-spin" aria-hidden="true" />}
                  {pending ? 'Opening checkout…' : `Choose ${plan.name}`}
                </Button>
              ) : (
                <Button
                  asChild
                  className="mt-auto w-full"
                  variant={plan.id === 'growth' ? 'default' : 'outline'}
                >
                  <Link to={`/app/onboarding?planId=${plan.id}&interval=${interval}`}>
                    Set up {plan.name}
                  </Link>
                </Button>
              )}
            </article>
          );
        })}
      </div>
      <div className="space-y-2 text-center text-sm text-muted-foreground">
        <p>
          Every plan includes Answers, Sources, Competitors, Diagnoses, Action Playbook and
          comparable follow-up measurements.
        </p>
        <p>
          Each plan starts with Perplexity, OpenAI Web Search API, and Google AI Overviews. You can
          add Claude in Settings.
        </p>
        <p className="text-xs">
          Each check runs one prompt on one engine. Manual and scheduled checks share a daily
          allowance that resets each day. With the three default engines, every active prompt can
          run daily. Adding Claude means a full round takes more checks than your daily allowance.
          Settings shows how many checks a full round needs before you save. Prices exclude
          applicable taxes.
        </p>
        {!onCheckout && !billing?.plansEnabled && (
          <p role="status" className="text-xs">
            New plans are being prepared. Setup does not purchase a subscription or start
            monitoring.
          </p>
        )}
      </div>
    </section>
  );
}

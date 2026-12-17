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
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
        {/* Segmented control: two pressed-state buttons in one track, CSS only. */}
        <div
          role="group"
          aria-label="Billing interval"
          className="inline-flex rounded-full border bg-muted/60 p-1"
        >
          {(['month', 'year'] as const).map((value) => (
            <Button
              key={value}
              size="sm"
              variant="ghost"
              aria-pressed={interval === value}
              disabled={busy}
              className="h-8 rounded-full px-4 text-muted-foreground hover:bg-transparent hover:text-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm"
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
          // The highlighted card: the user's selection, else Growth when nothing is selected.
          const featured = selected || (!selectedPlan && plan.id === 'growth');
          return (
            <article
              key={plan.id}
              aria-label={`${plan.name} plan`}
              className={`relative flex min-w-0 flex-col overflow-hidden rounded-lg border bg-card p-5 sm:p-6 ${featured ? 'border-primary/40 shadow-[0_18px_40px_-24px_rgb(22_98_249/0.45)] ring-1 ring-primary/20' : ''}`}
            >
              {featured && (
                <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-primary" />
              )}
              <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
                <h2 className="text-section-title text-foreground">{plan.name}</h2>
                {selected ? (
                  <Badge variant="secondary">Your selection</Badge>
                ) : (
                  !selectedPlan &&
                  plan.id === 'growth' && <Badge variant="secondary">Recommended</Badge>
                )}
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{planTaglines[plan.id]}</p>
              <p className="mt-6 flex flex-wrap items-baseline gap-1.5">
                <strong className="text-[2.5rem] leading-none font-semibold tracking-[-0.03em] text-foreground tabular-nums">
                  $
                  {interval === 'year'
                    ? plan.annualPriceUsd.toLocaleString('en-US')
                    : plan.monthlyPriceUsd}
                </strong>
                <span className="text-sm text-muted-foreground">
                  USD / {interval === 'year' ? 'year' : 'month'}
                </span>
              </p>
              <p className="mt-3 min-h-10 text-sm text-muted-foreground">
                {interval === 'year'
                  ? `Billed $${plan.annualPriceUsd.toLocaleString('en-US')} annually · equivalent to $${(plan.annualPriceUsd / 12).toFixed(2)}/month`
                  : 'Billed monthly. Cancel renewal anytime.'}
              </p>
              <ul className="my-5 space-y-3 border-t border-dashed pt-5 text-sm">
                {[
                  `${String(plan.promptLimit)} active buyer prompts`,
                  `${String(plan.dailyChecks)} checks per day`,
                  `${String(defaultGeoEngines(plan.engines).length)} AI search engines daily, Claude optional`,
                  'One brand workspace',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <span
                      aria-hidden="true"
                      className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"
                    >
                      <Check className="size-3" strokeWidth={2.5} />
                    </span>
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
        <p>Perplexity · OpenAI Web Search API · Google AI Overviews · Claude (optional)</p>
        <p className="text-xs">
          One check = one prompt on one engine. Manual and scheduled checks share the daily
          allowance; no rollover. The default three engines fit every active prompt each day. Adding
          Claude makes a full round larger than the daily checks, so not every prompt runs on every
          engine each day; Settings shows what a daily round needs before you save. Prices exclude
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

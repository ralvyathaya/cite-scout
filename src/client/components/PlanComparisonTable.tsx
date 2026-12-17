import { useId, useState } from 'react';
import { Check } from 'lucide-react';
import { marketLimits, publicPlans } from '@/shared/plans';
import { defaultGeoEngines } from '@/shared/geo';
import { Switch } from './ui/switch';

// shortcut: the competitor cap is only the zod `.max(3)` in src/server/v2/routes.ts (project
// competitors); export a shared constant and read it here if the cap ever changes per plan.
const trackedCompetitors = 3;

interface Row {
  label: string;
  detail?: string;
  values: string[];
}

const included = 'Included';

const rows: Row[] = [
  {
    label: 'Monthly price',
    values: publicPlans.map((plan) => `$${String(plan.monthlyPriceUsd)} / month`),
  },
  {
    label: 'Annual price',
    detail: 'Two months free',
    values: publicPlans.map((plan) => `$${plan.annualPriceUsd.toLocaleString('en-US')} / year`),
  },
  {
    label: 'Active buyer prompts',
    values: publicPlans.map((plan) => String(plan.promptLimit)),
  },
  {
    label: 'Checks per day',
    detail: 'One prompt on one engine',
    values: publicPlans.map((plan) => String(plan.dailyChecks)),
  },
  {
    label: 'Markets',
    detail: 'Country and language',
    values: publicPlans.map((plan) => String(marketLimits[plan.id])),
  },
  {
    label: 'AI search engines',
    values: publicPlans.map(
      (plan) => `${String(defaultGeoEngines(plan.engines).length)} + Claude optional`,
    ),
  },
  { label: 'Brand workspaces', values: publicPlans.map(() => '1') },
  { label: 'Tracked competitors', values: publicPlans.map(() => String(trackedCompetitors)) },
  {
    label: 'Answers, Sources and Diagnoses',
    values: publicPlans.map(() => included),
  },
  { label: 'Action Playbook', values: publicPlans.map(() => included) },
];

const isShared = (row: Row) => row.values.every((value) => value === row.values[0]);

// Row layout: below `sm` the feature name spans the row above its three values
// (the uiarc plan-comparison narrow layout); from `sm` it is the first column.
const grid = 'grid grid-cols-3 sm:grid-cols-[minmax(0,1.35fr)_repeat(3,minmax(0,1fr))]';

/** Public /pricing only. Layout after the Arc UI plan-comparison block (uiarc.dev, MIT); CSS only, no animation. */
export function PlanComparisonTable() {
  const id = useId();
  const [differencesOnly, setDifferencesOnly] = useState(false);
  const visible = differencesOnly ? rows.filter((row) => !isShared(row)) : rows;
  const featuredColumn = publicPlans.findIndex((plan) => plan.id === 'growth');
  const tint = (index: number) => (index === featuredColumn ? 'bg-primary/[0.035]' : '');

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="min-w-0 overflow-hidden rounded-lg border bg-card text-sm"
    >
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 px-5 pt-6 pb-5 sm:px-8 sm:pt-8">
        <div className="max-w-xl">
          <h2 id={`${id}-title`} className="font-display text-3xl text-foreground">
            Compare plans
          </h2>
          <p className="mt-2 text-muted-foreground">
            Every plan has the same engines and evidence tools. The plans differ in how many
            prompts, checks and markets you can monitor.
          </p>
        </div>
      </div>
      <div className="flex min-h-13 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t px-5 py-2.5 sm:px-8">
        <p className="text-meta text-muted-foreground tabular-nums" aria-live="polite">
          {visible.length} of {rows.length} rows
        </p>
        <div className="flex items-center gap-2.5">
          <Switch
            id={`${id}-differences`}
            checked={differencesOnly}
            onCheckedChange={setDifferencesOnly}
          />
          <label htmlFor={`${id}-differences`} className="cursor-pointer font-medium">
            Show differences only
          </label>
        </div>
      </div>
      <div role="table" aria-label="Plan comparison" className="border-t">
        <div role="rowgroup">
          <div role="row" className={`${grid} border-b`}>
            <div
              role="columnheader"
              className="sr-only sm:not-sr-only sm:flex sm:items-end sm:px-8 sm:pb-4 sm:text-meta sm:text-muted-foreground"
            >
              Feature
            </div>
            {publicPlans.map((plan, index) => (
              <div
                key={plan.id}
                role="columnheader"
                className={`relative min-w-0 border-l px-3 pt-5 pb-4 sm:px-5 ${index === 0 ? 'border-l-0 pl-5 sm:border-l' : ''} ${tint(index)}`}
              >
                {index === featuredColumn && (
                  <span aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5 bg-primary" />
                )}
                <span className="block font-semibold text-foreground">{plan.name}</span>
                <span className="mt-0.5 block text-meta text-muted-foreground tabular-nums">
                  from ${plan.monthlyPriceUsd}/mo
                </span>
              </div>
            ))}
          </div>
        </div>
        <div role="rowgroup">
          {visible.map((row) => {
            const shared = isShared(row);
            return (
              <div
                key={row.label}
                role="row"
                className={`${grid} border-b border-border/60 last:border-b-0 hover:bg-muted/40`}
              >
                <div
                  role="rowheader"
                  className="col-span-3 min-w-0 px-5 pt-3 sm:col-span-1 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-3"
                >
                  <span className="font-medium text-foreground">{row.label}</span>
                  {row.detail && (
                    <span className="ml-2 text-meta text-muted-foreground sm:ml-0 sm:mt-0.5">
                      {row.detail}
                    </span>
                  )}
                </div>
                {row.values.map((value, index) => (
                  <div
                    key={publicPlans[index]?.id}
                    role="cell"
                    className={`flex min-w-0 items-center border-l px-3 pt-1.5 pb-3 sm:min-h-12 sm:px-5 sm:py-3 ${index === 0 ? 'border-l-0 pl-5 sm:border-l' : ''} ${tint(index)}`}
                  >
                    <span className="sr-only">{publicPlans[index]?.name}: </span>
                    {value === included ? (
                      <span className="inline-flex items-center gap-1.5 text-foreground">
                        <Check aria-hidden="true" className="size-4 text-primary" strokeWidth={2} />
                        {value}
                      </span>
                    ) : (
                      <span
                        className={`tabular-nums ${shared ? 'text-muted-foreground' : 'font-medium text-foreground'}`}
                      >
                        {value}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
      <p className="border-t px-5 py-3.5 text-meta text-muted-foreground sm:px-8">
        Prices in USD and exclude applicable taxes. Annual plans are billed once a year.
      </p>
    </section>
  );
}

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
    detail: 'Add Claude in Settings',
    values: publicPlans.map((plan) => `${String(defaultGeoEngines(plan.engines).length)} + Claude`),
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
// Every cell uses the same horizontal padding so the columns line up.
const grid = 'grid grid-cols-3 sm:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]';
const pad = 'px-3 sm:px-6';

function Value({ value, shared }: { value: string; shared: boolean }) {
  if (value === included)
    return (
      <span className="inline-flex items-center gap-1.5 text-foreground">
        <Check aria-hidden="true" className="size-4 text-muted-foreground" strokeWidth={2} />
        {value}
      </span>
    );
  const [amount, unit] = value.split(' / ');
  return (
    <span
      className={`tabular-nums ${shared ? 'text-muted-foreground' : 'font-medium text-foreground'}`}
    >
      <span className="whitespace-nowrap">{amount}</span>
      {unit && (
        // Phones put the unit under the amount so narrow columns never clip.
        <span className="block text-meta font-normal whitespace-nowrap text-muted-foreground sm:inline">
          {' '}
          / {unit}
        </span>
      )}
    </span>
  );
}

/** Public /pricing only. Layout after the Arc UI plan-comparison block (uiarc.dev, MIT); CSS only, no animation. */
export function PlanComparisonTable() {
  const id = useId();
  const [differencesOnly, setDifferencesOnly] = useState(false);
  const visible = differencesOnly ? rows.filter((row) => !isShared(row)) : rows;

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="min-w-0 overflow-hidden rounded-lg border bg-card text-sm"
    >
      <div
        className={`flex flex-col gap-4 py-6 sm:flex-row sm:items-center sm:justify-between sm:gap-8 ${pad}`}
      >
        <div className="max-w-lg">
          <h2 id={`${id}-title`} className="font-display text-2xl text-foreground sm:text-3xl">
            Compare plans
          </h2>
          <p className="mt-1.5 text-muted-foreground">
            Same engines and evidence tools on every plan. Plans differ in prompts, checks and
            markets.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2.5 self-start rounded-md border bg-background px-3 py-2 sm:self-auto">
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
      <p className="sr-only" aria-live="polite">
        Showing {visible.length} of {rows.length} rows
      </p>
      <div role="table" aria-label="Plan comparison" className="border-t">
        <div role="rowgroup">
          <div role="row" className={`${grid} border-b bg-muted/40`}>
            <div
              role="columnheader"
              className={`sr-only sm:not-sr-only sm:flex sm:items-center sm:py-3 sm:text-meta sm:text-muted-foreground ${pad}`}
            >
              Feature
            </div>
            {publicPlans.map((plan) => (
              <div key={plan.id} role="columnheader" className={`min-w-0 py-3 ${pad}`}>
                <span className="block font-semibold text-foreground">{plan.name}</span>
                <span className="block text-meta whitespace-nowrap text-muted-foreground tabular-nums">
                  <span className="hidden sm:inline">from </span>${plan.monthlyPriceUsd}/mo
                </span>
              </div>
            ))}
          </div>
        </div>
        <div role="rowgroup">
          {visible.map((row) => (
            <div key={row.label} role="row" className={`${grid} border-b last:border-b-0`}>
              <div
                role="rowheader"
                className={`col-span-3 min-w-0 pt-3 sm:col-span-1 sm:flex sm:min-h-13 sm:flex-col sm:justify-center sm:py-3 ${pad}`}
              >
                <span className="block font-medium text-foreground">{row.label}</span>
                {row.detail && (
                  <span className="block text-meta text-muted-foreground">{row.detail}</span>
                )}
              </div>
              {row.values.map((value, index) => (
                <div
                  key={publicPlans[index]?.id}
                  role="cell"
                  className={`flex min-w-0 items-center pt-1.5 pb-3 sm:py-3 ${pad}`}
                >
                  <span className="sr-only">{publicPlans[index]?.name}: </span>
                  <Value value={value} shared={isShared(row)} />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      <p className={`border-t py-3.5 text-meta text-muted-foreground ${pad}`}>
        Prices in USD and exclude applicable taxes. Annual plans are billed once a year.
      </p>
    </section>
  );
}

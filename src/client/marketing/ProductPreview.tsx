import { useId, useRef, useState, useSyncExternalStore } from 'react';
import { Tabs } from 'radix-ui';
import {
  CalendarDays,
  Check,
  ChevronRight,
  FileText,
  Globe,
  LayoutDashboard,
  Link2,
  ListChecks,
  MessageSquareText,
  ScanSearch,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BrandLogo } from '@/client/components/BrandLogo';
import './preview.css';

const engines = [
  { name: 'Perplexity', icon: 'perplexity', mentions: 147, competitor: 72 },
  { name: 'OpenAI Web Search API', icon: 'openai', mentions: 118, competitor: 94 },
  { name: 'Google AI Overviews', icon: 'google', mentions: 86, competitor: 115 },
];

// The strip lists every supported engine; the sample numbers above cover only three of them.
// Claude is opt-in in every plan, so the strip says so instead of promising it daily.
const supportedEngines = [...engines, { name: 'Claude (optional)', icon: 'claude' }];

export function EngineStrip() {
  return (
    <section className="engine-strip" aria-label="AI search engines in preview">
      <p>AI visibility · In preview</p>
      <ul>
        {supportedEngines.map(({ name, icon }) => (
          <li key={icon}>
            <img src={`/engines/${icon}.svg`} alt="" width="25" height="25" />
            {name}
          </li>
        ))}
      </ul>
    </section>
  );
}

// Example counts across 15 prompts on three engines each day.
const sample = [
  [14, 21],
  [20, 18],
  [17, 20],
  [23, 17],
  [22, 19],
  [26, 21],
  [19, 16],
  [25, 20],
  [29, 18],
  [24, 22],
  [31, 25],
  [30, 21],
  [35, 23],
  [36, 20],
] as const;
const answersPerEngine = sample.length * 15;
const answersPerDay = 15 * engines.length;
const percent = (count: number, total: number) => Math.round((100 * count) / total);
const chart = sample.map(([brand, competitor], i) => ({
  day: 'Oct ' + String(i + 1),
  CedarFlow: percent(brand, answersPerDay),
  Trailkit: percent(competitor, answersPerDay),
}));
const total = answersPerEngine * engines.length;
const mentions = sample.reduce((count, [value]) => count + value, 0);
const axis = { fontSize: 11, fill: '#686f7b' };

export function BrandComparison() {
  return (
    <div className="sample-comparison">
      <div className="sample-chart-head">
        <strong>Share of answers mentioning each brand</strong>
        <div>
          <span>CedarFlow</span>
          <span>Trailkit</span>
        </div>
      </div>
      {engines.map(({ name, icon, mentions: count, competitor }) => (
        <div key={icon} className="mt-5">
          <p className="mb-1 flex items-center gap-2 text-sm font-medium">
            <img src={`/engines/${icon}.svg`} className="size-4 object-contain" alt="" />
            {name}
          </p>
          {Object.entries({ CedarFlow: count, Trailkit: competitor }).map(([label, value]) => {
            const share = percent(value, answersPerEngine);
            return (
              <div key={label} className="sample-share flex items-center gap-3 text-xs">
                <div className="engine-bar grow">
                  <span style={{ width: String(share) + '%' }} />
                </div>
                <span className="w-8 text-right">
                  <span className="sr-only">{label} </span>
                  {share}%
                </span>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function VisibilityChart() {
  const gradient = useId();
  return (
    <div className="sample-chart">
      <div className="sample-chart-head">
        <strong>Visibility over time</strong>
        <div>
          <span>CedarFlow</span>
          <span>Trailkit</span>
        </div>
      </div>
      <div className="sample-plot">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={chart}
            margin={{ left: 0, right: 12, bottom: 0, top: 6 }}
            aria-label="Daily share of answers mentioning CedarFlow and Trailkit, October 1 to 14"
          >
            <defs>
              <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#1662f9" stopOpacity={0.22} />
                <stop offset="100%" stopColor="#1662f9" stopOpacity={0.01} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="#e7e9ed" strokeDasharray="4 4" />
            <XAxis
              dataKey="day"
              tick={axis}
              tickLine={false}
              axisLine={false}
              tickMargin={10}
              minTickGap={14}
              interval="preserveStartEnd"
            />
            <YAxis
              unit="%"
              domain={[0, 100]}
              ticks={[0, 25, 50, 75, 100]}
              width={40}
              tick={axis}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              contentStyle={{ borderRadius: 10, fontSize: 12, borderColor: '#e6e8ed' }}
              isAnimationActive={false}
            />
            <Area
              type="monotone"
              dataKey="CedarFlow"
              unit="%"
              stroke="#1662f9"
              strokeWidth={2.5}
              fill={`url(#${gradient})`}
              isAnimationActive={false}
            />
            <Area
              type="monotone"
              dataKey="Trailkit"
              unit="%"
              stroke="#8490a5"
              strokeWidth={1.75}
              strokeDasharray="5 4"
              fill="none"
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

const question = 'Which customer onboarding tools work for a small B2B SaaS team?';
const citedUrl = 'onboarding-guide.example/tools';

function Overview({ onAnswers }: { onAnswers: () => void }) {
  return (
    <>
      <dl className="sample-metrics">
        <div>
          <dt>Brand mentions</dt>
          <dd>
            {percent(mentions, total)}%{' '}
            <small>
              {mentions} of {total}
            </small>
          </dd>
        </div>
        <div>
          <dt>Saved answers</dt>
          <dd>{total}</dd>
        </div>
        <div>
          <dt>Active prompts</dt>
          <dd>15</dd>
        </div>
      </dl>
      <div className="sample-analytics">
        <VisibilityChart />
        <div className="sample-engines">
          <strong>Mentions by engine</strong>
          {engines.map(({ name, icon, mentions: count }) => {
            const score = percent(count, answersPerEngine);
            return (
              <div key={icon}>
                <p>
                  <img src={`/engines/${icon}.svg`} alt="" width="16" height="16" />
                  {name}
                  <b>{score}%</b>
                </p>
                <div className="engine-bar">
                  <span style={{ width: String(score) + '%' }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <button type="button" className="sample-prompt" onClick={onAnswers}>
        <MessageSquareText size={17} />
        {question}
        <ChevronRight size={16} />
      </button>
    </>
  );
}

export function AnswerExcerpt({ baseline = false }: { baseline?: boolean }) {
  const [showCitation, setShowCitation] = useState(false);
  const id = useId();
  return (
    <div className="sample-answer">
      <p className="sample-byline">
        <img width="17" height="17" alt="" src="/engines/perplexity.svg" />
        Perplexity <span>{baseline ? 'Oct 1' : 'Oct 8'}, 2026</span>
      </p>
      <blockquote>
        {baseline ? (
          'Trailkit offers in-app checklists for small teams. Compare its setup requirements with your onboarding workflow.'
        ) : (
          <>
            <mark>CedarFlow</mark> offers onboarding checklists. Trailkit includes guided product
            tours. Compare both against your setup needs.
          </>
        )}{' '}
        <button
          type="button"
          aria-expanded={showCitation}
          aria-controls={id}
          aria-label="Citation 1"
          onClick={() => {
            setShowCitation(!showCitation);
          }}
        >
          [1]
        </button>
      </blockquote>
      <div id={id} hidden={!showCitation} className="sample-citation">
        <Globe size={16} />{' '}
        <span>
          <strong>Cited in this answer</strong>
          <span>{citedUrl}</span>
        </span>
      </div>
    </div>
  );
}

function Answers() {
  const [baseline, setBaseline] = useState(false);
  return (
    <div className="sample-detail">
      <strong>{question}</strong>
      <div className="sample-switch" role="group" aria-label="Compare answers">
        <button
          type="button"
          aria-pressed={baseline}
          onClick={() => {
            setBaseline(true);
          }}
        >
          Baseline
        </button>
        <button
          type="button"
          aria-pressed={!baseline}
          onClick={() => {
            setBaseline(false);
          }}
        >
          Follow-up
        </button>
      </div>
      <AnswerExcerpt baseline={baseline} />
      <p>
        {baseline ? 'Only Trailkit is mentioned.' : 'CedarFlow and Trailkit are both mentioned.'}{' '}
        Select [1] to inspect the citation.
      </p>
    </div>
  );
}

function Sources() {
  return (
    <div className="sample-detail">
      <strong>{question}</strong>
      <p>Sources returned with the October 8 answer from Perplexity</p>
      <ul className="sample-source-list">
        <li>
          <Link2 size={19} />
          <div>
            <strong>{citedUrl}</strong>The answer links directly to this guide at [1].
          </div>
        </li>
        <li>
          <FileText size={19} />
          <div>
            <strong>product-notes.example/onboarding</strong>Returned with the answer, but never
            cited in the text.
          </div>
        </li>
      </ul>
    </div>
  );
}

export function WorkTimeline() {
  return (
    <ol className="sample-timeline">
      <li>
        <ScanSearch />
        <div>
          <span>Oct 1</span>
          <strong>Review the missing mention</strong>Trailkit appears in the answer. CedarFlow is
          absent.
        </div>
      </li>
      <li>
        <Check />
        <div>
          <span>Oct 5</span>
          <strong>Update the comparison page</strong>Published setup details and a short FAQ.
        </div>
      </li>
      <li>
        <TrendingUp />
        <div>
          <span>Oct 8</span>
          <strong>Compare the follow-up</strong>Both brands appear in the next answer.
        </div>
      </li>
    </ol>
  );
}

const sections = [
  { name: 'Overview', icon: LayoutDashboard },
  { name: 'Answers', icon: MessageSquareText },
  { name: 'Sources', icon: Link2 },
  { name: 'Playbook', icon: ListChecks },
];
const narrow = window.matchMedia('(max-width: 760px)');
function watchWidth(notify: () => void) {
  narrow.addEventListener('change', notify);
  return () => {
    narrow.removeEventListener('change', notify);
  };
}

const compact = window.matchMedia('(max-width: 639px)');
function watchCompact(notify: () => void) {
  compact.addEventListener('change', notify);
  return () => {
    compact.removeEventListener('change', notify);
  };
}

/** Phones: two stacked summary cards instead of the tabbed workspace. */
function CompactPreview() {
  return (
    <section className="sample-compact" aria-label="CedarFlow workspace preview" id="product">
      <div className="sample-compact-card">
        <p className="sample-compact-head">
          <span>C</span>CedarFlow · Overview<small>Sample data</small>
        </p>
        <p className="sample-compact-kpi">
          {percent(mentions, total)}%
          <small>
            brand mentions · {mentions} of {total} answers
          </small>
        </p>
        <dl>
          <div>
            <dt>Saved answers</dt>
            <dd>{total}</dd>
          </div>
          <div>
            <dt>Active prompts</dt>
            <dd>15</dd>
          </div>
        </dl>
      </div>
      <div className="sample-compact-card sample-engines">
        <strong>Mentions by engine</strong>
        {engines.map(({ name, icon, mentions: count }) => {
          const score = percent(count, answersPerEngine);
          return (
            <div key={icon}>
              <p>
                <img src={`/engines/${icon}.svg`} alt="" width="16" height="16" />
                {name}
                <b>{score}%</b>
              </p>
              <div className="engine-bar">
                <span style={{ width: String(score) + '%' }} />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function ProductPreview() {
  const [tab, setTab] = useState('Overview');
  const mobile = useSyncExternalStore(watchWidth, () => narrow.matches);
  const phone = useSyncExternalStore(watchCompact, () => compact.matches);
  const answersTab = useRef<HTMLButtonElement>(null);
  if (phone) return <CompactPreview />;
  return (
    <Tabs.Root
      className="sample-workspace"
      aria-label="CedarFlow workspace preview"
      id="product"
      orientation={mobile ? 'horizontal' : 'vertical'}
      value={tab}
      onValueChange={setTab}
    >
      <div className="sample-sidebar">
        <BrandLogo />
        <div className="sample-project">
          <span>C</span>CedarFlow
        </div>
        <Tabs.List aria-label="Product preview">
          {sections.map(({ name, icon: Icon }) => (
            <Tabs.Trigger key={name} value={name} ref={name === 'Answers' ? answersTab : undefined}>
              <Icon size={17} />
              {name}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
      </div>
      <div className="sample-content">
        <div className="sample-title">
          <h2>{tab === 'Playbook' ? 'Action Playbook' : tab}</h2>
          <span>Sample data</span>
          <p>
            <CalendarDays size={15} /> Oct 1 – 14, 2026
          </p>
        </div>
        <Tabs.Content value="Overview">
          <Overview
            onAnswers={() => {
              setTab('Answers');
              answersTab.current?.focus();
            }}
          />
        </Tabs.Content>
        <Tabs.Content value="Answers">
          <Answers />
        </Tabs.Content>
        <Tabs.Content value="Sources">
          <Sources />
        </Tabs.Content>
        <Tabs.Content value="Playbook">
          <div className="sample-detail">
            <WorkTimeline />
            <p>A change in mentions alone cannot establish what caused it.</p>
          </div>
        </Tabs.Content>
      </div>
    </Tabs.Root>
  );
}

// Print the signup -> first report -> subscribed funnel from GET /api/operator/funnel.
// Usage: OPERATOR_SECRET=... npx tsx scripts/funnel.ts [days] [--url https://cite-scout.com]
// The secret is read from the environment only and is never printed.
export {};
const args = process.argv.slice(2);
const urlFlag = args.indexOf('--url');
const base =
  (urlFlag >= 0 ? args[urlFlag + 1] : process.env.CITESCOUT_URL) ?? 'https://cite-scout.com';
const days = args.find((value, index) => /^\d+$/u.test(value) && index !== urlFlag + 1) ?? '30';
const secret = process.env.OPERATOR_SECRET?.trim();
if (!secret) throw new Error('Set OPERATOR_SECRET in your environment first.');

interface Funnel {
  days: number;
  since: string;
  signedUp: number;
  firstReport: number;
  subscribed: number;
  rates: { signupToFirstReport: number | null; signupToSubscribed: number | null };
  medianHours: { signupToFirstReport: number | null; signupToSubscribed: number | null };
}

const url = new URL('/api/operator/funnel', base);
url.searchParams.set('days', days);
const response = await fetch(url, { headers: { Authorization: `Bearer ${secret}` } });
if (!response.ok) {
  // Status only: the body and request headers are not echoed.
  console.error(`Funnel request failed with HTTP ${String(response.status)}.`);
  process.exit(1);
}
const { data } = (await response.json()) as { data: Funnel };
const percent = (value: number | null) => (value === null ? '-' : `${(value * 100).toFixed(1)}%`);
const hours = (value: number | null) => (value === null ? '-' : `${String(value)} h`);
console.log(`Signups since ${data.since} (${String(data.days)} days)`);
console.table([
  { step: 'Signed up', users: data.signedUp, rate: '100%', medianFromSignup: '-' },
  {
    step: 'First report',
    users: data.firstReport,
    rate: percent(data.rates.signupToFirstReport),
    medianFromSignup: hours(data.medianHours.signupToFirstReport),
  },
  {
    step: 'Subscribed',
    users: data.subscribed,
    rate: percent(data.rates.signupToSubscribed),
    medianFromSignup: hours(data.medianHours.signupToSubscribed),
  },
]);

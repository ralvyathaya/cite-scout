/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backup, DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { analyzeEvidence, compareEvidence } from '../../src/domain/evidence';
import { processDueScans, startScan, readRun, cancelTrial } from '../../src/server/v2/scans';
import { observationPayload, projectPayload, questionRows } from '../../src/server/v2/read-model';
import { deleteAccountData } from '../../src/server/account-deletion';
import { recordPayment } from '../../src/server/v2/payments';
import { clientEvent } from '../../src/server/v2/routes';
import { highlight } from '../../src/client/lib/highlight';

// In-memory SQLite and synthetic provider responses only; never reads credentials or calls a service.
const db = new DatabaseSync(':memory:');
const backupPath = join(tmpdir(), `citescout-synthetic-upgrade-${crypto.randomUUID()}.sqlite`);
let legacyAnswer: Record<string, unknown> | undefined;
let legacySubscription: Record<string, unknown> | undefined;
let subscriptionBefore0016: Record<string, unknown> | undefined;
db.exec('PRAGMA foreign_keys=ON');
for (const name of [
  '0000_careless_selene',
  '0001_sticky_the_hand',
  '0002_citescout_v2',
  '0003_geo_action_loop',
  '0004_geo_analysis',
  '0005_geo_actions',
  '0006_geo_measurement',
  '0007_geo_processing_usage',
  '0008_geo_playbook_recovery',
  '0009_geo_daily_outcomes',
  '0010_tough_gamma_corps',
  '0011_onboarding_suggestions',
  '0012_geo_trial',
  '0013_project_markets',
  '0014_dodo_billing',
  '0015_mcp_tokens',
  '0016_remove_lemonsqueezy',
  '0017_email_preferences',
  '0018_one_trial_per_account',
]) {
  if (name === '0002_citescout_v2')
    db.exec(`
    INSERT INTO users(id,name,email,created_at,updated_at) VALUES('legacy','Legacy','legacy@example.test',1,1);
    INSERT INTO subscriptions(id,user_id,lemon_squeezy_subscription_id,lemon_squeezy_customer_id,lemon_squeezy_store_id,lemon_squeezy_product_id,lemon_squeezy_variant_id,status,test_mode,created_at,updated_at)
    VALUES('legacy-test','legacy','legacy-test','legacy-test','1','pdt_1','pdt_1','active',1,1,1);
    INSERT INTO projects(id,user_id,name,brand_name,canonical_domain,created_at,updated_at) VALUES('legacy','legacy','Legacy','Legacy','legacy.example',1,1);
    INSERT INTO prompts(id,project_id,text,normalized_text,created_at,updated_at) VALUES('legacy','legacy','Legacy question','legacy question',1,1);
    INSERT INTO scan_runs(id,project_id,trigger_type,provider,status,observation_date,created_at) VALUES('legacy','legacy','trial','perplexity','completed','2026-01-01',1);
    INSERT INTO scan_results(id,scan_run_id,project_id,prompt_id,provider,provider_model,observation_date,raw_response_text,citation_data_json,brand_mentioned,context_classification,created_at)
    VALUES('legacy','legacy','legacy','legacy','perplexity','old','2026-01-01','Retained legacy answer','[{"url":"https://legacy.example/docs"}]',1,'mentioned',1);
  `);
  if (name === '0002_citescout_v2') {
    legacyAnswer = db.prepare("SELECT * FROM scan_results WHERE id='legacy'").get();
    legacySubscription = db.prepare("SELECT * FROM subscriptions WHERE id='legacy-test'").get();
    await backup(db, backupPath);
  }
  if (name === '0016_remove_lemonsqueezy') {
    // The retained row is a Dodo subscription (as on staging); the Lemon Squeezy row must be dropped.
    db.exec(`
      UPDATE subscriptions SET billing_provider='dodo' WHERE id='legacy-test';
      INSERT INTO users(id,name,email,created_at,updated_at) VALUES('ls-user','Ls','ls@example.test',1,1);
      INSERT INTO subscriptions(id,user_id,lemon_squeezy_subscription_id,lemon_squeezy_customer_id,lemon_squeezy_store_id,lemon_squeezy_product_id,lemon_squeezy_variant_id,status,test_mode,created_at,updated_at)
      VALUES('ls-row','ls-user','ls-sub','ls-customer','1','1','1','active',1,1,1);
    `);
    subscriptionBefore0016 = db.prepare("SELECT * FROM subscriptions WHERE id='legacy-test'").get();
  }
  if (name === '0007_geo_processing_usage')
    db.exec(`INSERT INTO geo_processing_attempts(id,request_id,kind,provider,input_hash,input_json,state,estimated_cost_usd,created_at,due_at)
      VALUES('retained-processing','retained-request','analysis','workers_ai','retained-hash','{}','failed','0.01',1767225600000,1767225600000)`);
  if (name === '0018_one_trial_per_account') {
    // Simulate an expired GEO trial and an unused pilot grant from before the shared rule.
    db.exec(`
      INSERT INTO users(id,name,email,created_at,updated_at) VALUES('overlap','Test','overlap@example.test',1,1);
      INSERT INTO projects(id,user_id,name,brand_name,canonical_domain,v2_enabled_at,created_at,updated_at)
        VALUES('old-project','overlap','Test','Test','overlap.test',1,1,1);
      INSERT INTO pilot_enrollments(user_id,qualified_at,manual_check_at,role,authority_confirmed,example_verified)
        VALUES('overlap',1,1,'founder',1,1);
      INSERT INTO geo_trials(id,project_id,account_key,domain_key,starts_at,expires_at,baseline_run_id,follow_up_run_id)
        VALUES('expired','old-project','account','domain',1,2,'first','second');
    `);
  }
  db.exec(readFileSync(`migrations/${name}.sql`, 'utf8'));
}
assert.ok(legacyAnswer);
// 0016 renames the provider columns and drops billing_provider, order_id and variant_id; Lemon Squeezy rows are removed.
assert.ok(legacySubscription);
assert.equal(db.prepare("SELECT count(*) AS n FROM subscriptions WHERE id='ls-row'").get()?.n, 0);
const renamed: Record<string, string> = {
  lemon_squeezy_subscription_id: 'dodo_subscription_id',
  lemon_squeezy_customer_id: 'dodo_customer_id',
  lemon_squeezy_store_id: 'dodo_brand_id',
  lemon_squeezy_product_id: 'dodo_product_id',
};
const dropped = ['lemon_squeezy_order_id', 'lemon_squeezy_variant_id', 'billing_provider'];
assert.deepEqual(
  { ...db.prepare("SELECT * FROM subscriptions WHERE id='legacy-test'").get() },
  Object.fromEntries(
    Object.entries(subscriptionBefore0016 ?? {})
      .filter(([column]) => !dropped.includes(column))
      .map(([column, value]) => [renamed[column] ?? column, value]),
  ),
);
const upgradedAnswer = db.prepare("SELECT * FROM scan_results WHERE id='legacy'").get();
assert.ok(upgradedAnswer);
for (const [column, value] of Object.entries(legacyAnswer))
  assert.deepEqual(upgradedAnswer[column], value);
assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
assert.equal(db.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
const restored = new DatabaseSync(backupPath, { readOnly: true });
try {
  assert.deepEqual(
    restored.prepare("SELECT * FROM subscriptions WHERE id='legacy-test'").get(),
    legacySubscription,
  );
  assert.deepEqual(
    restored.prepare("SELECT * FROM scan_results WHERE id='legacy'").get(),
    legacyAnswer,
  );
  assert.equal(
    restored.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='geo_observations'").get()
      ?.n,
    0,
  );
  assert.deepEqual(restored.prepare('PRAGMA foreign_key_check').all(), []);
} finally {
  restored.close();
  await unlink(backupPath);
}
console.log('Synthetic 0000/0001 backup, additive upgrade and pre-upgrade restore verified.');
assert.deepEqual(
  {
    ...db
      .prepare(
        "SELECT usage_date,created_at,estimated_cost_usd FROM geo_processing_attempts WHERE id='retained-processing'",
      )
      .get(),
  },
  {
    usage_date: '2026-01-01',
    created_at: 1767225600000,
    estimated_cost_usd: '0.01',
  },
);
assert.equal(
  db.prepare("SELECT raw_response_text FROM scan_results WHERE id='legacy'").get()
    ?.raw_response_text,
  'Retained legacy answer',
);
assert.ok(db.prepare("SELECT v2_enabled_at FROM projects WHERE id='legacy'").get()?.v2_enabled_at);
class Statement {
  constructor(
    readonly query: string,
    readonly params: SQLInputValue[] = [],
  ) {}
  bind(...values: SQLInputValue[]) {
    return new Statement(this.query, values);
  }
  execute() {
    const statement = db.prepare(this.query);
    const results = statement.all(...this.params);
    const changes = db.prepare('SELECT changes() AS n').get()?.n;
    return { success: true, results, meta: { changes: Number(changes) } };
  }
  all() {
    return Promise.resolve(this.execute());
  }
  run() {
    return this.all();
  }
  first() {
    return Promise.resolve(this.execute().results[0] ?? null);
  }
  raw() {
    return Promise.resolve(this.execute().results.map(Object.values));
  }
}
const adapter = {
  prepare: (query: string) => new Statement(query),
  batch: (statements: Statement[]) => {
    db.exec('BEGIN');
    try {
      const result = statements.map((s) => s.execute());
      db.exec('COMMIT');
      return Promise.resolve(result);
    } catch (error) {
      db.exec('ROLLBACK');
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  },
};
const env = {
  DB: adapter,
  DODO_PAYMENTS_BRAND_ID: '1',
  DODO_PAYMENTS_TEST_MODE: 'false',
  DODO_PAYMENTS_PRODUCTS: JSON.stringify({
    test: { starter: { month: 'pdt_1' } },
    live: { starter: { month: 'pdt_live' } },
  }),
  EXTERNAL_INTEGRATIONS_ENABLED: 'true',
  V2_SCANS_ENABLED: 'true',
  PERPLEXITY_API_KEY: 'synthetic',
  GLOBAL_DAILY_PROVIDER_CALL_CAP: '150',
  PER_USER_MONTHLY_PROVIDER_CALL_CAP: '350',
} as unknown as CloudflareBindings;
const now = new Date('2026-10-08T12:00:00Z');
assert.equal(
  db.prepare("SELECT user_id FROM geo_trials WHERE id='expired'").get()?.user_id,
  'overlap',
);
await assert.rejects(startScan(env, 'overlap', 'baseline', now), /TRIAL_ALREADY_USED/);
assert.equal(
  db.prepare("SELECT count(*) AS n FROM scan_runs WHERE project_id='old-project'").get()?.n,
  0,
);
db.exec("DELETE FROM users WHERE id='overlap'");
assert.equal(db.prepare("SELECT user_id FROM geo_trials WHERE id='expired'").get()?.user_id, null);
// The first request after sign-in must work for both upgraded and new accounts.
const legacyWorkspace = await projectPayload(env, 'legacy');
assert.equal(legacyWorkspace.project?.id, 'legacy');
assert.equal(legacyWorkspace.project.questions[0]?.id, 'legacy');
assert.equal(legacyWorkspace.enrolled, false);
assert.equal(legacyWorkspace.canScan, false);
assert.equal(legacyWorkspace.plan, null);
const retainedTestWorkspace = await projectPayload(
  { ...env, DODO_PAYMENTS_TEST_MODE: 'true' } as CloudflareBindings,
  'legacy',
);
assert.equal(retainedTestWorkspace.canScan, true);
assert.ok(retainedTestWorkspace.plan);
const newWorkspace = await projectPayload(env, 'new-account');
assert.equal(newWorkspace.project, null);
assert.equal(newWorkspace.trial, null);
assert.equal(newWorkspace.usage.today, 0);
assert.equal(
  clientEvent.safeParse({
    name: 'answer_inspected',
    observationId: crypto.randomUUID(),
    sourceKey: 'private@example.com',
  }).success,
  false,
);
assert.equal(
  highlight('  Cedar [1]\n<script>literal</script>', ['Cedar'])
    .map((part) => part.text)
    .join(''),
  '  Cedar [1]\n<script>literal</script>',
);
function seed(user: string) {
  db.prepare('INSERT INTO users(id,name,email,created_at,updated_at) VALUES(?,?,?,?,?)').run(
    user,
    user,
    `${user}@example.test`,
    now.getTime(),
    now.getTime(),
  );
  db.prepare(
    'INSERT INTO projects(id,user_id,name,brand_name,canonical_domain,v2_enabled_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
  ).run(user, user, 'Cedar', 'Cedar', 'cedar.example', now.getTime(), now.getTime(), now.getTime());
  db.prepare(
    'INSERT INTO competitors(id,project_id,name,normalized_name,created_at,updated_at) VALUES(?,?,?,?,?,?)',
  ).run(`${user}-rival`, user, 'Rival', 'rival', now.getTime(), now.getTime());
  for (let i = 0; i < 3; i++)
    db.prepare(
      'INSERT INTO prompts(id,project_id,text,normalized_text,created_at,updated_at) VALUES(?,?,?,?,?,?)',
    ).run(
      `${user}-${String(i)}`,
      user,
      `Buyer question ${String(i)}`,
      `buyer question ${String(i)}`,
      now.getTime(),
      now.getTime(),
    );
  db.prepare(
    "INSERT INTO pilot_enrollments(user_id,qualified_at,manual_check_at,role,authority_confirmed,example_verified) VALUES(?,?,?,'founder',1,1)",
  ).run(user, now.getTime(), now.getTime());
}
let calls = 0;
let fail = false;
const response = () => ({
  id: crypto.randomUUID(),
  status: 'completed',
  model: 'synthetic-model',
  output: [
    {
      type: 'message',
      role: 'assistant',
      content: [{ type: 'output_text', text: 'Cedar is an option. [1]' }],
    },
    {
      type: 'search_results',
      results: [{ id: 1, url: 'https://cedar.example/docs', title: 'Documentation' }],
    },
  ],
});
const originalFetch = globalThis.fetch;
globalThis.fetch = () => {
  calls++;
  return Promise.resolve(fail ? new Response('{}', { status: 503 }) : Response.json(response()));
};
try {
  const legacy = await observationPayload(env, 'legacy', 'legacy');
  assert.equal(legacy?.observation.legacySources.length, 1);
  assert.equal(legacy.previousId, null);
  seed('pilot');
  const run = await startScan(env, 'pilot', 'baseline', now);
  assert.equal(await startScan(env, 'pilot', 'baseline', now), run);
  await Promise.all([processDueScans(env, 20, now), processDueScans(env, 20, now)]);
  assert.equal(calls, 3);
  assert.equal((await readRun(env, 'pilot', run))?.counts.successful, 3);
  const enrollment = db
    .prepare("SELECT followup_due_at FROM pilot_enrollments WHERE user_id='pilot'")
    .get();
  assert.ok(Number(enrollment?.followup_due_at) >= now.getTime() + 3 * 86400000);
  await processDueScans(env, 20, new Date(Number(enrollment?.followup_due_at) + 1000));
  assert.equal(calls, 6);
  assert.equal(
    db.prepare("SELECT trial_state FROM pilot_enrollments WHERE user_id='pilot'").get()
      ?.trial_state,
    'completed',
  );
  const rows = await questionRows(env, 'pilot');
  assert.equal(rows.summary.comparable, 3);
  const id = rows.questions[0]?.latest?.id;
  assert.ok(id);
  const evidence = await observationPayload(env, 'pilot', id);
  assert.ok(evidence?.comparison?.capture?.textParts.length);
  assert.equal(await observationPayload(env, 'someone-else', id), null);
  assert.equal(evidence.observation.capture?.links[0]?.status, 'verified');
  const context = evidence.observation.context;
  assert.ok(context);
  const capture = analyzeEvidence(response(), context);
  assert.equal(
    compareEvidence(
      { id: 'a', context, capture, evidenceVersion: 'v2' },
      { id: 'b', context, capture: { ...capture, model: 'different' }, evidenceVersion: 'v2' },
    ).eligible,
    false,
  );
  assert.throws(() => analyzeEvidence({ ...response(), status: 'incomplete' }, context));
  seed('failure');
  fail = true;
  const failed = await startScan(env, 'failure', 'baseline', now);
  await processDueScans(env, 20, now);
  assert.equal(calls, 9);
  await processDueScans(env, 20, now);
  assert.equal(calls, 9);
  await processDueScans(env, 20, new Date(now.getTime() + 86400000));
  assert.equal(calls, 12);
  assert.equal((await readRun(env, 'failure', failed))?.status, 'failed');
  assert.equal(
    db.prepare("SELECT followup_due_at FROM pilot_enrollments WHERE user_id='failure'").get()
      ?.followup_due_at,
    null,
  );
  seed('capped');
  await startScan(env, 'capped', 'baseline', now);
  await processDueScans({ ...env, GLOBAL_DAILY_PROVIDER_CALL_CAP: '1' }, 20, now);
  assert.equal(calls, 12);
  assert.equal(
    db
      .prepare(
        "SELECT sum(attempts_used) AS n FROM scan_run_items i JOIN scan_runs r ON r.id=i.run_id WHERE r.project_id='capped'",
      )
      .get()?.n,
    0,
  );
  db.exec(readFileSync('scripts/pilot-report.sql', 'utf8'));
  // A refund arriving before a paid webhook must stay excluded after the paid webhook retries.
  db.exec(
    "INSERT INTO subscriptions(id,user_id,dodo_subscription_id,dodo_customer_id,dodo_brand_id,dodo_product_id,status,test_mode,created_at,updated_at) VALUES('s','pilot','s','c','1','pdt_live','active',0,1,1); INSERT INTO billing_webhook_receipts(fingerprint,event_name,resource_type,received_at,processed_at) VALUES('receipt','subscription_payment_refunded','subscription-invoices',1,1)",
  );
  const invoice = {
    status: 'paid',
    refunded: false,
    billing_reason: 'initial',
    total: 1900,
    subtotal: 1900,
    currency: 'USD',
    test_mode: false,
    created_at: now.toISOString(),
  };
  await recordPayment(
    env,
    's',
    'invoice',
    { ...invoice, status: 'refunded', refunded: true },
    'receipt',
  );
  await recordPayment(env, 's', 'invoice', invoice, 'receipt');
  assert.equal(
    db
      .prepare(
        "SELECT json_extract(properties_json,'$.refunded') AS n FROM product_events WHERE dedupe_key='invoice:dodo:invoice'",
      )
      .get()?.n,
    1,
  );
  assert.equal(await deleteAccountData(env, 'failure'), true);
  await cancelTrial(env, 'capped');
  fail = false;
  // The legacy single-engine paid schedule belonged to Lemon Squeezy; Dodo plans run through the GEO path.
  await processDueScans(env, 20, new Date(now.getTime() + 5 * 86400000));
  assert.equal(calls, 12, 'No legacy paid scheduling without Lemon Squeezy');
  assert.equal(
    db
      .prepare(
        'SELECT count(*) AS n FROM provider_call_reservations WHERE user_id IS NULL AND (request_context_json IS NOT NULL OR provider_response_json IS NOT NULL)',
      )
      .get()?.n,
    0,
  );
  const sharedBudgetDay = new Date('2026-11-01T12:00:00Z');
  db.prepare(
    `INSERT INTO provider_call_reservations
    (id,idempotency_key,provider,usage_date,status,reserved_at,item_id,lease_until)
    VALUES('geo-ledger','geo-ledger','dataforseo','2026-11-01','reserved',?,'geo-item',?)`,
  ).run(sharedBudgetDay.getTime() - 600000, sharedBudgetDay.getTime() - 1);
  seed('cross-provider-cap');
  await startScan(env, 'cross-provider-cap', 'baseline', sharedBudgetDay);
  const beforeSharedBudget = calls;
  await processDueScans({ ...env, GLOBAL_DAILY_PROVIDER_CALL_CAP: '1' }, 20, sharedBudgetDay);
  assert.equal(calls, beforeSharedBudget, 'Global cap includes every collector provider');
  assert.equal(
    db.prepare("SELECT status FROM provider_call_reservations WHERE id='geo-ledger'").get()?.status,
    'reserved',
    'Legacy recovery cannot retire a GEO collector lease',
  );
  await cancelTrial(env, 'cross-provider-cap');
  // Two answers succeeded. Exhaust the last one's retry, then check the 72-hour boundary.
  seed('partial');
  const partial = await startScan(env, 'partial', 'baseline', sharedBudgetDay);
  await processDueScans(env, 2, sharedBudgetDay);
  fail = true;
  await processDueScans(env, 1, sharedBudgetDay);
  await processDueScans(env, 1, new Date(sharedBudgetDay.getTime() + 86400000));
  assert.equal((await readRun(env, 'partial', partial))?.status, 'partial');
  fail = false;
  const beforeFollowUp = calls;
  const completed = db.prepare('SELECT completed_at FROM scan_runs WHERE id=?').get(partial);
  const due = Number(completed?.completed_at) + 3 * 86400000;
  assert.equal(
    db.prepare("SELECT followup_due_at FROM pilot_enrollments WHERE user_id='partial'").get()
      ?.followup_due_at,
    due,
  );
  await processDueScans(env, 20, new Date(due - 1));
  assert.equal(calls, beforeFollowUp);
  await processDueScans(env, 20, new Date(due));
  assert.equal(calls - beforeFollowUp, 2, 'Only the two successful prompts should run again');
  assert.equal((await questionRows(env, 'partial')).summary.comparable, 2);
  console.log(
    'V2 self-check passed: migration, trial/retry/caps, concurrent claims, evidence, ownership, refund ordering, cohort SQL and deletion.',
  );
} finally {
  globalThis.fetch = originalFetch;
  db.close();
}

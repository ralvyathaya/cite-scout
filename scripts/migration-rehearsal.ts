/// <reference types="node" />
// Release rehearsal for the D1 migrations, run on local SQLite files only.
// It never reads credentials, never calls Cloudflare and never opens a remote database.
//
//   npm run check:migrations                      synthetic production-shaped data (0001 state)
//   npm run check:migrations -- --export prod.sql an owner-made export, loaded into a temp copy
//   npm run check:migrations -- --sqlite db.sqlite a local D1 file (wrangler --persist-to), backed up first
//   npm run check:migrations -- --seed-sql out.sql [--live-legacy]  synthetic rows for a local D1
//
// Steps: preflight (stop before 0016 deletes a live non-Dodo subscription), backup copy,
// sequential upgrade, counts before/after, relational integrity, restore from the copy.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

type Row = Record<string, unknown>;
const lemonSqueezyRemoval = '0016_remove_lemonsqueezy';
export const migrationNames = readdirSync('migrations')
  .filter((file) => file.endsWith('.sql'))
  .sort()
  .map((file) => file.replace(/\.sql$/u, ''));

// Same bookkeeping table wrangler keeps, so an exported database is read the same way.
function ensureLedger(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS d1_migrations(
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)`);
}

export function appliedMigrations(db: DatabaseSync) {
  ensureLedger(db);
  return new Set(
    db
      .prepare('SELECT name FROM d1_migrations')
      .all()
      .map((row) => String(row.name).replace(/\.sql$/u, '')),
  );
}

export function pendingMigrations(db: DatabaseSync) {
  const applied = appliedMigrations(db);
  return migrationNames.filter((name) => !applied.has(name));
}

function applyMigration(db: DatabaseSync, name: string) {
  // D1 runs each migration file as one unit; a failure leaves the database at the previous step.
  db.exec('BEGIN');
  try {
    db.exec(readFileSync(`migrations/${name}.sql`, 'utf8'));
    db.prepare('INSERT INTO d1_migrations(name) VALUES(?)').run(`${name}.sql`);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw new Error(`Migration ${name} failed: ${String(error)}`, { cause: error });
  }
}

export interface Preflight {
  ok: boolean;
  pending: string[];
  /** Rows 0016 would delete, grouped by test_mode and status. */
  doomedSubscriptions: Row[];
  liveLegacySubscriptions: number;
  doomedReceipts: number;
  reasons: string[];
}

/** Read-only. Run before any pending migration; ok=false is a stop point. */
export function preflight(db: DatabaseSync): Preflight {
  const pending = pendingMigrations(db);
  if (!pending.includes(lemonSqueezyRemoval))
    return {
      ok: true,
      pending,
      doomedSubscriptions: [],
      liveLegacySubscriptions: 0,
      doomedReceipts: 0,
      reasons: [`${lemonSqueezyRemoval} is already applied; nothing left for it to delete.`],
    };
  const columns = db
    .prepare("SELECT name FROM pragma_table_info('subscriptions')")
    .all()
    .map((row) => row.name);
  // Before 0014 there is no billing_provider column: every row is a Lemon Squeezy row, and 0014
  // labels it 'lemonsqueezy', so 0016 will delete all of them.
  const legacy = columns.includes('billing_provider') ? "billing_provider <> 'dodo'" : '1=1';
  const doomedSubscriptions = db
    .prepare(
      `SELECT test_mode, status, count(*) AS n FROM subscriptions WHERE ${legacy} GROUP BY test_mode, status ORDER BY test_mode, status`,
    )
    .all();
  const liveLegacySubscriptions = doomedSubscriptions
    .filter((row) => Number(row.test_mode) === 0)
    .reduce((sum, row) => sum + Number(row.n), 0);
  const doomedReceipts = Number(
    db.prepare("SELECT count(*) AS n FROM billing_webhook_receipts WHERE provider <> 'dodo'").get()
      ?.n,
  );
  const reasons = liveLegacySubscriptions
    ? [
        `STOP: ${String(liveLegacySubscriptions)} live (test_mode=0) non-Dodo subscription row(s) would be deleted by ${lemonSqueezyRemoval}. Resolve them with the owner before migrating.`,
      ]
    : [];
  return {
    ok: liveLegacySubscriptions === 0,
    pending,
    doomedSubscriptions,
    liveLegacySubscriptions,
    doomedReceipts,
    reasons,
  };
}

export function tableCounts(db: DatabaseSync) {
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('d1_migrations','_cf_KV','_cf_METADATA') ORDER BY name",
    )
    .all()
    .map((row) => String(row.name));
  return Object.fromEntries(
    tables.map((table) => [
      table,
      Number(db.prepare(`SELECT count(*) AS n FROM "${table}"`).get()?.n),
    ]),
  ) as Record<string, number>;
}

export function integrity(db: DatabaseSync) {
  return {
    integrity: String(db.prepare('PRAGMA integrity_check').get()?.integrity_check),
    foreignKeys: db.prepare('PRAGMA foreign_key_check').all(),
    orphanSubscriptions: Number(
      db
        .prepare(
          'SELECT count(*) AS n FROM subscriptions s WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = s.user_id)',
        )
        .get()?.n,
    ),
  };
}

function schema(db: DatabaseSync) {
  return db
    .prepare(
      "SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
    )
    .all();
}

export interface UpgradeReport {
  applied: string[];
  before: Record<string, number>;
  after: Record<string, number>;
}

/** Preflight first; throws at the stop point without touching any row. */
export function upgrade(db: DatabaseSync): UpgradeReport {
  const check = preflight(db);
  if (!check.ok) throw new Error(check.reasons.join(' '));
  const before = tableCounts(db);
  for (const name of check.pending) {
    applyMigration(db, name);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [], `FK check after ${name}`);
  }
  return { applied: check.pending, before, after: tableCounts(db) };
}

function open(path: string) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys=ON');
  return db;
}

// Synthetic rows shaped like production at 0001: one account per table that existed then.
function seedSql(liveLegacy: boolean) {
  const t = Date.UTC(2026, 9, 1);
  const live = `INSERT INTO subscriptions(id,user_id,lemon_squeezy_subscription_id,lemon_squeezy_customer_id,lemon_squeezy_store_id,lemon_squeezy_product_id,lemon_squeezy_variant_id,status,renews_at,test_mode,created_at,updated_at) VALUES
      ('sub-b','u-b','ls-sub-b','ls-cus-b','1','1','1','active',${String(t + 30 * 86_400_000)},0,${String(t)},${String(t)});`;
  return `
    INSERT INTO users(id,name,email,email_verified,created_at,updated_at) VALUES
      ('u-a','A','a@example.test',1,${String(t)},${String(t)}),
      ('u-b','B','b@example.test',1,${String(t)},${String(t)}),
      ('u-c','C','c@example.test',0,${String(t)},${String(t)});
    INSERT INTO accounts(id,account_id,provider_id,user_id,created_at,updated_at) VALUES
      ('acc-a','u-a','credential','u-a',${String(t)},${String(t)}),
      ('acc-b','u-b','credential','u-b',${String(t)},${String(t)});
    INSERT INTO sessions(id,expires_at,token,created_at,updated_at,user_id) VALUES
      ('ses-a',${String(t + 86_400_000)},'tok-a',${String(t)},${String(t)},'u-a');
    INSERT INTO verifications(id,identifier,value,expires_at,created_at,updated_at) VALUES
      ('ver-c','c@example.test','code',${String(t + 600_000)},${String(t)},${String(t)});
    INSERT INTO projects(id,user_id,name,brand_name,canonical_domain,trial_scan_reserved_at,trial_scan_completed_at,created_at,updated_at) VALUES
      ('p-a','u-a','Alpha','Alpha','alpha.example',${String(t)},${String(t)},${String(t)},${String(t)}),
      ('p-b','u-b','Beta','Beta','beta.example',NULL,NULL,${String(t)},${String(t)});
    INSERT INTO competitors(id,project_id,name,normalized_name,created_at,updated_at) VALUES
      ('c-a','p-a','Rival','rival',${String(t)},${String(t)});
    INSERT INTO prompts(id,project_id,text,normalized_text,created_at,updated_at) VALUES
      ('q-a1','p-a','Best alpha tool','best alpha tool',${String(t)},${String(t)}),
      ('q-a2','p-a','Alpha alternatives','alpha alternatives',${String(t)},${String(t)}),
      ('q-b1','p-b','Best beta tool','best beta tool',${String(t)},${String(t)});
    INSERT INTO scan_runs(id,project_id,trigger_type,provider,status,observation_date,attempted_count,successful_count,created_at) VALUES
      ('r-a','p-a','trial','perplexity','completed','2026-10-01',2,2,${String(t)});
    INSERT INTO scan_results(id,scan_run_id,project_id,prompt_id,provider,provider_model,observation_date,raw_response_text,citation_data_json,brand_mentioned,context_classification,created_at) VALUES
      ('sr-a1','r-a','p-a','q-a1','perplexity','sonar','2026-10-01','Alpha is listed.','[{"url":"https://alpha.example"}]',1,'mentioned',${String(t)}),
      ('sr-a2','r-a','p-a','q-a2','perplexity','sonar','2026-10-01','No mention.','[]',0,'not_mentioned',${String(t)});
    INSERT INTO provider_call_reservations(id,idempotency_key,user_id,project_id,prompt_id,scan_run_id,provider,usage_date,status,reserved_at,completed_at) VALUES
      ('res-a1','idem-a1','u-a','p-a','q-a1','r-a','perplexity','2026-10-01','completed',${String(t)},${String(t)}),
      ('res-a2','idem-a2','u-a','p-a','q-a2','r-a','perplexity','2026-10-01','completed',${String(t)},${String(t)});
    INSERT INTO rate_limits(key,window_started_at,count,expires_at) VALUES ('scan:u-a',${String(t)},1,${String(t + 60_000)});
    INSERT INTO subscriptions(id,user_id,lemon_squeezy_subscription_id,lemon_squeezy_customer_id,lemon_squeezy_store_id,lemon_squeezy_product_id,lemon_squeezy_variant_id,status,ends_at,test_mode,created_at,updated_at) VALUES
      ('sub-a','u-a','ls-sub-a','ls-cus-a','1','1','1','expired',${String(t)},1,${String(t)},${String(t)});
    INSERT INTO billing_webhook_receipts(fingerprint,event_name,resource_type,resource_id,received_at,processed_at) VALUES
      ('ls:1','subscription_created','subscriptions','ls-sub-a',${String(t)},${String(t)}),
      ('ls:2','subscription_expired','subscriptions','ls-sub-a',${String(t)},${String(t)});
    ${liveLegacy ? live : ''}
  `;
}

function databaseAt0001(path: string, liveLegacy: boolean) {
  const db = open(path);
  ensureLedger(db);
  for (const name of migrationNames.slice(0, 2)) applyMigration(db, name);
  db.exec(seedSql(liveLegacy));
  return db;
}

async function rehearse(db: DatabaseSync, dir: string, label: string) {
  const backupPath = join(dir, `${label}-backup.sqlite`);
  const schemaBefore = schema(db);
  const check = preflight(db);
  console.log(`[${label}] preflight`, JSON.stringify(check));
  assert.equal(check.ok, true, check.reasons.join(' '));
  await backup(db, backupPath);
  const first = upgrade(db);
  const health = integrity(db);
  assert.equal(health.integrity, 'ok');
  assert.deepEqual(health.foreignKeys, []);
  assert.equal(health.orphanSubscriptions, 0);
  assert.deepEqual(pendingMigrations(db), []);
  const subscriptionColumns = db
    .prepare("SELECT name FROM pragma_table_info('subscriptions')")
    .all()
    .map((row) => String(row.name));
  assert.ok(subscriptionColumns.includes('dodo_subscription_id'));
  assert.ok(!subscriptionColumns.some((column) => column.startsWith('lemon_squeezy')));
  console.log(`[${label}] applied ${String(first.applied.length)} migration(s)`);
  console.table(
    Object.keys({ ...first.before, ...first.after })
      .sort()
      .map((table) => ({
        table,
        before: first.before[table] ?? '-',
        after: first.after[table] ?? '-',
      })),
  );

  // Recovery: the copy taken before the upgrade must still be the pre-upgrade database,
  // and the same upgrade must succeed again on it (rollback = restore copy, then retry).
  const restored = open(backupPath);
  try {
    assert.deepEqual(schema(restored), schemaBefore, 'restored schema equals pre-upgrade schema');
    assert.deepEqual(tableCounts(restored), first.before, 'restored counts equal pre-upgrade');
    assert.equal(integrity(restored).integrity, 'ok');
    const second = upgrade(restored);
    assert.deepEqual(second.after, first.after, 'retry on restored copy gives the same counts');
  } finally {
    restored.close();
  }
  console.log(`[${label}] restore from copy and retry verified`);
  return first;
}

async function main() {
  const dir = mkdtempSync(join(tmpdir(), 'citescout-migration-rehearsal-'));
  try {
    // Writes the synthetic 0001 rows as SQL, to seed a local D1 (wrangler --local --persist-to).
    const seedIndex = process.argv.indexOf('--seed-sql');
    if (seedIndex > -1) {
      const out = process.argv[seedIndex + 1];
      if (!out) throw new Error('--seed-sql needs an output path');
      writeFileSync(out, seedSql(process.argv.includes('--live-legacy')));
      return;
    }
    const exportIndex = process.argv.indexOf('--export');
    const fileIndex = process.argv.indexOf('--sqlite');
    if (exportIndex > -1 || fileIndex > -1) {
      const file = process.argv[Math.max(exportIndex, fileIndex) + 1];
      if (!file) throw new Error('--export/--sqlite needs an input path');
      // The input is only read: an export is loaded into a temp database, a SQLite file is copied.
      const copy = join(dir, 'copy.sqlite');
      if (fileIndex > -1) {
        // Online backup, not a file copy: a local D1 keeps recent writes in its -wal file.
        const source = new DatabaseSync(file, { readOnly: true });
        try {
          await backup(source, copy);
        } finally {
          source.close();
        }
      }
      const dump = exportIndex > -1 ? readFileSync(file, 'utf8') : '';
      // An export lists tables alphabetically, so foreign keys are checked only after loading.
      const db = new DatabaseSync(copy, { enableForeignKeyConstraints: false });
      try {
        if (dump) db.exec(dump);
        assert.deepEqual(
          db.prepare('PRAGMA foreign_key_check').all(),
          [],
          'input has no FK errors',
        );
        db.exec('PRAGMA foreign_keys=ON');
        const check = preflight(db);
        if (!check.ok) {
          console.error(JSON.stringify(check, null, 2));
          process.exitCode = 2;
          return;
        }
        await rehearse(db, dir, 'copy');
      } finally {
        db.close();
      }
      return;
    }

    // Case 1: production-shaped data with only an ended test-mode Lemon Squeezy row.
    const clean = databaseAt0001(join(dir, 'clean.sqlite'), false);
    const report = await rehearse(clean, dir, 'synthetic');
    assert.equal(report.applied.length, migrationNames.length - 2);
    assert.equal(report.after.subscriptions, 0, 'the Lemon Squeezy row is removed by 0016');
    assert.equal(report.after.billing_webhook_receipts, 0, 'non-Dodo receipts are removed');
    assert.equal(report.after.project_markets, report.before.projects, '0013 backfills a market');
    for (const table of [
      'users',
      'accounts',
      'sessions',
      'verifications',
      'projects',
      'competitors',
      'prompts',
      'scan_runs',
      'scan_results',
      'provider_call_reservations',
      'rate_limits',
    ])
      assert.equal(report.after[table], report.before[table], `${table} rows are preserved`);
    clean.close();

    // Case 2: a live Lemon Squeezy subscription must stop the release before any migration runs.
    const blocked = databaseAt0001(join(dir, 'blocked.sqlite'), true);
    const before = tableCounts(blocked);
    const check = preflight(blocked);
    assert.equal(check.ok, false);
    assert.equal(check.liveLegacySubscriptions, 1);
    assert.throws(() => upgrade(blocked), /STOP/u);
    assert.deepEqual(tableCounts(blocked), before, 'stop point leaves every row in place');
    assert.equal(pendingMigrations(blocked).length, migrationNames.length - 2);
    blocked.close();
    console.log('[blocked] live non-Dodo subscription stopped the release before 0002');
    console.log(
      `Migration rehearsal passed: 0000->${String(migrationNames.at(-1))} on synthetic SQLite.`,
    );
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Windows keeps a file locked while a failed run still holds it open; keep the real error.
      console.warn(`Temp rehearsal files left in ${dir}`);
    }
  }
}

await main();

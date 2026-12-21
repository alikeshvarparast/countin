import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const FRESH = "/tmp/countin-f6-fresh.db";
const PROD_COPY = "/tmp/countin-f6-prod-copy.db";
const LIVE = path.join(process.cwd(), "data", "countin.db");
const CORE_TABLES = ["users", "communities", "memberships", "weekly_events", "ledger_entries"] as const;

function rmDb(file: string) {
  for (const suffix of ["", "-wal", "-shm"]) {
    const target = `${file}${suffix}`;
    if (fs.existsSync(target)) fs.unlinkSync(target);
  }
}

function runMigrate(dbPath: string) {
  const result = spawnSync("npx", ["tsx", "scripts/migrate.ts"], {
    cwd: process.cwd(),
    env: { ...process.env, COUNTIN_DB_PATH: dbPath },
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`db:migrate failed for ${dbPath}\n${result.stdout}\n${result.stderr}`);
  }
  return `${result.stdout}${result.stderr}`.trim();
}

function open(dbPath: string) {
  const sqlite = new Database(dbPath);
  sqlite.pragma("foreign_keys = ON");
  return sqlite;
}

function assertChecks(sqlite: Database.Database, label: string) {
  const integrity = sqlite.pragma("integrity_check", { simple: true });
  if (integrity !== "ok") throw new Error(`${label}: integrity_check=${String(integrity)}`);
  const fk = sqlite.pragma("foreign_key_check") as unknown[];
  if (fk.length > 0) throw new Error(`${label}: foreign_key_check failed (${fk.length})`);
}

function tableNames(sqlite: Database.Database) {
  return (
    sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as {
      name: string;
    }[]
  ).map((r) => r.name);
}

function counts(sqlite: Database.Database) {
  const out: Record<string, number> = {};
  for (const table of CORE_TABLES) {
    out[table] = (sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  }
  return out;
}

function migrationRows(sqlite: Database.Database) {
  return sqlite.prepare('SELECT hash, created_at FROM "__drizzle_migrations" ORDER BY created_at').all() as {
    hash: string;
    created_at: number;
  }[];
}

async function cloneProd() {
  if (!fs.existsSync(LIVE)) throw new Error(`Live DB missing at ${LIVE}`);
  const source = new Database(LIVE, { readonly: true, fileMustExist: true });
  try {
    await source.backup(PROD_COPY);
  } finally {
    source.close();
  }
}

async function main() {
  const liveBefore = fs.existsSync(LIVE)
    ? { size: fs.statSync(LIVE).size, mtimeMs: fs.statSync(LIVE).mtimeMs }
    : null;

  rmDb(FRESH);
  rmDb(PROD_COPY);

  console.log("1) fresh migrate");
  console.log(runMigrate(FRESH));
  const fresh = open(FRESH);
  try {
    const tables = tableNames(fresh);
    for (const required of [...CORE_TABLES, "__drizzle_migrations"]) {
      if (!tables.includes(required)) throw new Error(`fresh DB missing table ${required}`);
    }
    assertChecks(fresh, "fresh");
    const firstMigrations = migrationRows(fresh);
    if (firstMigrations.length < 1) throw new Error("fresh DB has no migration rows");
    console.log(`   tables=${tables.length} migrations=${firstMigrations.length}`);
  } finally {
    fresh.close();
  }

  console.log("   second migrate (idempotent)");
  console.log(runMigrate(FRESH));
  const freshAgain = open(FRESH);
  try {
    assertChecks(freshAgain, "fresh-second");
    console.log(`   migrations=${migrationRows(freshAgain).length}`);
  } finally {
    freshAgain.close();
  }

  console.log("2) prod copy baseline + upgrade");
  await cloneProd();
  const before = open(PROD_COPY);
  const beforeCounts = counts(before);
  before.close();
  console.log(runMigrate(PROD_COPY));
  console.log("   second migrate (idempotent)");
  console.log(runMigrate(PROD_COPY));
  const prod = open(PROD_COPY);
  try {
    assertChecks(prod, "prod-copy");
    const afterCounts = counts(prod);
    for (const table of CORE_TABLES) {
      if (afterCounts[table] !== beforeCounts[table]) {
        throw new Error(`prod copy ${table} count changed ${beforeCounts[table]} -> ${afterCounts[table]}`);
      }
    }
    const applied = migrationRows(prod);
    if (applied.length < 2) throw new Error(`prod copy expected baseline+indexes, got ${applied.length}`);
    console.log("   counts", afterCounts);
    console.log(`   migrations=${applied.length}`);
  } finally {
    prod.close();
  }

  console.log("3) transaction rollback");
  const txDb = open(FRESH);
  try {
    txDb.exec(`
      INSERT INTO users (id, name, email, password_hash, telegram_username, created_at)
      VALUES ('u-f6', 'F6', 'f6@example.test', 'x', 'f6user', 1)
    `);
    txDb.exec(`
      INSERT INTO communities (id, name, slug, timezone, currency, uid, invite_token, is_public, created_by_id, created_at)
      VALUES ('c-f6', 'F6 Club', 'f6-club', 'America/Toronto', 'CAD', 'F6UID1', 'invite-f6', 0, 'u-f6', 1)
    `);
    txDb.exec(`
      INSERT INTO memberships (id, community_id, user_id, role, status, created_at, updated_at)
      VALUES ('m-f6', 'c-f6', 'u-f6', 'owner', 'approved', 1, 1)
    `);
    const beforeMembers = (txDb.prepare("SELECT COUNT(*) AS n FROM memberships").get() as { n: number }).n;
    try {
      const rollback = txDb.transaction(() => {
        txDb.prepare("DELETE FROM memberships WHERE id = ?").run("m-f6");
        txDb
          .prepare(
            "INSERT INTO memberships (id, community_id, user_id, role, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
          )
          .run("m-f6-b", "c-f6", "u-f6", "member", "approved", 1, 1);
        throw new Error("forced rollback");
      });
      rollback();
      throw new Error("transaction should have thrown");
    } catch (err) {
      if (!(err instanceof Error) || err.message !== "forced rollback") throw err;
    }
    const afterMembers = (txDb.prepare("SELECT COUNT(*) AS n FROM memberships").get() as { n: number }).n;
    const original = txDb.prepare("SELECT id FROM memberships WHERE id = ?").get("m-f6");
    const inserted = txDb.prepare("SELECT id FROM memberships WHERE id = ?").get("m-f6-b");
    if (afterMembers !== beforeMembers || !original || inserted) {
      throw new Error("transaction rollback did not restore membership rows");
    }
    console.log("   rollback restored prior delete/insert");
  } finally {
    txDb.close();
  }

  rmDb(FRESH);
  rmDb(PROD_COPY);
  for (const extra of fs.readdirSync("/tmp").filter((name) => name.startsWith("countin-f6-"))) {
    fs.unlinkSync(path.join("/tmp", extra));
  }

  if (liveBefore) {
    const liveAfter = { size: fs.statSync(LIVE).size, mtimeMs: fs.statSync(LIVE).mtimeMs };
    if (liveAfter.size !== liveBefore.size || liveAfter.mtimeMs !== liveBefore.mtimeMs) {
      throw new Error("live countin.db changed during verification");
    }
  }

  console.log("verify-f6-db: ok");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

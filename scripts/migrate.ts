import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { LEGACY_DB_FILE } from "../lib/brand";
import { resolveCountinDbPath } from "../lib/db/path";
import { createCommunityUid, createInviteToken } from "../lib/id";

const migrationsFolder = path.join(process.cwd(), "drizzle");

function dbFileHasData(file: string) {
  return fs.existsSync(file) && fs.statSync(file).size > 0;
}

function tableExists(sqlite: Database.Database, name: string) {
  const row = sqlite
    .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name) as { ok: number } | undefined;
  return Boolean(row);
}

function hasColumn(sqlite: Database.Database, table: string, column: string) {
  const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return cols.some((c) => c.name === column);
}

function assertIntegrity(sqlite: Database.Database, label: string) {
  const integrity = sqlite.pragma("integrity_check", { simple: true });
  if (integrity !== "ok") {
    throw new Error(`${label}: integrity_check failed: ${String(integrity)}`);
  }
  const fk = sqlite.pragma("foreign_key_check") as unknown[];
  if (Array.isArray(fk) && fk.length > 0) {
    throw new Error(`${label}: foreign_key_check failed (${fk.length} rows)`);
  }
}

async function adoptLegacyDatabase(dbPath: string) {
  if (process.env.COUNTIN_DB_PATH) return;
  const dataDir = path.join(process.cwd(), "data");
  const legacyPath = path.join(dataDir, LEGACY_DB_FILE);
  if (dbFileHasData(dbPath) || !dbFileHasData(legacyPath)) return;

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const source = new Database(legacyPath);
  try {
    source.pragma("wal_checkpoint(TRUNCATE)");
    if (fs.existsSync(dbPath) && fs.statSync(dbPath).size === 0) fs.unlinkSync(dbPath);
    await source.backup(dbPath);
  } finally {
    source.close();
  }

  const dest = new Database(dbPath);
  try {
    dest.pragma("foreign_keys = ON");
    assertIntegrity(dest, "legacy adoption");
  } finally {
    dest.close();
  }
}

function ensureLegacySchema(sqlite: Database.Database) {
  sqlite.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  telegram_username TEXT NOT NULL,
  telegram_chat_id TEXT,
  telegram_link_token TEXT,
  whatsapp_phone TEXT,
  payment_info TEXT,
  image_url TEXT,
  password_reset_token TEXT,
  password_reset_expires INTEGER,
  platform_role TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS communities (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT,
  location TEXT,
  timezone TEXT NOT NULL DEFAULT 'America/Toronto',
  currency TEXT NOT NULL DEFAULT 'CAD',
  uid TEXT,
  image_url TEXT,
  invite_token TEXT,
  is_public INTEGER NOT NULL DEFAULT 0,
  created_by_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS communities_created_by_idx ON communities(created_by_id);

CREATE TABLE IF NOT EXISTS memberships (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL DEFAULT 'member',
  status TEXT NOT NULL DEFAULT 'pending',
  ledger_accepted_at INTEGER,
  chat_muted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS memberships_community_user_uidx ON memberships(community_id, user_id);
CREATE INDEX IF NOT EXISTS memberships_user_idx ON memberships(user_id);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  community_id TEXT,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  href TEXT,
  read_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON notifications(user_id, created_at);
CREATE INDEX IF NOT EXISTS notifications_user_unread_idx ON notifications(user_id, read_at);

CREATE TABLE IF NOT EXISTS notification_deliveries (
  id TEXT PRIMARY KEY,
  notification_id TEXT NOT NULL REFERENCES notifications(id),
  channel TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  provider_message_id TEXT,
  last_error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_retry_at INTEGER,
  created_at INTEGER NOT NULL,
  sent_at INTEGER
);
CREATE INDEX IF NOT EXISTS deliveries_notification_idx ON notification_deliveries(notification_id);
CREATE INDEX IF NOT EXISTS deliveries_retry_idx ON notification_deliveries(status, next_retry_at);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_endpoint_uidx ON push_subscriptions(endpoint);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON push_subscriptions(user_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  meta TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_community_created_idx ON audit_logs(community_id, created_at);

CREATE TABLE IF NOT EXISTS weekly_events (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id),
  title TEXT NOT NULL,
  location TEXT,
  starts_at INTEGER,
  duration_minutes INTEGER,
  has_time INTEGER NOT NULL DEFAULT 1,
  min_players INTEGER NOT NULL DEFAULT 10,
  max_players INTEGER,
  rsvp_deadline_at INTEGER,
  status TEXT NOT NULL DEFAULT 'open',
  total_cost_cents INTEGER,
  payment_mode TEXT NOT NULL DEFAULT 'postpay',
  payment_info TEXT,
  collector_user_id TEXT,
  payment_requested_at INTEGER,
  created_by_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS weekly_events_community_idx ON weekly_events(community_id, starts_at);

CREATE TABLE IF NOT EXISTS polls (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL UNIQUE REFERENCES weekly_events(id),
  question TEXT NOT NULL,
  closes_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS poll_options (
  id TEXT PRIMARY KEY,
  poll_id TEXT NOT NULL REFERENCES polls(id),
  label TEXT NOT NULL,
  starts_at INTEGER
);
CREATE INDEX IF NOT EXISTS poll_options_poll_idx ON poll_options(poll_id);

CREATE TABLE IF NOT EXISTS votes (
  id TEXT PRIMARY KEY,
  option_id TEXT NOT NULL REFERENCES poll_options(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS votes_option_user_uidx ON votes(option_id, user_id);

CREATE TABLE IF NOT EXISTS rsvps (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES weekly_events(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS rsvps_event_user_uidx ON rsvps(event_id, user_id);

CREATE TABLE IF NOT EXISTS seasons (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id),
  name TEXT NOT NULL,
  location TEXT,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  weekdays TEXT NOT NULL,
  time_local TEXT NOT NULL,
  duration_minutes INTEGER,
  regular_price_cents INTEGER NOT NULL DEFAULT 0,
  occasional_price_cents INTEGER,
  occasional_premium_percent INTEGER,
  prepaid_session_count INTEGER,
  payment_period_weeks INTEGER,
  first_payment_extra_weeks INTEGER NOT NULL DEFAULT 0,
  payment_info TEXT,
  collector_user_id TEXT,
  payment_requested_at INTEGER,
  home_visible_weeks INTEGER NOT NULL DEFAULT 4,
  min_players INTEGER NOT NULL DEFAULT 10,
  signup_closes_at INTEGER,
  status TEXT NOT NULL DEFAULT 'signup',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS seasons_community_idx ON seasons(community_id);

CREATE TABLE IF NOT EXISTS season_signups (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  intent TEXT NOT NULL DEFAULT 'agree',
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS season_signups_season_user_uidx ON season_signups(season_id, user_id);

CREATE TABLE IF NOT EXISTS contracts (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  prepaid INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS contracts_season_user_uidx ON contracts(season_id, user_id);

CREATE TABLE IF NOT EXISTS season_payment_installments (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  installment_index INTEGER NOT NULL,
  weeks_json TEXT NOT NULL,
  label TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  due_at INTEGER,
  status TEXT NOT NULL DEFAULT 'planned',
  requested_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS season_payment_installments_season_idx_uidx
  ON season_payment_installments(season_id, installment_index);
CREATE INDEX IF NOT EXISTS season_payment_installments_season_idx
  ON season_payment_installments(season_id);

CREATE TABLE IF NOT EXISTS season_sessions (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  community_id TEXT NOT NULL REFERENCES communities(id),
  starts_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS season_sessions_season_idx ON season_sessions(season_id, starts_at);
CREATE INDEX IF NOT EXISTS season_sessions_community_idx ON season_sessions(community_id, starts_at);

CREATE TABLE IF NOT EXISTS session_slots (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES season_sessions(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  invited_by_id TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS session_slots_session_user_uidx ON session_slots(session_id, user_id);
CREATE INDEX IF NOT EXISTS session_slots_session_idx ON session_slots(session_id);

CREATE TABLE IF NOT EXISTS invitations (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES season_sessions(id),
  from_user_id TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,
  to_user_id TEXT REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'open',
  payment_info TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS invitations_session_idx ON invitations(session_id, status);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id),
  from_user_id TEXT NOT NULL REFERENCES users(id),
  to_user_id TEXT NOT NULL REFERENCES users(id),
  amount_cents INTEGER NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  weekly_event_id TEXT REFERENCES weekly_events(id),
  session_id TEXT REFERENCES season_sessions(id),
  season_id TEXT REFERENCES seasons(id),
  season_payment_installment_id TEXT,
  installment_index INTEGER,
  external_payment_id TEXT,
  claimed_at INTEGER,
  settled_at INTEGER,
  settled_by_id TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ledger_community_idx ON ledger_entries(community_id, status);
CREATE INDEX IF NOT EXISTS ledger_from_idx ON ledger_entries(from_user_id);
CREATE INDEX IF NOT EXISTS ledger_to_idx ON ledger_entries(to_user_id);

CREATE TABLE IF NOT EXISTS payment_methods (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id),
  label TEXT NOT NULL,
  details TEXT NOT NULL,
  created_by_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS payment_methods_community_idx ON payment_methods(community_id);

CREATE TABLE IF NOT EXISTS event_waitlist (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES weekly_events(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS event_waitlist_event_user_uidx ON event_waitlist(event_id, user_id);
CREATE INDEX IF NOT EXISTS event_waitlist_event_idx ON event_waitlist(event_id, created_at);

CREATE TABLE IF NOT EXISTS presence_cancel_requests (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES weekly_events(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  decided_by_id TEXT REFERENCES users(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS presence_cancel_event_user_uidx ON presence_cancel_requests(event_id, user_id);
CREATE INDEX IF NOT EXISTS presence_cancel_event_status_idx ON presence_cancel_requests(event_id, status, created_at);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  reply_to_id TEXT,
  edited_at INTEGER,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_community_created_idx ON chat_messages(community_id, created_at);

CREATE TABLE IF NOT EXISTS chat_reactions (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL REFERENCES chat_messages(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  emoji TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS chat_reactions_message_user_emoji_uidx ON chat_reactions(message_id, user_id, emoji);

CREATE TABLE IF NOT EXISTS chat_reads (
  community_id TEXT NOT NULL REFERENCES communities(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  last_read_at INTEGER NOT NULL,
  PRIMARY KEY (community_id, user_id)
);

CREATE TABLE IF NOT EXISTS club_polls (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id),
  question TEXT NOT NULL,
  created_by_id TEXT NOT NULL REFERENCES users(id),
  closes_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS club_polls_community_idx ON club_polls(community_id, created_at);

CREATE TABLE IF NOT EXISTS club_poll_options (
  id TEXT PRIMARY KEY,
  poll_id TEXT NOT NULL REFERENCES club_polls(id),
  label TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS club_poll_options_poll_idx ON club_poll_options(poll_id);

CREATE TABLE IF NOT EXISTS club_poll_votes (
  id TEXT PRIMARY KEY,
  option_id TEXT NOT NULL REFERENCES club_poll_options(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS club_poll_votes_option_user_uidx ON club_poll_votes(option_id, user_id);

CREATE TABLE IF NOT EXISTS vote_logs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  poll_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  option_id TEXT,
  previous_option_id TEXT,
  action TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS vote_logs_poll_idx ON vote_logs(kind, poll_id, created_at);

CREATE TABLE IF NOT EXISTS poll_suggestions (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  poll_id TEXT NOT NULL,
  label TEXT NOT NULL,
  suggested_by_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS poll_suggestions_poll_idx ON poll_suggestions(kind, poll_id);

CREATE TABLE IF NOT EXISTS event_guests (
  id TEXT PRIMARY KEY,
  weekly_event_id TEXT REFERENCES weekly_events(id),
  session_id TEXT REFERENCES season_sessions(id),
  host_user_id TEXT NOT NULL REFERENCES users(id),
  label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS event_guests_weekly_idx ON event_guests(weekly_event_id);
CREATE INDEX IF NOT EXISTS event_guests_session_idx ON event_guests(session_id);

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'support',
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS support_tickets_status_idx ON support_tickets(status, updated_at);
CREATE INDEX IF NOT EXISTS support_tickets_user_idx ON support_tickets(user_id, created_at);

CREATE TABLE IF NOT EXISTS support_messages (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id),
  author_id TEXT REFERENCES users(id),
  author_kind TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS support_messages_ticket_idx ON support_messages(ticket_id, created_at);
`);

  const addColumn = (table: string, column: string, ddl: string) => {
    if (!hasColumn(sqlite, table, column)) sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  };

  addColumn("users", "image_url", "image_url TEXT");
  addColumn("users", "password_reset_token", "password_reset_token TEXT");
  addColumn("users", "password_reset_expires", "password_reset_expires INTEGER");
  addColumn("users", "platform_role", "platform_role TEXT");
  addColumn("users", "payment_info", "payment_info TEXT");
  addColumn("communities", "image_url", "image_url TEXT");
  addColumn("communities", "uid", "uid TEXT");
  addColumn("communities", "invite_token", "invite_token TEXT");
  addColumn("communities", "is_public", "is_public INTEGER NOT NULL DEFAULT 0");
  addColumn("chat_messages", "reply_to_id", "reply_to_id TEXT");
  addColumn("chat_messages", "edited_at", "edited_at INTEGER");
  addColumn("chat_messages", "deleted_at", "deleted_at INTEGER");
  addColumn("weekly_events", "payment_mode", "payment_mode TEXT NOT NULL DEFAULT 'postpay'");
  addColumn("weekly_events", "payment_info", "payment_info TEXT");
  addColumn("weekly_events", "collector_user_id", "collector_user_id TEXT");
  addColumn("weekly_events", "duration_minutes", "duration_minutes INTEGER");
  addColumn("weekly_events", "has_time", "has_time INTEGER NOT NULL DEFAULT 1");
  addColumn("weekly_events", "max_players", "max_players INTEGER");
  addColumn("weekly_events", "payment_requested_at", "payment_requested_at INTEGER");
  addColumn("ledger_entries", "claimed_at", "claimed_at INTEGER");
  addColumn("ledger_entries", "season_id", "season_id TEXT");
  addColumn("ledger_entries", "season_payment_installment_id", "season_payment_installment_id TEXT");
  addColumn("ledger_entries", "installment_index", "installment_index INTEGER");
  addColumn("seasons", "occasional_price_cents", "occasional_price_cents INTEGER");
  addColumn("seasons", "occasional_premium_percent", "occasional_premium_percent INTEGER");
  addColumn("seasons", "prepaid_session_count", "prepaid_session_count INTEGER");
  addColumn("seasons", "payment_info", "payment_info TEXT");
  addColumn("seasons", "collector_user_id", "collector_user_id TEXT");
  addColumn("seasons", "payment_requested_at", "payment_requested_at INTEGER");
  if (!hasColumn(sqlite, "seasons", "duration_minutes")) {
    sqlite.exec("ALTER TABLE seasons ADD COLUMN duration_minutes INTEGER");
    sqlite.exec("UPDATE seasons SET duration_minutes = 90 WHERE duration_minutes IS NULL");
  }
  addColumn("seasons", "signup_closes_at", "signup_closes_at INTEGER");
  addColumn("seasons", "status", "status TEXT NOT NULL DEFAULT 'locked'");
  addColumn("seasons", "first_payment_extra_weeks", "first_payment_extra_weeks INTEGER NOT NULL DEFAULT 0");
  addColumn("seasons", "payment_period_weeks", "payment_period_weeks INTEGER");
  addColumn("seasons", "home_visible_weeks", "home_visible_weeks INTEGER NOT NULL DEFAULT 4");
  addColumn("invitations", "payment_info", "payment_info TEXT");
  addColumn("memberships", "ledger_accepted_at", "ledger_accepted_at INTEGER");
  addColumn("memberships", "chat_muted_at", "chat_muted_at INTEGER");
  if (!hasColumn(sqlite, "event_guests", "status")) {
    sqlite.exec("ALTER TABLE event_guests ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'");
    sqlite.exec("UPDATE event_guests SET status = 'approved'");
  }
  addColumn("season_signups", "intent", "intent TEXT NOT NULL DEFAULT 'agree'");

  const missingUid = sqlite.prepare("SELECT id FROM communities WHERE uid IS NULL OR uid = ''").all() as {
    id: string;
  }[];
  const used = new Set(
    (sqlite.prepare("SELECT uid FROM communities WHERE uid IS NOT NULL AND uid != ''").all() as { uid: string }[]).map(
      (r) => r.uid,
    ),
  );
  const setUid = sqlite.prepare("UPDATE communities SET uid = ? WHERE id = ?");
  for (const row of missingUid) {
    let uid = createCommunityUid();
    while (used.has(uid)) uid = createCommunityUid();
    used.add(uid);
    setUid.run(uid, row.id);
  }
  sqlite.exec("CREATE UNIQUE INDEX IF NOT EXISTS communities_uid_uidx ON communities(uid)");

  const missingInvite = sqlite
    .prepare("SELECT id FROM communities WHERE invite_token IS NULL OR invite_token = ''")
    .all() as { id: string }[];
  const usedInvites = new Set(
    (
      sqlite.prepare("SELECT invite_token FROM communities WHERE invite_token IS NOT NULL AND invite_token != ''").all() as {
        invite_token: string;
      }[]
    ).map((r) => r.invite_token),
  );
  const setInvite = sqlite.prepare("UPDATE communities SET invite_token = ? WHERE id = ?");
  for (const row of missingInvite) {
    let token = createInviteToken();
    while (usedInvites.has(token)) token = createInviteToken();
    usedInvites.add(token);
    setInvite.run(token, row.id);
  }
  sqlite.exec("CREATE UNIQUE INDEX IF NOT EXISTS communities_invite_token_uidx ON communities(invite_token)");

  sqlite.exec(`
    UPDATE seasons SET status = 'locked'
    WHERE status = 'signup'
      AND EXISTS (SELECT 1 FROM season_sessions WHERE season_sessions.season_id = seasons.id)
  `);
  sqlite.exec(`
    UPDATE memberships SET role = 'owner'
    WHERE role != 'owner'
      AND user_id = (SELECT created_by_id FROM communities WHERE communities.id = memberships.community_id)
  `);
}

function stampBaseline(sqlite: Database.Database) {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS "__drizzle_migrations" (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at numeric
    )
  `);
  const journal = JSON.parse(fs.readFileSync(path.join(migrationsFolder, "meta/_journal.json"), "utf8")) as {
    entries: { tag: string; when: number }[];
  };
  const baseline = journal.entries[0];
  if (!baseline) throw new Error("Missing baseline migration in drizzle/meta/_journal.json");
  const sqlText = fs.readFileSync(path.join(migrationsFolder, `${baseline.tag}.sql`), "utf8");
  const hash = crypto.createHash("sha256").update(sqlText).digest("hex");
  const existing = sqlite.prepare('SELECT id FROM "__drizzle_migrations" WHERE hash = ?').get(hash);
  if (!existing) {
    sqlite.prepare('INSERT INTO "__drizzle_migrations" ("hash", "created_at") VALUES (?, ?)').run(hash, baseline.when);
  }
}

async function main() {
  const dbPath = resolveCountinDbPath();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  await adoptLegacyDatabase(dbPath);

  const sqlite = new Database(dbPath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");

  try {
    const hasCore = tableExists(sqlite, "users") && tableExists(sqlite, "communities");
    const hasMigrations = tableExists(sqlite, "__drizzle_migrations");
    if (hasCore && !hasMigrations) {
      ensureLegacySchema(sqlite);
      stampBaseline(sqlite);
    }

    const db = drizzle(sqlite);
    migrate(db, { migrationsFolder });
    assertIntegrity(sqlite, "post-migrate");
    console.log(`[db:migrate] ok ${dbPath}`);
  } finally {
    sqlite.close();
  }
}

main().catch((err) => {
  console.error("[db:migrate] failed", err);
  process.exit(1);
});

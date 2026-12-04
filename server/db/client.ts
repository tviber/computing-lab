import { DatabaseSync, type StatementSync } from "node:sqlite";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MIGRATION_STEPS, SCHEMA_VERSION } from "./migrations.ts";

export { parseJsonColumn } from "./json.ts";
export { MIN_SUPPORTED_SCHEMA_VERSION } from "./migrations.ts";
export { SCHEMA_VERSION };

const here = dirname(fileURLToPath(import.meta.url));
const schemaSql = readFileSync(resolve(here, "schema.sql"), "utf8");

const PERF_INDEXES_SQL = `
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_submissions_project_stage_time
  ON submissions (project_id, stage_index, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_dashboard_cover
  ON submissions (lab_id, user_id, stage_index, attempt_no DESC, id, score, total, passed, submitted_at);
CREATE INDEX IF NOT EXISTS idx_task_responses_assignment_status
  ON task_responses (assignment_id, status);
CREATE INDEX IF NOT EXISTS idx_class_members_class_role_user
  ON class_members (class_id, role, user_id);
CREATE INDEX IF NOT EXISTS idx_task_assignments_class_created
  ON task_assignments (class_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_task_assignments_assigned_by
  ON task_assignments (assigned_by);
CREATE INDEX IF NOT EXISTS idx_lab_class_settings_class
  ON lab_class_settings (class_id);
`;

const stmtCacheByDb = new WeakMap<DatabaseSync, Map<string, StatementSync>>();

export function prepareCached(db: DatabaseSync, sql: string): StatementSync {
  let cache = stmtCacheByDb.get(db);
  if (!cache) {
    cache = new Map();
    stmtCacheByDb.set(db, cache);
  }
  let stmt = cache.get(sql);
  if (!stmt) {
    stmt = db.prepare(sql);
    cache.set(sql, stmt);
  }
  return stmt;
}

export function findPackageRoot(start: string = here): string {
  let directory = start;
  for (;;) {
    if (existsSync(resolve(directory, "package.json"))) return directory;
    const parent = dirname(directory);
    if (parent === directory) return process.cwd();
    directory = parent;
  }
}

export function resolveDbPath(start: string, configuredPath?: string): string {
  return configuredPath ? resolve(configuredPath) : resolve(findPackageRoot(start), "data/lab.db");
}

const dbPath = resolveDbPath(here, process.env.LAB_DB_PATH);

let singleton: DatabaseSync | undefined;

export function getDb(): DatabaseSync {
  if (!singleton) {
    mkdirSync(dirname(dbPath), { recursive: true });
    singleton = openDb(dbPath);
  }
  return singleton;
}

export const DEFAULT_BUSY_TIMEOUT_MS = 5000;

export function openDb(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout = ${DEFAULT_BUSY_TIMEOUT_MS}`);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = NORMAL");
  db.exec("PRAGMA cache_size = -64000");
  db.exec("PRAGMA temp_store = MEMORY");
  db.exec("PRAGMA mmap_size = 268435456");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  db.exec(PERF_INDEXES_SQL);
  return db;
}

export function openMemoryDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(`PRAGMA busy_timeout = ${DEFAULT_BUSY_TIMEOUT_MS}`);
  db.exec("PRAGMA temp_store = MEMORY");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  db.exec(PERF_INDEXES_SQL);
  return db;
}

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // A failed rollback means the connection itself is broken — surface the
      // original error, which is the useful one.
    }
    throw error;
  }
}

export function migrate(db: DatabaseSync): void {
  const { user_version: version } = db.prepare("PRAGMA user_version").get() as {
    user_version: number;
  };
  if (version > SCHEMA_VERSION) {
    throw new Error(
      `Database schema v${version} is newer than this build's v${SCHEMA_VERSION}; ` +
        "refusing to open it with an older application version.",
    );
  }

  withTransaction(db, () => {
    if (version === 0) {
      db.exec(schemaSql);
      db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
      return;
    }
    for (const step of MIGRATION_STEPS) {
      if (version < step.targetVersion) step.apply(db);
    }
    if (version < SCHEMA_VERSION) db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  });
}

export function newId(): string {
  return crypto.randomUUID();
}

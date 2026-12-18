// 数据库装配：better-sqlite3 + Drizzle。
//
// 迁移策略（与 legacy server/src/db.mjs 逐条对应，便于对照验证）：
//   1. 全新库也先建 v1 层 → 迁移路径只有一条
//   2. 版本比程序新 → 拒绝启动（发行版降级会写坏数据）
//   3. 迁移前 wal_checkpoint + 备份到 backups/
//   4. 逐列 ensureColumn（SQLite 没有 ADD COLUMN IF NOT EXISTS）
//   5. job 的 thought_chains → chain_entries 搬迁
//   6. PRAGMA user_version = 6（v6 加 agent_sessions / agent_messages 持久化表）
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { getTableName } from 'drizzle-orm';
import { existsSync, mkdirSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import * as schema from './schema.js';

export const SCHEMA_VERSION = 6;

export interface DbPaths {
  dataDir: string;
  dbFile: string;
  backups: string;
}

export function resolvePaths(dataDir: string, dbFile?: string): DbPaths {
  return {
    dataDir,
    dbFile: dbFile || path.join(dataDir, 'archai.sqlite'),
    backups: path.join(dataDir, 'backups'),
  };
}

export interface OpenResult {
  db: BetterSQLite3Database<typeof schema>;
  raw: Database.Database;
  paths: DbPaths;
  backup: string | null;
  migrated: boolean;
}

/** 建 v1 表（全新库也建，保证迁移路径唯一）。 */
function createLegacyV1(raw: Database.Database): void {
  raw.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      brief TEXT DEFAULT '',
      site TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS cases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER,
      url TEXT DEFAULT '',
      title TEXT NOT NULL,
      source TEXT DEFAULT '',
      content TEXT DEFAULT '',
      external_meta TEXT DEFAULT '{}',
      tags TEXT DEFAULT '[]',
      category_shape TEXT DEFAULT '',
      category_function TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS debates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER,
      case_ids TEXT DEFAULT '[]',
      direction TEXT DEFAULT '',
      draft TEXT DEFAULT '[]',
      resolution TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS zonings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER,
      name TEXT DEFAULT '',
      analysis TEXT DEFAULT '',
      zones TEXT DEFAULT '[]',
      svg TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS thought_chains (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER,
      title TEXT DEFAULT '',
      entry TEXT DEFAULT '[]',
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER,
      name TEXT NOT NULL,
      kind TEXT DEFAULT 'image',
      path TEXT DEFAULT '',
      note TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS images (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_id INTEGER,
      project_id INTEGER,
      url TEXT NOT NULL,
      file TEXT DEFAULT '',
      fingerprint TEXT DEFAULT '',
      alt TEXT DEFAULT '',
      context TEXT DEFAULT '',
      auto_tags TEXT DEFAULT '[]',
      group_type TEXT DEFAULT '未归类',
      sort INTEGER DEFAULT 0,
      width INTEGER DEFAULT 0,
      height INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS project_attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER,
      name TEXT NOT NULL,
      kind TEXT DEFAULT 'file',
      url TEXT DEFAULT '',
      file TEXT DEFAULT '',
      size INTEGER DEFAULT 0,
      note TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS memoranda (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER,
      role TEXT DEFAULT 'user',
      content TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );
  `);
}

function userVersion(raw: Database.Database): number {
  const row = raw.prepare('PRAGMA user_version').get() as { user_version?: number } | undefined;
  return Number(row?.user_version ?? 0);
}

/** SQLite 没有 ADD COLUMN IF NOT EXISTS，只能先查 PRAGMA table_info。 */
function ensureColumn(raw: Database.Database, table: string, column: string, ddl: string): void {
  const cols = raw.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (cols.some((c) => c.name === column)) return;
  raw.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
}

function migrateV2(raw: Database.Database): void {
  raw.exec(`
    CREATE TABLE IF NOT EXISTS massings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      zoning_id INTEGER,
      name TEXT DEFAULT '',
      blocks TEXT DEFAULT '[]',
      rules TEXT DEFAULT '{}',
      created_at TEXT DEFAULT '',
      updated_at TEXT DEFAULT '',
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS styles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      dims TEXT DEFAULT '[]',
      leading TEXT DEFAULT '[]',
      suggestion TEXT DEFAULT '',
      mode TEXT DEFAULT 'rule',
      created_at TEXT DEFAULT '',
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS chain_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      seq INTEGER DEFAULT 0,
      kind TEXT DEFAULT 'note',
      title TEXT DEFAULT '',
      body TEXT DEFAULT '',
      ref_type TEXT DEFAULT '',
      ref_id INTEGER,
      created_at TEXT DEFAULT '',
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS sites (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      name TEXT DEFAULT '',
      boundary TEXT DEFAULT '[]',
      holes TEXT DEFAULT '[]',
      origin TEXT DEFAULT '{"x":0,"y":0}',
      north_angle REAL DEFAULT 0,
      crs TEXT DEFAULT '',
      extent TEXT,
      layers TEXT DEFAULT '[]',
      terrain TEXT,
      settings TEXT DEFAULT '{"unit":"m","grid":5,"snap":true}',
      revision INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS site_layer_assets (
      id TEXT PRIMARY KEY,
      project_id INTEGER NOT NULL,
      layer_id TEXT NOT NULL,
      format TEXT NOT NULL,
      units TEXT NOT NULL,
      unit_scale REAL NOT NULL,
      bounds_json TEXT NOT NULL,
      vector_layers_json TEXT NOT NULL,
      entity_count INTEGER NOT NULL,
      point_count INTEGER NOT NULL,
      byte_size INTEGER NOT NULL,
      checksum TEXT NOT NULL,
      storage_key TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );
    -- 回校判定的一次性快照：payload 是整个响应 JSON（rows + summary + unanswered）。
    -- 不拆列：回校结果是一次性的快照，不参与查询与关联，拆列只会让它和 schema 绑死。
    CREATE TABLE IF NOT EXISTS backcheck_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS agent_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER,
      title TEXT DEFAULT '新对话',
      allow_write INTEGER DEFAULT 1,
      pinned INTEGER DEFAULT 0,
      created_at TEXT DEFAULT '',
      updated_at TEXT DEFAULT '',
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS agent_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL,
      role TEXT NOT NULL,
      content TEXT DEFAULT '',
      steps_json TEXT DEFAULT '[]',
      rounds INTEGER DEFAULT 0,
      offline INTEGER DEFAULT 0,
      model TEXT DEFAULT '',
      created_at TEXT DEFAULT '',
      FOREIGN KEY (session_id) REFERENCES agent_sessions(id) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_sites_project_unique ON sites(project_id);
    CREATE INDEX IF NOT EXISTS idx_site_layer_assets_project ON site_layer_assets(project_id, layer_id);
    CREATE INDEX IF NOT EXISTS idx_chain_project ON chain_entries(project_id, seq);
    CREATE INDEX IF NOT EXISTS idx_cases_project ON cases(project_id, id);
    CREATE INDEX IF NOT EXISTS idx_images_case ON images(case_id, sort);
    CREATE INDEX IF NOT EXISTS idx_zonings_project ON zonings(project_id, id);
    CREATE INDEX IF NOT EXISTS idx_massings_project ON massings(project_id, id);
    CREATE INDEX IF NOT EXISTS idx_debates_project ON debates(project_id, id);
    CREATE INDEX IF NOT EXISTS idx_backcheck_runs_project ON backcheck_runs(project_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_agent_sessions_updated ON agent_sessions(pinned, updated_at);
    CREATE INDEX IF NOT EXISTS idx_agent_messages_session ON agent_messages(session_id, id);
  `);

  ensureColumn(raw, 'projects', 'site_data', "TEXT DEFAULT '{}'");
  ensureColumn(raw, 'projects', 'status', "TEXT DEFAULT 'active'");
  ensureColumn(raw, 'projects', 'archived', 'INTEGER DEFAULT 0');
  ensureColumn(raw, 'projects', 'updated_at', 'TEXT');

  ensureColumn(raw, 'cases', 'note', "TEXT DEFAULT ''");
  ensureColumn(raw, 'cases', 'fetched_at', 'TEXT');
  ensureColumn(raw, 'cases', 'sort', 'INTEGER DEFAULT 0');

  ensureColumn(raw, 'images', 'cache_path', "TEXT DEFAULT ''");
  ensureColumn(raw, 'images', 'mime', "TEXT DEFAULT ''");
  ensureColumn(raw, 'images', 'bytes', 'INTEGER DEFAULT 0');
  ensureColumn(raw, 'images', 'fetched_at', 'TEXT');
  ensureColumn(raw, 'images', 'status', "TEXT DEFAULT 'remote'");
  ensureColumn(raw, 'images', 'group_source', "TEXT DEFAULT 'auto'");
  ensureColumn(raw, 'images', 'group_reason', "TEXT DEFAULT ''");
  ensureColumn(raw, 'images', 'group_history', "TEXT DEFAULT '[]'");

  ensureColumn(raw, 'debates', 'confidence', 'REAL DEFAULT 0');
  ensureColumn(raw, 'debates', 'model', "TEXT DEFAULT ''");

  ensureColumn(raw, 'zonings', 'strategy', "TEXT DEFAULT 'rule'");
  ensureColumn(raw, 'zonings', 'site_w', 'REAL DEFAULT 0');
  ensureColumn(raw, 'zonings', 'site_d', 'REAL DEFAULT 0');
  ensureColumn(raw, 'zonings', 'site_area', 'REAL DEFAULT 0');
  ensureColumn(raw, 'zonings', 'revision', 'INTEGER DEFAULT 1');
  ensureColumn(raw, 'zonings', 'site_data', "TEXT DEFAULT '{}'");
  ensureColumn(raw, 'zonings', 'updated_at', 'TEXT');

  ensureColumn(raw, 'assets', 'url', "TEXT DEFAULT ''");
  ensureColumn(raw, 'assets', 'tags', "TEXT DEFAULT '[]'");
  ensureColumn(raw, 'massings', 'levels', "TEXT DEFAULT '[]'");
  // v3：体块也带 revision，前端才能判断自己拿到的响应是不是最新一版。
  ensureColumn(raw, 'massings', 'revision', 'INTEGER DEFAULT 1');
  ensureColumn(raw, 'project_attachments', 'mime', "TEXT DEFAULT ''");
  ensureColumn(raw, 'project_attachments', 'sha256', "TEXT DEFAULT ''");
  ensureColumn(raw, 'memoranda', 'pinned', 'INTEGER DEFAULT 0');

  // 旧思维链是单个 JSON 数组，搬到 chain_entries 里，便于排序、引用和导出。
  const existing =
    (raw.prepare('SELECT COUNT(*) AS c FROM chain_entries').get() as { c: number }).c || 0;
  if (!existing) {
    const chains = raw.prepare('SELECT * FROM thought_chains').all() as {
      project_id: number;
      entry: string;
      updated_at: string;
    }[];
    const kindMap: Record<string, string> = {
      task: 'brief',
      case: 'case',
      classify: 'case',
      debate: 'debate',
      zoning: 'zoning',
      sketch: 'zoning',
      note: 'note',
      style: 'style',
      model: 'model',
    };
    const insert = raw.prepare(
      `INSERT INTO chain_entries (project_id, seq, kind, title, body, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const chain of chains) {
      let entries: { type?: string; content?: string; ts?: string }[];
      try {
        entries = JSON.parse(chain.entry || '[]');
      } catch {
        entries = [];
      }
      entries.forEach((entry, i) => {
        insert.run(
          chain.project_id,
          i + 1,
          kindMap[entry.type ?? ''] ?? 'note',
          '',
          String(entry.content ?? ''),
          entry.ts || chain.updated_at || new Date().toISOString(),
        );
      });
    }
  }

  const now = new Date().toISOString();
  raw.exec(
    `UPDATE projects SET updated_at = COALESCE(updated_at, created_at, '${now}') WHERE updated_at IS NULL`,
  );
  raw.exec(
    'UPDATE cases SET fetched_at = COALESCE(fetched_at, created_at) WHERE fetched_at IS NULL',
  );
  raw.exec(
    'UPDATE zonings SET updated_at = COALESCE(updated_at, created_at) WHERE updated_at IS NULL',
  );
  raw.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
}

export class SchemaTooNewError extends Error {
  constructor(public found: number) {
    super(
      `数据是用更新版本的程序写的（库版本 ${found}，本程序只认 ${SCHEMA_VERSION}）。` +
        '旧版本打开新数据会有丢数据的风险，已停止。请装回更新版本，或换一个数据目录：ARCHAI_DATA_DIR=/path/to/dir',
    );
    this.name = 'SchemaTooNewError';
  }
}

/** 打开数据库并跑到最新版本。 */
export function openDatabase(opts: {
  dataDir: string;
  dbFile?: string;
  backup?: boolean;
}): OpenResult {
  const paths = resolvePaths(opts.dataDir, opts.dbFile);
  mkdirSync(paths.dataDir, { recursive: true });

  const existed = existsSync(paths.dbFile);
  const raw = new Database(paths.dbFile);
  raw.pragma('journal_mode = WAL');
  raw.pragma('foreign_keys = ON');
  raw.pragma('busy_timeout = 5000');

  const found = existed ? userVersion(raw) : 0;
  if (found > SCHEMA_VERSION) {
    raw.close();
    throw new SchemaTooNewError(found);
  }

  // 备份旧库：先 checkpoint，否则只备份主文件会漏掉 WAL 里的数据。
  let backup: string | null = null;
  if (existed && found < SCHEMA_VERSION && opts.backup !== false) {
    try {
      raw.pragma('wal_checkpoint(TRUNCATE)');
      mkdirSync(paths.backups, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      backup = path.join(paths.backups, `archai-v${found}-${stamp}.sqlite`);
      copyFileSync(paths.dbFile, backup);
    } catch {
      backup = null;
    }
  }

  const migrated = found < SCHEMA_VERSION;
  createLegacyV1(raw);
  migrateV2(raw);

  const db = drizzle(raw, { schema });
  return { db, raw, paths, backup, migrated };
}

/** 各表记录数：迁移前后对照用，一条不差才算过。 */
export function tableCounts(raw: Database.Database): Record<string, number> {
  // 从 ALL_TABLES 派生，不手写表名 —— 手写迟早漏表，而漏掉的表正好是迁移出错的地方。
  const tables = schema.ALL_TABLES.map((t) => getTableName(t));
  const out: Record<string, number> = {};
  for (const t of tables) {
    try {
      out[t] = (raw.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get() as { c: number }).c;
    } catch {
      out[t] = -1;
    }
  }
  return out;
}

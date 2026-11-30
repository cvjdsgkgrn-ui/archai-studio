// SQLite 数据层：打开、迁移、通用查询助手。
// 迁移策略：不删旧表、不丢旧数据，只做「补列 + 建新表 + 搬运」。
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { paths, config } from './config.mjs';
import { nowIso } from './util.mjs';

// 打开数据库最常见的两种失败：目录建不了、文件不是数据库。
// 默认会甩一整屏 JS 堆栈，用户看不出「是我的库坏了」还是「程序坏了」。
function openDatabase(file) {
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    mkdirSync(config.dataDir, { recursive: true });
  } catch (err) {
    console.error(`无法创建数据目录：${config.dataDir}`);
    console.error(`  ${err.message}`);
    console.error('  换一个可写目录：ARCHAI_DATA_DIR=/path/to/dir npm start');
    process.exit(1);
  }
  try {
    const database = new DatabaseSync(file);
    database.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      PRAGMA synchronous = NORMAL;
    `);
    return database;
  } catch (err) {
    const corrupt = /not a database|malformed|file is encrypted/i.test(err.message);
    console.error(corrupt
      ? `数据库文件损坏，打不开：${file}`
      : `数据库打不开：${file}`);
    console.error(`  ${err.message}`);
    if (corrupt) {
      console.error('  从备份恢复：把 data/backups/ 里的 .sqlite 复制回来覆盖这个文件。');
      console.error('  确认真没救、且接受丢数据，再删掉它让程序重建一个空库。');
    }
    process.exit(1);
  }
}

export const db = openDatabase(paths.db);

export const all = (sql, ...params) => db.prepare(sql).all(...params);
export const one = (sql, ...params) => db.prepare(sql).get(...params);
export const run = (sql, ...params) => {
  const info = db.prepare(sql).run(...params);
  return { changes: Number(info.changes), lastId: Number(info.lastInsertRowid) };
};

// 事务包装：出错整体回滚。
export function tx(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }
}

function columns(table) {
  try {
    return new Set(all(`PRAGMA table_info(${table})`).map((c) => c.name));
  } catch {
    return new Set();
  }
}

function ensureColumn(table, name, ddl) {
  const cols = columns(table);
  if (cols.size === 0) return;
  if (cols.has(name)) return;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${ddl}`);
}

function userVersion() {
  const row = one('PRAGMA user_version');
  return Number(row?.user_version || 0);
}

// v1 表结构（全新库也先建出这一层，保证迁移逻辑只有一条路径）。
function createLegacy() {
  db.exec(`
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

function migrateV2() {
  // 备份旧库（先 checkpoint，避免只备份主文件漏掉 WAL 中的数据）
  if (existsSync(paths.db) && userVersion() < 2) {
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      mkdirSync(paths.backups, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      copyFileSync(paths.db, path.join(paths.backups, `archai-v1-${stamp}.sqlite`));
    } catch (err) {
      console.warn('[db] 迁移前备份失败：', err.message);
    }
  }

  db.exec(`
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

    CREATE INDEX IF NOT EXISTS idx_chain_project ON chain_entries(project_id, seq);
    CREATE INDEX IF NOT EXISTS idx_cases_project ON cases(project_id, id);
    CREATE INDEX IF NOT EXISTS idx_images_case ON images(case_id, sort);
    CREATE INDEX IF NOT EXISTS idx_zonings_project ON zonings(project_id, id);
    CREATE INDEX IF NOT EXISTS idx_massings_project ON massings(project_id, id);
    CREATE INDEX IF NOT EXISTS idx_debates_project ON debates(project_id, id);
  `);

  ensureColumn('projects', 'site_data', "TEXT DEFAULT '{}'");
  ensureColumn('projects', 'status', "TEXT DEFAULT 'active'");
  ensureColumn('projects', 'archived', 'INTEGER DEFAULT 0');
  ensureColumn('projects', 'updated_at', 'TEXT');

  ensureColumn('cases', 'note', "TEXT DEFAULT ''");
  ensureColumn('cases', 'fetched_at', 'TEXT');
  ensureColumn('cases', 'sort', 'INTEGER DEFAULT 0');

  ensureColumn('images', 'cache_path', "TEXT DEFAULT ''");
  ensureColumn('images', 'mime', "TEXT DEFAULT ''");
  ensureColumn('images', 'bytes', 'INTEGER DEFAULT 0');
  ensureColumn('images', 'fetched_at', 'TEXT');
  ensureColumn('images', 'status', "TEXT DEFAULT 'remote'");
  // 归类来源与改判记录：自动猜的、人工改的、以及改之前是什么（#6 复看用）。
  ensureColumn('images', 'group_source', "TEXT DEFAULT 'auto'");
  ensureColumn('images', 'group_reason', "TEXT DEFAULT ''");
  ensureColumn('images', 'group_history', "TEXT DEFAULT '[]'");

  ensureColumn('debates', 'confidence', 'REAL DEFAULT 0');
  ensureColumn('debates', 'model', "TEXT DEFAULT ''");

  ensureColumn('zonings', 'strategy', "TEXT DEFAULT 'rule'");
  ensureColumn('zonings', 'site_w', 'REAL DEFAULT 0');
  ensureColumn('zonings', 'site_d', 'REAL DEFAULT 0');
  ensureColumn('zonings', 'site_area', 'REAL DEFAULT 0');
  ensureColumn('zonings', 'revision', 'INTEGER DEFAULT 1');
  ensureColumn('zonings', 'site_data', "TEXT DEFAULT '{}'");
  ensureColumn('zonings', 'updated_at', 'TEXT');

  ensureColumn('assets', 'url', "TEXT DEFAULT ''");
  ensureColumn('assets', 'tags', "TEXT DEFAULT '[]'");

  // 标高实体：放在 massings 上而不是 rules 里——rules 每次重算，Level 不能跟着被覆盖。
  ensureColumn('massings', 'levels', "TEXT DEFAULT '[]'");
  ensureColumn('project_attachments', 'mime', "TEXT DEFAULT ''");
  ensureColumn('project_attachments', 'sha256', "TEXT DEFAULT ''");
  ensureColumn('memoranda', 'pinned', 'INTEGER DEFAULT 0');

  // 旧思维链是单个 JSON 数组，搬到 chain_entries 里，便于排序、引用和导出。
  const existing = one('SELECT COUNT(*) AS c FROM chain_entries')?.c || 0;
  if (!existing) {
    const chains = all('SELECT * FROM thought_chains');
    for (const chain of chains) {
      let entries = [];
      try { entries = JSON.parse(chain.entry || '[]'); } catch { entries = []; }
      entries.forEach((entry, i) => {
        const kindMap = { task: 'brief', case: 'case', classify: 'case', debate: 'debate', zoning: 'zoning', sketch: 'zoning', note: 'note', style: 'style', model: 'model' };
        run(
          `INSERT INTO chain_entries (project_id, seq, kind, title, body, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          chain.project_id,
          i + 1,
          kindMap[entry.type] || 'note',
          '',
          String(entry.content || ''),
          entry.ts || chain.updated_at || nowIso(),
        );
      });
    }
  }

  // 补 updated_at，避免列表排序出现 NULL。
  db.exec(`UPDATE projects SET updated_at = COALESCE(updated_at, created_at, '${nowIso()}') WHERE updated_at IS NULL`);
  db.exec(`UPDATE cases SET fetched_at = COALESCE(fetched_at, created_at) WHERE fetched_at IS NULL`);
  db.exec(`UPDATE zonings SET updated_at = COALESCE(updated_at, created_at) WHERE updated_at IS NULL`);
  db.exec('PRAGMA user_version = 2');
}

const SCHEMA_VERSION = 2;

// 用新版本开过库、再拿旧版本打开时，旧代码会看不懂新列并可能写坏数据。
// 这是发行版才有的问题：源码版升级是连续的，装了安装包的人会降级重装。
if (existsSync(paths.db)) {
  const found = userVersion();
  if (found > SCHEMA_VERSION) {
    console.error(`数据是用更新版本的程序写的（库版本 ${found}，本程序只认 ${SCHEMA_VERSION}）。`);
    console.error('  旧版本打开新数据会有丢数据的风险，已停止启动。');
    console.error('  请装回更新版本，或换一个数据目录：ARCHAI_DATA_DIR=/path/to/dir');
    process.exit(1);
  }
}

createLegacy();
migrateV2();

// 兼容旧库中 zones / blocks 被存成字符串的情况。
export function normalizeRow(row, jsonColumns = []) {
  if (!row) return row;
  const out = { ...row };
  for (const col of jsonColumns) {
    if (typeof out[col] === 'string') {
      try { out[col] = JSON.parse(out[col]); } catch { out[col] = []; }
    }
  }
  return out;
}

export function touchProject(id) {
  run('UPDATE projects SET updated_at = ? WHERE id = ?', nowIso(), id);
}

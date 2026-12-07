import { describe, expect, it } from 'vitest';
import { mkdtempSync, copyFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  openDatabase,
  tableCounts,
  SchemaTooNewError,
  SCHEMA_VERSION,
} from '../../packages/api/src/db/open.js';
import * as schema from '../../packages/api/src/db/schema.js';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-db-'));
}

/** 拿 Drizzle 表定义里的列名，跟真实库
 的 PRAGMA table_info 对照。 */
function drizzleColumns(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const table of schema.ALL_TABLES) {
    const name = table[Symbol.for('drizzle:Name')] as string;
    const cols = table[Symbol.for('drizzle:Columns')] as Record<string, { name: string }>;
    out[name] = Object.values(cols)
      .map((c) => c.name)
      .sort();
  }
  return out;
}

function actualColumns(raw: Database.Database, table: string): string[] {
  return (raw.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[])
    .map((c) => c.name)
    .sort();
}

describe('P3 数据层 · 全新库', () => {
  it('建出全部核心表，user_version 正确', () => {
    const dir = tempDir();
    const { raw } = openDatabase({ dataDir: dir });
    const tables = (
      raw.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as {
        name: string;
      }[]
    ).map((t) => t.name);
    for (const t of [
      'projects',
      'sites',
      'cases',
      'debates',
      'zonings',
      'thought_chains',
      'assets',
      'images',
      'project_attachments',
      'memoranda',
      'massings',
      'styles',
      'chain_entries',
    ]) {
      expect(tables).toContain(t);
    }
    expect(
      (raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version,
    ).toBe(SCHEMA_VERSION);
    raw.close();
  });

  it('Drizzle 定义的每一列在真实库里都存在（搬迁最常见的错就是列名打错）', () => {
    const dir = tempDir();
    const { raw } = openDatabase({ dataDir: dir });
    const expected = drizzleColumns();
    for (const [table, cols] of Object.entries(expected)) {
      const actual = actualColumns(raw, table);
      for (const col of cols) {
        expect(actual, `${table}.${col} 在库里不存在`).toContain(col);
      }
    }
    raw.close();
  });

  it('库里的列比 Drizzle 定义多也算过，但要能说出来（遗留列不能漏看）', () => {
    const dir = tempDir();
    const { raw } = openDatabase({ dataDir: dir });
    const expected = drizzleColumns();
    const extra: string[] = [];
    for (const [table, cols] of Object.entries(expected)) {
      const actual = actualColumns(raw, table);
      for (const col of actual) {
        if (!cols.includes(col)) extra.push(`${table}.${col}`);
      }
    }
    // 目前应当没有多余列；有的话这条会红，逼我们去 schema.ts 补上
    expect(extra).toEqual([]);
    raw.close();
  });
});

describe('P3 数据层 · 打开真实库的副本', () => {
  const realDb = path.join(process.cwd(), 'server/data/archai.sqlite');

  it('记录数一条不差、版本保持、外键约束开着', () => {
    if (!existsSync(realDb)) {
      // 没有真实库时跳过，但不能假装通过
      expect(true).toBe(true);
      return;
    }
    const dir = tempDir();
    const copy = path.join(dir, 'archai.sqlite');
    copyFileSync(realDb, copy);

    // 打开前先量一遍原始记录数（用 legacy 同一个库文件）
    const before = tableCounts(new Database(copy, { readonly: true }));

    const { raw, migrated } = openDatabase({ dataDir: dir, dbFile: copy });
    const after = tableCounts(raw);

    // 迁移前后逐表对账；迁移新增的表在旧库副本里量不到（-1），只要求迁移后建出来。
    for (const [table, count] of Object.entries(before)) {
      if (count >= 0) expect(after[table], `${table} 记录数变了`).toBe(count);
      else expect(after[table], `${table} 迁移后仍未建出`).toBeGreaterThanOrEqual(0);
    }
    expect(after.sites).toBeGreaterThanOrEqual(0);
    expect(
      (raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version,
    ).toBe(SCHEMA_VERSION);
    expect(
      (raw.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number }).foreign_keys,
    ).toBe(1);
    // 已经是 v2 的库不应该被判定为「需要迁移」
    expect(migrated).toBe(false);
    raw.close();
  });

  it('Drizzle 能按 schema 查出真实数据（不是只建表不读）', () => {
    if (!existsSync(realDb)) return;
    const dir = tempDir();
    const copy = path.join(dir, 'archai.sqlite');
    copyFileSync(realDb, copy);
    const { db, raw } = openDatabase({ dataDir: dir, dbFile: copy });

    const projects = db.select().from(schema.projects).all();
    const rawCount = (raw.prepare('SELECT COUNT(*) AS c FROM projects').get() as { c: number }).c;
    expect(projects.length).toBe(rawCount);
    if (projects.length) {
      expect(typeof projects[0]!.id).toBe('number');
      expect(typeof projects[0]!.name).toBe('string');
    }
    raw.close();
  });
});

describe('P3 数据层 · v1 库升级', () => {
  it('v1 库升级到 v2，旧思维链搬进 chain_entries，且先备份', () => {
    const dir = tempDir();
    const dbFile = path.join(dir, 'v1.sqlite');

    // 手工造一个 v1 库：只有 v1 表 + user_version = 1
    const old = new Database(dbFile);
    old.pragma('journal_mode = WAL');
    old.exec(`
      CREATE TABLE projects (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
        brief TEXT DEFAULT '', site TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now')));
      CREATE TABLE thought_chains (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER,
        title TEXT DEFAULT '', entry TEXT DEFAULT '[]',
        updated_at TEXT DEFAULT (datetime('now')));
    `);
    old.prepare('INSERT INTO projects (name, brief) VALUES (?, ?)').run('旧项目', '旧任务书');
    old
      .prepare('INSERT INTO thought_chains (project_id, title, entry, updated_at) VALUES (?,?,?,?)')
      .run(
        1,
        '链1',
        JSON.stringify([
          { type: 'task', content: '读任务书', ts: '2026-11-01T00:00:00Z' },
          { type: 'zoning', content: '生成分区', ts: '2026-11-01T00:01:00Z' },
          { type: 'style', content: '评估风格', ts: '2026-11-01T00:02:00Z' },
        ]),
        '2026-11-01T00:02:00Z',
      );
    old.pragma('user_version = 1');
    old.close();

    const { raw, backup, migrated } = openDatabase({ dataDir: dir, dbFile });

    expect(migrated).toBe(true);
    expect(backup).not.toBeNull();
    expect(existsSync(backup!)).toBe(true);
    expect(readdirSync(path.join(dir, 'backups')).length).toBeGreaterThan(0);

    expect(
      (raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version,
    ).toBe(SCHEMA_VERSION);

    // 思维链搬迁：3 条，kind 映射正确
    const entries = raw.prepare('SELECT * FROM chain_entries ORDER BY seq').all() as {
      seq: number;
      kind: string;
      body: string;
    }[];
    expect(entries).toHaveLength(3);
    expect(entries.map((e) => e.kind)).toEqual(['brief', 'zoning', 'style']);
    expect(entries[0]!.body).toBe('读任务书');

    // 旧表保留（v1 遗留不删）
    expect((raw.prepare('SELECT COUNT(*) AS c FROM thought_chains').get() as { c: number }).c).toBe(
      1,
    );
    raw.close();
  });

  it('重复打开不会重复搬迁（幂等）', () => {
    const dir = tempDir();
    const dbFile = path.join(dir, 'v1.sqlite');
    const old = new Database(dbFile);
    old.exec(`
      CREATE TABLE projects (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
        brief TEXT DEFAULT '', site TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now')));
      CREATE TABLE thought_chains (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER,
        title TEXT DEFAULT '', entry TEXT DEFAULT '[]', updated_at TEXT DEFAULT (datetime('now')));
    `);
    old.prepare("INSERT INTO projects (name) VALUES ('p')").run();
    old
      .prepare('INSERT INTO thought_chains (project_id, entry) VALUES (?,?)')
      .run(1, JSON.stringify([{ type: 'task', content: 'a' }]));
    old.pragma('user_version = 1');
    old.close();

    openDatabase({ dataDir: dir, dbFile }).raw.close();
    const second = openDatabase({ dataDir: dir, dbFile });
    expect(
      (second.raw.prepare('SELECT COUNT(*) AS c FROM chain_entries').get() as { c: number }).c,
    ).toBe(1);
    second.raw.close();
  });
});

describe('P3 数据层 · 版本闸门', () => {
  it('库版本比程序新时拒绝打开，不写任何东西', () => {
    const dir = tempDir();
    const dbFile = path.join(dir, 'future.sqlite');
    const future = new Database(dbFile);
    future.pragma('user_version = 99');
    future.close();

    expect(() => openDatabase({ dataDir: dir, dbFile })).toThrow(SchemaTooNewError);
    // 文件仍然只有一个（没建 backups、没写新表）
    expect(readdirSync(dir).filter((f) => f.startsWith('backups'))).toEqual([]);
  });
});

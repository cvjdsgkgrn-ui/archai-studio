import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = process.env.ARCHAI_DB || path.join(DATA_DIR, 'archai.sqlite');

export const db = new DatabaseSync(DB_PATH);

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  brief TEXT DEFAULT '',           -- 任务书全文/要点
  site TEXT DEFAULT '',            -- 地块/红线描述（文本或 JSON）
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS cases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER,
  url TEXT DEFAULT '',
  title TEXT NOT NULL,
  source TEXT DEFAULT '',
  content TEXT DEFAULT '',          -- 清洗后的正文
  external_meta TEXT DEFAULT '{}',  -- 外形结构 / 功能组织 等可扩展元
  tags TEXT DEFAULT '[]',           -- JSON 数组
  category_shape TEXT DEFAULT '',   -- 外形结构类别
  category_function TEXT DEFAULT '',-- 功能组织类别
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS debates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER,
  case_ids TEXT DEFAULT '[]',       -- 参与辩论的案例
  direction TEXT DEFAULT '',        -- 拟收敛的发展方向
  draft TEXT DEFAULT '[]',          -- JSON: [{role, point, pro, con}]
  resolution TEXT DEFAULT '',       -- 辩论结论
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS zonings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER,
  name TEXT DEFAULT '',
  analysis TEXT DEFAULT '',         -- 区位/红线分析
  zones TEXT DEFAULT '[]',          -- JSON: [{name, x, y, w, h, label}]
  svg TEXT DEFAULT '',              -- 生成的草图 SVG
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS thought_chains (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER,
  title TEXT DEFAULT '',
  entry TEXT DEFAULT '[]',          -- JSON: [{step, type, content, ts}]
  updated_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER,
  name TEXT NOT NULL,
  kind TEXT DEFAULT 'image',        -- image / model / reference
  path TEXT DEFAULT '',
  note TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER,                  -- 归属案例
  project_id INTEGER,
  url TEXT NOT NULL,                -- 图片来源
  file TEXT DEFAULT '',             -- 本地缓存文件路径（离线）或空
  fingerprint TEXT DEFAULT '',      -- 内容哈希去重指纹
  alt TEXT DEFAULT '',              -- 原始 alt/标题（自动打底标来源）
  context TEXT DEFAULT '',          -- 来源上下文文本
  auto_tags TEXT DEFAULT '[]',      -- 自动打底标（JSON 数组）
  group_type TEXT DEFAULT '未归类',  -- 场地图/体块图/平面图/空间图/细部图
  sort INTEGER DEFAULT 0,           -- 故事板内顺序
  width INTEGER DEFAULT 0,
  height INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_images_fp ON images(fingerprint);

CREATE TABLE IF NOT EXISTS project_attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER,
  name TEXT NOT NULL,                -- 文件名
  kind TEXT DEFAULT 'file',          -- image / pdf / docx / text / file
  url TEXT DEFAULT '',               -- 可访问 URL（/uploads/...）
  file TEXT DEFAULT '',              -- 本地存储路径
  size INTEGER DEFAULT 0,
  note TEXT DEFAULT '',              -- 任务书附件用途说明
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS memoranda (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER,
  role TEXT DEFAULT 'user',          -- user / ai
  content TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);
`);

export function now() {
  return new Date().toISOString();
}
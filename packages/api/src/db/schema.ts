// Drizzle 表定义：与现有 v2 库**逐列对齐**。
//
// 设计约束（每条都来自真实事故）：
// 1. 列名、类型、默认值必须与 server/src/db.mjs 建出来的完全一致 ——
//    差一列，老库打开就会在 hydrate 时读到 undefined，界面表现为「数据莫名丢了」。
// 2. 保留 v1 遗留列（thought_chains / debates.draft 等）：它们还在库里，
//    删列属于破坏性迁移，P3 不做。
// 3. JSON 列在库里是 TEXT，不改成 JSON 类型 —— 改类型要重建表，
//    而 SQLite 的 ALTER 能力有限，风险远大于收益。
import { sqliteTable, text, integer, real, index, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

/** 项目：全部产物的根，删除时靠外键级联清理。 */
export const projects = sqliteTable('projects', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  brief: text('brief').default(''),
  site: text('site').default(''),
  site_data: text('site_data').default('{}'),
  status: text('status').default('active'),
  archived: integer('archived').default(0),
  created_at: text('created_at').default(sql`(datetime('now'))`),
  updated_at: text('updated_at'),
});

/**
 * 项目级场地：一个项目一份，不按楼层存。
 * boundary/holes/... 是 JSON TEXT，保持与 v2 库的 JSON 列策略一致。
 */
export const sites = sqliteTable(
  'sites',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    project_id: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').default(''),
    boundary: text('boundary').default('[]'),
    holes: text('holes').default('[]'),
    origin: text('origin').default('{"x":0,"y":0}'),
    north_angle: real('north_angle').default(0),
    crs: text('crs').default(''),
    extent: text('extent'),
    layers: text('layers').default('[]'),
    terrain: text('terrain'),
    settings: text('settings').default('{"unit":"m","grid":5,"snap":true}'),
    revision: integer('revision').default(1),
    created_at: text('created_at').default(sql`(datetime('now'))`),
    updated_at: text('updated_at'),
  },
  (t) => [uniqueIndex('idx_sites_project_unique').on(t.project_id)],
);

/**
 * 底图矢量资产：大几何不进 sites.layers 的 JSON，按图层独立存文件。
 * storage_key 是 dataDir 下的相对路径，checksum 是未压缩 JSON 的 sha256。
 */
export const siteLayerAssets = sqliteTable(
  'site_layer_assets',
  {
    id: text('id').primaryKey(),
    project_id: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    layer_id: text('layer_id').notNull(),
    format: text('format').notNull(),
    units: text('units').notNull(),
    unit_scale: real('unit_scale').notNull(),
    bounds_json: text('bounds_json').notNull(),
    vector_layers_json: text('vector_layers_json').notNull(),
    entity_count: integer('entity_count').notNull(),
    point_count: integer('point_count').notNull(),
    byte_size: integer('byte_size').notNull(),
    checksum: text('checksum').notNull(),
    storage_key: text('storage_key').notNull(),
    created_at: text('created_at').notNull(),
  },
  (t) => [index('idx_site_layer_assets_project').on(t.project_id, t.layer_id)],
);

export const cases = sqliteTable(
  'cases',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    project_id: integer('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    url: text('url').default(''),
    title: text('title').notNull(),
    source: text('source').default(''),
    content: text('content').default(''),
    external_meta: text('external_meta').default('{}'),
    tags: text('tags').default('[]'),
    category_shape: text('category_shape').default(''),
    category_function: text('category_function').default(''),
    note: text('note').default(''),
    fetched_at: text('fetched_at'),
    sort: integer('sort').default(0),
    created_at: text('created_at').default(sql`(datetime('now'))`),
  },
  (t) => [index('idx_cases_project').on(t.project_id, t.id)],
);

export const debates = sqliteTable(
  'debates',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    project_id: integer('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    case_ids: text('case_ids').default('[]'),
    direction: text('direction').default(''),
    /** v1 遗留列：旧版把整轮对话存在这里，v2 已不用，但列还在。 */
    draft: text('draft').default('[]'),
    resolution: text('resolution').default(''),
    confidence: real('confidence').default(0),
    model: text('model').default(''),
    created_at: text('created_at').default(sql`(datetime('now'))`),
  },
  (t) => [index('idx_debates_project').on(t.project_id, t.id)],
);

export const zonings = sqliteTable(
  'zonings',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    project_id: integer('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').default(''),
    analysis: text('analysis').default(''),
    zones: text('zones').default('[]'),
    svg: text('svg').default(''),
    strategy: text('strategy').default('rule'),
    site_w: real('site_w').default(0),
    site_d: real('site_d').default(0),
    site_area: real('site_area').default(0),
    revision: integer('revision').default(1),
    site_data: text('site_data').default('{}'),
    created_at: text('created_at').default(sql`(datetime('now'))`),
    updated_at: text('updated_at'),
  },
  (t) => [index('idx_zonings_project').on(t.project_id, t.id)],
);

/** v1 遗留表：v2 已把内容搬进 chain_entries，表留着只为「老库能开」。 */
export const thoughtChains = sqliteTable('thought_chains', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  project_id: integer('project_id').references(() => projects.id, { onDelete: 'cascade' }),
  title: text('title').default(''),
  entry: text('entry').default('[]'),
  updated_at: text('updated_at').default(sql`(datetime('now'))`),
});

export const assets = sqliteTable('assets', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  project_id: integer('project_id').references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  kind: text('kind').default('image'),
  path: text('path').default(''),
  url: text('url').default(''),
  note: text('note').default(''),
  tags: text('tags').default('[]'),
  created_at: text('created_at').default(sql`(datetime('now'))`),
});

export const images = sqliteTable(
  'images',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    case_id: integer('case_id').references(() => cases.id, { onDelete: 'cascade' }),
    project_id: integer('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    file: text('file').default(''),
    fingerprint: text('fingerprint').default(''),
    alt: text('alt').default(''),
    context: text('context').default(''),
    auto_tags: text('auto_tags').default('[]'),
    /** 默认值是中文「未归类」——与旧库一致，改成 'ungrouped' 会让老数据对不上。 */
    group_type: text('group_type').default('未归类'),
    group_source: text('group_source').default('auto'),
    group_reason: text('group_reason').default(''),
    group_history: text('group_history').default('[]'),
    sort: integer('sort').default(0),
    width: integer('width').default(0),
    height: integer('height').default(0),
    cache_path: text('cache_path').default(''),
    mime: text('mime').default(''),
    bytes: integer('bytes').default(0),
    fetched_at: text('fetched_at'),
    status: text('status').default('remote'),
    created_at: text('created_at').default(sql`(datetime('now'))`),
  },
  (t) => [index('idx_images_case').on(t.case_id, t.sort)],
);

export const attachments = sqliteTable('project_attachments', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  project_id: integer('project_id').references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  kind: text('kind').default('file'),
  url: text('url').default(''),
  file: text('file').default(''),
  size: integer('size').default(0),
  mime: text('mime').default(''),
  sha256: text('sha256').default(''),
  note: text('note').default(''),
  created_at: text('created_at').default(sql`(datetime('now'))`),
});

export const memoranda = sqliteTable('memoranda', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  project_id: integer('project_id').references(() => projects.id, { onDelete: 'cascade' }),
  role: text('role').default('user'),
  content: text('content').default(''),
  pinned: integer('pinned').default(0),
  created_at: text('created_at').default(sql`(datetime('now'))`),
});

export const massings = sqliteTable(
  'massings',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    project_id: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    zoning_id: integer('zoning_id'),
    name: text('name').default(''),
    blocks: text('blocks').default('[]'),
    rules: text('rules').default('{}'),
    /** 标高实体：放这里而不是 rules 里——rules 每次重算，Level 不能跟着被覆盖。 */
    levels: text('levels').default('[]'),
    /** 每次 PATCH 递增；前端用它判断「看到的还是不是当前这一版」。 */
    revision: integer('revision').default(1),
    created_at: text('created_at').default(''),
    updated_at: text('updated_at').default(''),
  },
  (t) => [index('idx_massings_project').on(t.project_id, t.id)],
);

export const styles = sqliteTable('styles', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  project_id: integer('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  dims: text('dims').default('[]'),
  leading: text('leading').default('[]'),
  suggestion: text('suggestion').default(''),
  mode: text('mode').default('rule'),
  created_at: text('created_at').default(''),
});

export const chainEntries = sqliteTable(
  'chain_entries',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    project_id: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    seq: integer('seq').default(0),
    kind: text('kind').default('note'),
    title: text('title').default(''),
    body: text('body').default(''),
    ref_type: text('ref_type').default(''),
    ref_id: integer('ref_id'),
    created_at: text('created_at').default(''),
  },
  (t) => [index('idx_chain_project').on(t.project_id, t.seq)],
);

export const agentSessions = sqliteTable(
  'agent_sessions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    project_id: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
    title: text('title').default('新对话'),
    allow_write: integer('allow_write').default(1),
    pinned: integer('pinned').default(0),
    created_at: text('created_at').default(''),
    updated_at: text('updated_at').default(''),
  },
  (t) => [index('idx_agent_sessions_updated').on(t.pinned, t.updated_at)],
);

export const agentMessages = sqliteTable(
  'agent_messages',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    session_id: integer('session_id')
      .notNull()
      .references(() => agentSessions.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    content: text('content').default(''),
    steps_json: text('steps_json').default('[]'),
    rounds: integer('rounds').default(0),
    offline: integer('offline').default(0),
    model: text('model').default(''),
    created_at: text('created_at').default(''),
  },
  (t) => [index('idx_agent_messages_session').on(t.session_id, t.id)],
);

/** 表清单：迁移自检与「记录数对照」都从这里取，避免手写漏表。 */
export const ALL_TABLES = [
  projects,
  sites,
  siteLayerAssets,
  cases,
  debates,
  zonings,
  thoughtChains,
  assets,
  images,
  attachments,
  memoranda,
  massings,
  styles,
  chainEntries,
  agentSessions,
  agentMessages,
] as const;

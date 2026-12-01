// 旧分区批量重算：把旧版手工画的示意坐标换成新版算法结果。
// 用法：
//   node tools/rezoning.mjs --dry          只看会改什么，不写库
//   node tools/rezoning.mjs                真改（改前自动备份原坐标到 site_data）
//   node tools/rezoning.mjs --rollback     用备份回退
//
// 只动「被判为旧版示意坐标」的行（legacy_note 非空）；新算法生成的分区不碰。
//
// 2026-12-02：legacy 退役后改写。
// 原来靠 server/src 的 db.mjs / util.mjs / getZoning；那些已经删了。
// 现在直接用 node:sqlite（Node 22 内置）读写，算法从 @archai/core 取 ——
// 这个脚本要动的是用户的真实数据，所以依赖链越短越好，不再引第三方。
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { planZones, buildSvg, normalizeZones, zoneFillNote } from '../packages/core/dist/index.js';

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry');
const rollback = args.has('--rollback');

const DB_FILE = process.env.ARCHAI_DB || path.join(process.cwd(), 'data', 'archai.sqlite');
const BACKUP_KEY = 'legacy_zones_backup';

function nowIso() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

function zonesFingerprint(zones) {
  return zones.map((z) => `${z.label}:${z.x},${z.y},${z.w},${z.h}`).join('|');
}

function parseJson(value, fallback) {
  try {
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

const db = new DatabaseSync(DB_FILE);

// legacy_note 不是数据库列 —— 它是接口返回时用 zoneFillNote 算出来的
// （zoneFillNote 判断这套坐标是不是旧版手工画的示意值）。
// 所以筛选必须在 JS 里做，不能写成 WHERE。
// 实际列（PRAGMA table_info 实测）：
//   id, project_id, name, analysis, zones, svg, created_at, strategy,
//   site_w, site_d, site_area, revision, site_data, updated_at
// 没有 site / brief —— 任务书在 projects 表，靠 project_id 关联。
const allRows = db
  .prepare(
    `SELECT z.id, z.project_id, z.name, z.zones, z.svg, z.site_w, z.site_d, z.site_area, z.site_data,
            p.brief AS brief, p.site AS site
     FROM zonings z LEFT JOIN projects p ON p.id = z.project_id`,
  )
  .all();

const rows = allRows.filter((row) => {
  const info = {
    width: Number(row.site_w) || 0,
    depth: Number(row.site_d) || 0,
    area: Number(row.site_area) || 0,
  };
  const zones = normalizeZones(parseJson(row.zones, []), info);
  return zoneFillNote(zones, info.area) !== '';
});

console.log(`全部 ${allRows.length} 条，其中旧版示意坐标 ${rows.length} 条（${dryRun ? '只读' : rollback ? '回退' : '将写入'}）`);

let changed = 0;
for (const row of rows) {
  const zones = parseJson(row.zones, []);
  const siteData = parseJson(row.site_data, {});

  if (rollback) {
    const backup = siteData[BACKUP_KEY];
    if (!backup) {
      console.log(`  跳过 ${row.id}：没有备份`);
      continue;
    }
    if (!dryRun) {
      db.prepare('UPDATE zonings SET zones = ?, site_data = ?, updated_at = ? WHERE id = ?').run(
        backup.zones,
        JSON.stringify({ ...siteData, [BACKUP_KEY]: undefined }),
        nowIso(),
        row.id,
      );
    }
    console.log(`  回退 ${row.id}`);
    changed += 1;
    continue;
  }

  // 用当前算法重算：输入与线上一致（站点尺寸来自列，不是 site_data）
  const site = {
    width: Number(row.site_w) || 0,
    depth: Number(row.site_d) || 0,
    area: Number(row.site_area) || 0,
  };
  const planned = planZones({ site, brief: row.brief ?? '' });
  if (!planned?.zones?.length) {
    console.log(`  跳过 ${row.id}：算法没有产出分区`);
    continue;
  }

  const before = zonesFingerprint(zones);
  const after = zonesFingerprint(planned.zones);
  if (before === after) {
    console.log(`  未变 ${row.id}`);
    continue;
  }

  if (!dryRun) {
    // 先备份原坐标再写：这个脚本动的是用户数据，回退路径必须存在
    db.prepare('UPDATE zonings SET zones = ?, svg = ?, site_data = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(planned.zones),
      buildSvg(planned),
      JSON.stringify({ ...siteData, [BACKUP_KEY]: { zones: row.zones, at: nowIso() } }),
      nowIso(),
      row.id,
    );
  }
  console.log(`  ${dryRun ? '将改' : '已改'} ${row.id}：${zones.length} → ${planned.zones.length} 块`);
  changed += 1;
}

db.close();
console.log(`${dryRun ? '会改' : '已改'} ${changed} 条`);
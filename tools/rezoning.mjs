// 旧分区批量重算：把旧版手工画的示意坐标换成新版算法结果。
// 用法：
//   node tools/rezoning.mjs --dry          只看会改什么，不写库
//   node tools/rezoning.mjs                真改（改前自动备份原坐标到 site_data）
//   node tools/rezoning.mjs --rollback     用备份回退
//
// 只动「被判为旧版示意坐标」的行（legacy_note 非空）；新算法生成的分区不碰。
import { one, all, run } from '../server/src/db.mjs';
import { planZones, buildSvg, getZoning } from '../server/src/services/zoning.mjs';
import { nowIso } from '../server/src/util.mjs';

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry');
const rollback = args.has('--rollback');

const BACKUP_KEY = 'legacy_zones_backup';

function zonesFingerprint(zones) {
  return zones.map((z) => `${z.label}:${z.x},${z.y},${z.w},${z.h}`).join('|');
}

function looksLegacy(zoning) {
  return Boolean(zoning.legacy_note);
}

function report(line) {
  console.log(line);
}

// ===== 回退 =====
if (rollback) {
  let restored = 0;
  for (const row of all('SELECT id, project_id, site_data FROM zonings')) {
    let data = {};
    try { data = JSON.parse(row.site_data || '{}'); } catch { continue; }
    const backup = data[BACKUP_KEY];
    if (!backup) continue;
    if (dryRun) {
      report(`[dry] 分区 #${row.id} 会回退到 ${backup.zones.length} 个区（备份于 ${backup.at}）`);
      continue;
    }
    run(
      'UPDATE zonings SET zones = ?, site_w = ?, site_d = ?, site_area = ?, svg = ?, updated_at = ? WHERE id = ?',
      JSON.stringify(backup.zones),
      backup.site_w, backup.site_d, backup.site_area, backup.svg || '',
      nowIso(), row.id,
    );
    // 回退后把备份标记为已用，避免重复回退到同一份
    delete data[BACKUP_KEY];
    run('UPDATE zonings SET site_data = ? WHERE id = ?', JSON.stringify(data), row.id);
    restored += 1;
  }
  report(dryRun ? `[dry] 会回退 ${restored} 条` : `已回退 ${restored} 条`);
  process.exit(0);
}

// ===== 重算 =====
const rows = all('SELECT id, project_id, name FROM zonings ORDER BY id');
let changed = 0;
let skipped = 0;
let failed = 0;

for (const row of rows) {
  const zoning = getZoning(row.id);
  if (!looksLegacy(zoning)) {
    report(`跳过 #${row.id}：不是旧版示意坐标（${zoning.legacy_note ? '仍被判旧' : '新算法生成'}）`);
    skipped += 1;
    continue;
  }

  const project = one('SELECT id, name, brief, site FROM projects WHERE id = ?', row.project_id);
  if (!project) {
    report(`跳过 #${row.id}：找不到所属项目`);
    skipped += 1;
    continue;
  }

  let planned;
  try {
    // planZones 返回 { info, zones, analysis, budget, constraints }，不生成 SVG。
    // 名字与画布由调用方给：这里沿用原分区的名字。
    planned = planZones({ site: project.site || '', brief: project.brief || '' });
  } catch (err) {
    report(`跳过 #${row.id}：重算失败（${err.message}）`);
    failed += 1;
    continue;
  }

  const before = {
    zones: zoning.zones,
    site_w: zoning.site_w,
    site_d: zoning.site_d,
    site_area: zoning.site_area,
    svg: zoning.svg,
    at: nowIso(),
  };
  const sumBefore = zoning.zones.reduce((s, z) => s + (Number(z.area) || 0), 0);
  const sumAfter = planned.zones.reduce((s, z) => s + (Number(z.area) || 0), 0);
  const plannedSite = { ...planned.info };
  const plannedSvg = buildSvg({
    zones: planned.zones,
    info: plannedSite,
    title: zoning.name || project.name,
    analysis: planned.analysis || '',
  });

  report(`分区 #${row.id}（${project.name}）`);
  report(`  改前：${zoning.zones.length} 个区，合计 ${Math.round(sumBefore)} ㎡ / 基地 ${zoning.site_area} ㎡`);
  report(`  改后：${planned.zones.length} 个区，合计 ${Math.round(sumAfter)} ㎡ / 基地 ${plannedSite.area} ㎡`);
  report(`  坐标：${zonesFingerprint(zoning.zones).slice(0, 70)}…`);
  report(`    → ${zonesFingerprint(planned.zones).slice(0, 70)}…`);

  if (dryRun) {
    report('  [dry] 不写库');
    changed += 1;
    continue;
  }

  // 备份原坐标进 site_data：能回退，也不占多余表。
  let siteData = {};
  try { siteData = JSON.parse(one('SELECT site_data FROM zonings WHERE id = ?', row.id)?.site_data || '{}'); } catch { siteData = {}; }
  // 已有备份就不覆盖（第一次的原始值才叫原始值）。
  if (!siteData[BACKUP_KEY]) siteData[BACKUP_KEY] = before;

  run(
    'UPDATE zonings SET zones = ?, site_w = ?, site_d = ?, site_area = ?, analysis = ?, svg = ?, site_data = ?, revision = COALESCE(revision, 1) + 1, updated_at = ? WHERE id = ?',
    JSON.stringify(planned.zones),
    Number(plannedSite.width) || zoning.site_w,
    Number(plannedSite.depth) || zoning.site_d,
    Number(plannedSite.area) || zoning.site_area,
    planned.analysis || zoning.analysis || '',
    plannedSvg,
    JSON.stringify(siteData),
    nowIso(), row.id,
  );
  changed += 1;
  report('  已写入（原坐标备份在 site_data.legacy_zones_backup）');
}

report('');
report(`${dryRun ? '[dry] ' : ''}重算 ${changed} 条，跳过 ${skipped} 条，失败 ${failed} 条`);
if (changed && !dryRun) report('回退：node tools/rezoning.mjs --rollback');

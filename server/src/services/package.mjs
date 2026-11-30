// 成果包导出：把一轮方案的图纸、模型、指标与推导装进一个 zip，并附清单。
// 零依赖：自己写 store（不压缩）模式的 zip；目录与文件都带 CRC32，任何解压工具都能读。
import { nowIso, round, csvEscape } from '../util.mjs';
import { listZonings } from './zoning.mjs';
import { listMassings, massingExports } from './massing.mjs';
import { listStyles } from './style.mjs';
import { exportMarkdown } from './chain.mjs';
import { buildProperties } from './properties.mjs';

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c;
  }
  return table;
})();

function crc32(buffer) {
  let crc = -1;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ buffer[i]) & 0xff];
  }
  return (crc ^ -1) >>> 0;
}

// 只写 store 模式：零依赖不需要压缩率，能稳定被系统解压工具打开更重要。
export function buildZip(files = []) {
  const chunks = [];
  const central = [];
  let offset = 0;
  const utf8 = (text) => Buffer.from(text, 'utf8');

  for (const file of files) {
    const name = utf8(String(file.name || 'file').replace(/^\/+/, ''));
    const data = Buffer.isBuffer(file.data) ? file.data : Buffer.from(String(file.data ?? ''), 'utf8');
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);        // 需要的解压版本
    local.writeUInt16LE(0x0800, 6);    // 文件名 UTF-8
    local.writeUInt16LE(0, 8);         // store
    local.writeUInt16LE(0, 10);        // 时间
    local.writeUInt16LE(0, 12);        // 日期
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, name, data);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(0, 10);
    entry.writeUInt16LE(0, 12);
    entry.writeUInt16LE(0, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt16LE(0, 30);
    entry.writeUInt16LE(0, 32);
    entry.writeUInt16LE(0, 34);
    entry.writeUInt16LE(0, 36);
    entry.writeUInt32LE(0, 38);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, name);

    offset += local.length + name.length + data.length;
  }

  const centralSize = central.reduce((sum, buf) => sum + buf.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...chunks, ...central, end]);
}

function safeBase(name = '项目') {
  return String(name).replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || '项目';
}

// 汇总成果包：缺哪件就在清单里点名，不静默跳过。
function collectPackage(project) {
  const missing = [];
  const files = [];

  const zonings = listZonings(project.id);
  const zoning = zonings[0] || null;
  if (zoning?.svg) {
    files.push({ name: 'drawings/zoning.svg', data: zoning.svg });
    files.push({ name: 'drawings/zoning.json', data: JSON.stringify({
      id: zoning.id,
      name: zoning.name,
      site: { width: zoning.site_w, depth: zoning.site_d, area: zoning.site_area },
      analysis: zoning.analysis,
      zones: zoning.zones,
    }, null, 2) });
  } else {
    missing.push('分区图（先在第 4 步生成分区）');
  }

  const massings = listMassings(project.id);
  const massing = massings[0] || null;
  if (massing) {
    const out = massingExports(massing);
    files.push({ name: 'model/massing.obj', data: out.obj });
    files.push({ name: 'model/massing-envelope.obj', data: out.objEnvelope });
    files.push({ name: 'model/massing-axo.svg', data: out.axo });
    // 剖面：横剖与纵剖各一张，切线自动选能切到最多体块的位置。
    files.push({ name: 'drawings/section-ns.svg', data: out.section });
    files.push({ name: 'drawings/section-ew.svg', data: out.sectionEw });
    files.push({ name: 'model/rules.json', data: JSON.stringify(out.rules, null, 2) });
    files.push({ name: 'model/blocks.json', data: JSON.stringify(massing.blocks, null, 2) });
    // 属性集：按 IFC 习惯的 Pset_* 命名，带单位；与 rules.json 分工见 ADR-0006。
    files.push({
      name: 'model/properties.json',
      data: JSON.stringify(buildProperties({
        blocks: massing.blocks,
        levels: massing.levels || [],
        site: massing.rules?.site || {},
        projectName: project.name,
      }), null, 2),
    });
  } else {
    missing.push('体块模型与轴测（先在第 5 步生成体块）');
  }

  const styles = listStyles(project.id);
  const style = styles[0] || null;
  if (style) {
    files.push({ name: 'analysis/style.json', data: JSON.stringify({
      leading: style.leading,
      mode: style.mode,
      suggestion: style.suggestion,
      dims: style.dims,
    }, null, 2) });
  } else {
    missing.push('风格评估（先在第 6 步评估一次）');
  }

  const chain = exportMarkdown(project.id, project.name);
  files.push({ name: 'analysis/chain.md', data: chain });
  if (chain.includes('暂无记录')) missing.push('思维链记录（导出时还没有任何记录，文件为空）');

  // 指标表：一行一个口径，方便直接贴进汇报。
  const rows = [['指标', '数值', '口径']];
  const siteArea = Number(zoning?.site_area) || Number(project.site_data?.area) || 0;
  if (zoning) {
    const built = zoning.zones.filter((zone) => zone.kind === 'volume' || zone.kind === 'support');
    const footprint = built.reduce((sum, zone) => sum + zone.area, 0);
    rows.push(['基地面积', round(siteArea, 1), '红线内，m²']);
    rows.push(['建筑基底', round(footprint, 1), '可建分区占地，m²']);
  }
  if (project.brief) {
    rows.push(['任务书字数', String(project.brief).length, '含全部正文，供核对']);
  }
  if (massing) {
    const summary = massing.rules?.summary || {};
    rows.push(['体块基底', summary.footprint ?? '', '体块占地，m²']);
    rows.push(['估算建筑面积', summary.gfa ?? '', '体块基底 × 层数，m²']);
    rows.push(['容积率', summary.far ?? '', 'GFA ÷ 基地面积']);
    rows.push(['最高点', summary.maxHeight ?? '', 'm']);
  }
  if (style) {
    rows.push(['风格倾向', (style.leading || []).join('、') || '中性', '文本证据评分，非定论']);
  }
  const vertical = zoning?.site_data?.vertical || project.site_data?.vertical || null;
  if (vertical) {
    const v = vertical;
    rows.push(['场地高差', v.drop ?? '', 'm']);
    rows.push(['地下层数', v.basement?.floors ?? '', v.basement?.uses?.join('、') || '']);
  }
  const metrics = rows.map((row) => row.map(csvEscape).join(',')).join('\n');
  files.push({ name: 'indicators.csv', data: `\uFEFF${metrics}\n` });

  const generatedAt = nowIso();
  const rows2 = [
    zoning && '| drawings/zoning.svg | 功能分区图 | 红线、网格、指北针、比例尺；坐标归一化 0–100 |',
    zoning && '| drawings/zoning.json | 分区数据 | 分区坐标、面积（m²）、层数 |',
    massing && '| model/massing.obj | 体块 OBJ（逐层出块）| 每层按实际轮廓 8 顶点 6 面，能量退台；原点西南角、米制、含 site_boundary |',
    massing && '| model/massing-envelope.obj | 体块 OBJ（整体包络）| 每块 8 顶点 6 面，丢退台；给只吃简单几何的导入器 |',
    massing && '| model/massing-axo.svg | 体块轴测 | 等距投影，单位米 |',
    massing && '| model/rules.json | 参数化规则 | 体块尺寸、层数、层高、退让建议、面积口径 |',
    massing && '| model/blocks.json | 体块原始数据 | 未归一化，便于二次处理 |',
    massing && '| model/properties.json | 构件属性集 | Pset_Common/Geometry/FireSafety/Material，带单位；schema archai-properties/1 |',
    style && '| analysis/style.json | 风格评分 | 六维 0–10，含依据片段或语义标注 |',
    '| analysis/chain.md | 思维链 | 带时间戳的推导条目 |',
    '| indicators.csv | 指标表 | 与上方一致，可直接贴进汇报 |',
  ].filter(Boolean);

  const manifest = [
    `# ${project.name} · 成果包`,
    '',
    `- 生成时间：${generatedAt.slice(0, 16).replace('T', ' ')}`,
    `- 项目：${project.name}（#${project.id}）`,
    `- 生成工具：ArchAI Studio（本地，单用户）`,
    '',
    '## 包含的文件',
    '',
    '| 文件 | 内容 | 口径 |',
    '|---|---|---|',
    ...rows2,
    '',
    '## 缺失的件',
    '',
    missing.length ? missing.map((item) => `- ${item}`).join('\n') : '无：本轮八阶段产出齐全。',
    '',
    '## 使用说明',
    '',
    '- OBJ 可直接导入 SketchUp / Rhino / Blender，量出来就是真实尺寸。',
    '- 若后续改了分区或体块，重新导出即可，本包不参与版本管理。',
    '',
  ].join('\n');

  files.unshift({ name: 'README.md', data: manifest });

  return {
    files,
    missing,
    generatedAt,
    name: `${safeBase(project.name)}-成果包-${generatedAt.slice(0, 10)}.zip`,
  };
}

// 对外只留这一个入口：收集 + 打包。
export function buildPackageZip(project) {
  const collected = collectPackage(project);
  return { ...collected, zip: buildZip(collected.files) };
}

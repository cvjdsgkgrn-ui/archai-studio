// 第 9 阶段：全链路成果交付完备度审计、设计交付说明书 / 客装主材表与标准 .ZIP 打包引擎
// - 汇总场地、任务书、分区、三维体块、参数化平面（分楼层 DXF）、五立面与剖面（7 视角 DXF）及客装材质表
// - 纯 TypeScript 零依赖实现标准 PKZIP（STORE + CRC-32 + UTF-8 文件名标志），可直接被 macOS / Windows / CAD 解压
import {
  ELEVATION_VIEW_META,
  ROOF_FINISH_META,
  SHADING_STYLE_META,
  TERRACE_CANOPY_META,
  buildElevationDxf,
  buildInitialFacadeSpec,
  buildRoofPlanDxf,
  projectElevationView,
  projectRoofPlan,
  type ElevationView,
  type FacadeMaterialSpec,
} from './facade-elevation.js';
import {
  buildGroupedFloorPlanDxf,
  triggerBlobDownload,
} from './floor-plan-export.js';
import {
  buildInitialFloorPlanModel,
  resolveFloorLevels,
  type FloorPlanModel,
} from './floor-plan-model.js';
import type {
  Asset,
  Attachment,
  Massing,
  Project,
  StyleRecord,
  Zoning,
} from './types.js';

export interface FullChainDeliverableContext {
  project: Project | undefined;
  zonings: Zoning[];
  massings: Massing[];
  styles: StyleRecord[];
  assets: Asset[];
  attachments: Attachment[];
}

type DeliverableCheckStatus = 'ready' | 'partial' | 'missing';

interface DeliverableStageCheck {
  key: string;
  label: string;
  status: DeliverableCheckStatus;
  summary: string;
}

export interface FullChainAuditResult {
  checks: DeliverableStageCheck[];
  readyCount: number;
  totalCount: number;
  scorePct: number;
  missingLabels: string[];
}

export interface DeliverableFileEntry {
  path: string;
  content: string | Uint8Array;
}

/** 审计项目从前期场地到五立面材质的全链路交付完备度（共 8 项核心交付维度）。 */
export function auditFullChainDeliverables(
  ctx: FullChainDeliverableContext,
): FullChainAuditResult {
  const { project, zonings, massings, styles, assets, attachments } = ctx;
  const latestZoning = zonings[0] ?? null;
  const latestMassing = massings[0] ?? null;
  const latestStyle = styles[0] ?? null;
  const siteData = project?.site_data ?? {};
  const savedPlan = siteData.floorPlan as FloorPlanModel | undefined;
  const savedFacade = siteData.facadeSpec as Partial<FacadeMaterialSpec> | undefined;

  const hasSite = Boolean(project?.site?.trim() || Object.keys(siteData).length > 0);
  const hasBrief = Boolean(project?.brief?.trim());
  const hasZoning = Boolean(latestZoning && latestZoning.zones.length > 0);
  const hasMassing = Boolean(latestMassing && latestMassing.blocks.length > 0);
  const wallCount = savedPlan?.walls?.length ?? 0;
  const openingCount = savedPlan?.openings?.length ?? 0;
  const colCount = savedPlan?.columns?.length ?? 0;
  const hasSavedPlan = Boolean(savedPlan && savedPlan.version === 1);
  const hasStyle = Boolean(latestStyle && latestStyle.dims.length > 0);
  const hasFacadeSpec = Boolean(savedFacade && savedFacade.version === 1);
  const assetTotal = assets.length + attachments.length;

  const checks: DeliverableStageCheck[] = [
    {
      key: 'site',
      label: '场地与红线条件',
      status: hasSite ? 'ready' : 'missing',
      summary: hasSite
        ? project?.site?.trim()
          ? `已录入场地信息（${project.site.trim().slice(0, 28)}）`
          : '已配置场地与退线数据'
        : '尚未录入场地轮廓或退线条件',
    },
    {
      key: 'brief',
      label: '设计任务书',
      status: hasBrief ? 'ready' : 'missing',
      summary: hasBrief
        ? `已编写任务书（${project!.brief!.trim().length} 字）`
        : '尚未填写设计任务书',
    },
    {
      key: 'zoning',
      label: '功能分区与泡泡图',
      status: hasZoning ? 'ready' : 'missing',
      summary: hasZoning
        ? `已生成 ${latestZoning!.zones.length} 个功能分区（${latestZoning!.name || '默认方案'}）`
        : '尚未生成功能分区方案',
    },
    {
      key: 'massing',
      label: '三维体块与形体',
      status: hasMassing ? 'ready' : 'missing',
      summary: hasMassing
        ? `${latestMassing!.blocks.length} 个体块 · 总建面 ${Math.round(latestMassing!.total_floor_area)} ㎡`
        : '尚未生成三维体块模型',
    },
    {
      key: 'floorPlan',
      label: '参数化平面构件',
      status: hasSavedPlan && wallCount > 0 ? 'ready' : hasSavedPlan ? 'partial' : 'missing',
      summary: hasSavedPlan
        ? `${wallCount} 道墙 · ${openingCount} 个门窗 · ${colCount} 根柱 · ${savedPlan!.stairs.length} 座楼梯`
        : '尚未在深化阶段保存平面图（打包时将按体块自动推导底图）',
    },
    {
      key: 'style',
      label: '风格谱系评估',
      status: hasStyle ? 'ready' : 'missing',
      summary: hasStyle
        ? `主导倾向：${latestStyle!.leading.join('、') || '中性'}`
        : '尚未执行六维风格评估',
    },
    {
      key: 'facade',
      label: '五立面与客装材质',
      status: hasFacadeSpec ? 'ready' : hasMassing ? 'partial' : 'missing',
      summary: hasFacadeSpec
        ? `${savedFacade!.presetName ?? '已保存方案'} · ${ROOF_FINISH_META[savedFacade!.roofFinish ?? 'terrace']}`
        : '尚未手动保存材质方案（打包时按默认/风格自动匹配）',
    },
    {
      key: 'assets',
      label: '参考素材与附件',
      status: assetTotal > 0 ? 'ready' : 'partial',
      summary:
        assetTotal > 0
          ? `已入库 ${assets.length} 条素材、${attachments.length} 个项目附件`
          : '暂无附加素材或 PDF 附件（可选）',
    },
  ];

  const readyCount = checks.filter((c) => c.status === 'ready').length;
  const partialCount = checks.filter((c) => c.status === 'partial').length;
  const totalCount = checks.length;
  const scorePct = Math.round(((readyCount + partialCount * 0.5) / totalCount) * 100);
  const missingLabels = checks.filter((c) => c.status !== 'ready').map((c) => c.label);

  return { checks, readyCount, totalCount, scorePct, missingLabels };
}

function csvCell(val: string | number): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/** 生成 UTF-8 BOM 格式的建筑外立面、第五立面与客装室内主材清单（Excel / Numbers 直接打开不乱码）。 */
export function buildMaterialScheduleCsv(
  spec: FacadeMaterialSpec,
  projectName: string,
): string {
  const rows: [string, string, string, string][] = [
    ['分类', '部位 / 控制项', '材质与做法', '控制参数 / 色值'],
    ['外立面', '外墙主材', spec.exteriorWallName, spec.exteriorWallColor],
    ['外立面', '立面线条与遮阳', `${spec.accentName}（${SHADING_STYLE_META[spec.shadingStyle]}）`, `模数 ${spec.moduleM}m · ${spec.accentColor}`],
    ['外立面', '门窗框料', spec.frameName, `目标窗墙比 ${spec.targetWwrPct}% · ${spec.frameColor}`],
    ['外立面', '幕墙 / 门窗玻璃', '中空 Low-E 建筑玻璃', spec.glazingColor],
    ['第五立面（屋顶）', '屋面饰面与压顶', `${spec.roofName} · ${ROOF_FINISH_META[spec.roofFinish]}`, `女儿墙 ${spec.parapetHeightM}m · 找坡 ${spec.roofSlopePct}%`],
    ['第五立面（屋顶）', '露台铺装主材', spec.terraceFinishName, spec.roofColor],
    ['第五立面（屋顶）', '露台 / 屋顶顶盖构架', TERRACE_CANOPY_META[spec.terraceCanopy], spec.terraceCanopy === 'none' ? '—' : `构架净高 ${spec.canopyHeightM}m`],
    ['客装室内', '室内地坪主材', spec.interiorFloorName, projectName],
    ['客装室内', '室内墙面主材', spec.interiorWallName, projectName],
    ['客装室内', '室内吊顶主材', spec.interiorCeilingName, projectName],
  ];

  return `\uFEFF${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** 生成全链路建筑与客装设计交付说明书（Markdown）。 */
export function buildDesignDossierMarkdown(ctx: FullChainDeliverableContext): string {
  const { project, zonings, massings, styles, assets, attachments } = ctx;
  const projectName = project?.name?.trim() || `项目 #${project?.id ?? '未命名'}`;
  const audit = auditFullChainDeliverables(ctx);
  const latestZoning = zonings[0] ?? null;
  const latestMassing = massings[0] ?? null;
  const latestStyle = styles[0] ?? null;
  const spec = buildInitialFacadeSpec(project, latestStyle);
  const plan = buildInitialFloorPlanModel(project, latestMassing, 8, 8);
  const levels = resolveFloorLevels(latestMassing, plan.customLevels);
  const southProj = projectElevationView(latestMassing, plan, 'south', spec);
  const roofProj = projectRoofPlan(latestMassing, plan, spec);

  const lines: string[] = [
    `# ${projectName} · 全链路建筑与客装设计交付说明书`,
    '',
    `- 生成时间：${new Date().toLocaleString('zh-CN')}`,
    `- 全链路完备度：${audit.scorePct}%（${audit.readyCount} / ${audit.totalCount} 项完全就绪）`,
    '',
    '## 1. 全链路交付完备度清单',
    '',
    '| 环节 | 状态 | 当前说明 |',
    '| --- | --- | --- |',
    ...audit.checks.map(
      (c) =>
        `| ${c.label} | ${c.status === 'ready' ? '已就绪' : c.status === 'partial' ? '部分完成' : '待补充'} | ${c.summary} |`,
    ),
    '',
    '## 2. 场地条件与设计任务书',
    '',
    `- 场地描述：${project?.site?.trim() || '（未填写）'}`,
    `- 设计任务书：${project?.brief?.trim() || '（未填写）'}`,
    '',
    '## 3. 功能分区与三维体块指标',
    '',
    latestZoning
      ? `- 最新分区方案：**${latestZoning.name || '默认方案'}**（共 ${latestZoning.zones.length} 个功能区，策略：${latestZoning.strategy || '默认'}）`
      : '- 功能分区：尚未生成',
    latestMassing
      ? `- 最新三维体块：**${latestMassing.name || '默认体块'}**（${latestMassing.blocks.length} 个体块，总建筑面积 ${Math.round(latestMassing.total_floor_area)} ㎡，共 ${levels.length} 层，建筑总高 ${southProj.maxHeightM.toFixed(2)} m）`
      : '- 三维体块：尚未生成（按默认体块示意）',
    '',
    '## 4. 参数化平面构件汇总',
    '',
    `- 轴网跨度：X=${plan.gridX}m / Y=${plan.gridY}m（轴线 ${plan.axes.length} 条）`,
    `- 水平剖切标高：本层楼面 +${plan.cutOffsetM.toFixed(2)} m（GB/T 50104）`,
    `- 构件数量：墙体 ${plan.walls.length} 道、门窗洞口 ${plan.openings.length} 个、结构柱 ${plan.columns.length} 根、楼梯间 ${plan.stairs.length} 座`,
    '',
    '## 5. 五立面（含屋顶与露台）及客装材质控制表',
    '',
    `- 风格倾向：${latestStyle ? latestStyle.leading.join('、') || '中性' : '未评估'}`,
    `- 立面与材质预设：**${spec.presetName}**`,
    `- 外墙主材：${spec.exteriorWallName}（${spec.exteriorWallColor}）`,
    `- 遮阳与分格：${SHADING_STYLE_META[spec.shadingStyle]} · 模数 ${spec.moduleM} m`,
    `- 窗墙比控制：南立面实测 ${southProj.wwrPct}% / 目标 ${spec.targetWwrPct}%`,
    `- 第五立面（屋顶与露台）：${ROOF_FINISH_META[spec.roofFinish]} · 屋面总面积 ${roofProj.totalRoofAreaM2} ㎡ · 露台面积 ${roofProj.terraceAreaM2} ㎡ · 排水找坡 ${spec.roofSlopePct}%`,
    `- 露台 / 屋顶顶盖构架：${TERRACE_CANOPY_META[spec.terraceCanopy]}${spec.terraceCanopy !== 'none' ? `（净高 ${spec.canopyHeightM} m）` : ''} · 铺装：${spec.terraceFinishName}`,
    `- 客装室内主材：地坪「${spec.interiorFloorName}」 / 墙面「${spec.interiorWallName}」 / 吊顶「${spec.interiorCeilingName}」`,
    '',
    '## 6. 登记素材与项目附件',
    '',
    `- 登记素材：${assets.length} 条`,
    `- 上传附件：${attachments.length} 个`,
    '',
  ];

  return lines.join('\n');
}

const ELEVATION_EXPORT_VIEWS: { view: ElevationView; prefix: string }[] = [
  { view: 'south', prefix: '01-南立面-south' },
  { view: 'north', prefix: '02-北立面-north' },
  { view: 'east', prefix: '03-东立面-east' },
  { view: 'west', prefix: '04-西立面-west' },
  { view: 'roof', prefix: '05-第五立面屋顶露台-roof' },
  { view: 'section-aa', prefix: '06-AA横剖面-section-aa' },
  { view: 'section-bb', prefix: '07-BB纵剖面-section-bb' },
];

/** 组装全链路交付包文件树（按建筑交付专业分目录，可直接打成 .ZIP）。 */
export function buildDeliverableFiles(
  ctx: FullChainDeliverableContext,
): DeliverableFileEntry[] {
  const { project, zonings, massings, styles, assets, attachments } = ctx;
  const projectName = project?.name?.trim() || `project-${project?.id ?? 1}`;
  const latestMassing = massings[0] ?? null;
  const latestStyle = styles[0] ?? null;
  const spec = buildInitialFacadeSpec(project, latestStyle);
  const plan = buildInitialFloorPlanModel(project, latestMassing, 8, 8);
  const levels = resolveFloorLevels(latestMassing, plan.customLevels);

  const files: DeliverableFileEntry[] = [];

  // 00 设计说明、完备度与全链路结构化 JSON
  files.push({
    path: '00_设计说明与指标汇总/设计交付说明书.md',
    content: buildDesignDossierMarkdown(ctx),
  });
  files.push({
    path: '00_设计说明与指标汇总/全链路数据包.json',
    content: JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        project: project
          ? { id: project.id, name: project.name, site: project.site, brief: project.brief }
          : null,
        audit: auditFullChainDeliverables(ctx),
        latestZoning: zonings[0] ?? null,
        latestMassing,
        floorPlan: plan,
        facadeSpec: spec,
        latestStyle,
        assets,
        attachments: attachments.map((a) => ({ id: a.id, name: a.name, kind: a.kind, size: a.size })),
      },
      null,
      2,
    ),
  });

  // 01 参数化平面分楼层 CAD DXF
  for (const lv of levels) {
    files.push({
      path: `01_平面施工底图_CAD/${lv.label}-平面图-cad-layers.dxf`,
      content: buildGroupedFloorPlanDxf(latestMassing, plan, levels, lv.floor),
    });
  }

  // 02 五立面（含屋顶与露台）+ 两向剖面 CAD DXF
  const roofProj = projectRoofPlan(latestMassing, plan, spec);
  for (const item of ELEVATION_EXPORT_VIEWS) {
    if (ELEVATION_VIEW_META[item.view].isRoofPlan) {
      files.push({
        path: `02_五立面与剖面_CAD/${item.prefix}.dxf`,
        content: buildRoofPlanDxf(roofProj, spec),
      });
    } else {
      const proj = projectElevationView(latestMassing, plan, item.view, spec);
      files.push({
        path: `02_五立面与剖面_CAD/${item.prefix}.dxf`,
        content: buildElevationDxf(proj, spec),
      });
    }
  }

  // 03 建筑与客装主材清单 CSV
  files.push({
    path: '03_客装与立面材质表/建筑与客装主材表.csv',
    content: buildMaterialScheduleCsv(spec, projectName),
  });

  return files;
}

// ── 零依赖标准 PKZIP（STORE + CRC-32 + UTF-8 Flag 0x0800）打包器 ──
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const MAX_ZIP_ATTACHMENT_BYTES = 25 * 1024 * 1024;

function sanitizeZipFilename(raw: string, fallback: string): string {
  const cleaned = Array.from(String(raw ?? ''), (ch) => (ch.charCodeAt(0) < 32 ? '_' : ch))
    .join('')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .trim();
  return cleaned || fallback;
}

/** 区分 AI 渲染图/三维视口截图 与 常规项目附件（PDF / 图纸 / 参考图） */
export function classifyAttachmentFolder(att: Pick<Attachment, 'name' | 'kind' | 'mime'>): string {
  const lowerName = String(att.name ?? '').toLowerCase();
  const isImage =
    att.kind === 'image' ||
    String(att.mime ?? '').toLowerCase().startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|bmp)$/.test(lowerName);
  if (isImage && (lowerName.startsWith('ai-render-') || lowerName.startsWith('massing-') || lowerName.startsWith('render-'))) {
    return '04_AI效果图与视口渲染';
  }
  return '05_项目附件与参考资料';
}

export interface CollectAttachmentResult {
  entries: DeliverableFileEntry[];
  renderCount: number;
  otherCount: number;
  skipped: string[];
}

/**
 * 拉取项目已入库的二进制附件（AI 建筑效果图、视口截图、PDF / DOCX / CAD 参考等）并组装为 ZIP 条目。
 * 单个附件拉取失败或超过 25MB 上限时自动跳过并记录到 skipped，避免阻断主交付包下载。
 */
export async function collectAttachmentDeliverableEntries(
  attachments: Attachment[],
  fetchBytes: (attachment: Attachment) => Promise<Uint8Array | null>,
): Promise<CollectAttachmentResult> {
  const entries: DeliverableFileEntry[] = [];
  const skipped: string[] = [];
  const usedPaths = new Set<string>();
  let renderCount = 0;
  let otherCount = 0;

  for (const att of attachments) {
    if (att.size > MAX_ZIP_ATTACHMENT_BYTES) {
      skipped.push(`${att.name}（超过 25 MB 上限）`);
      continue;
    }
    let bytes: Uint8Array | null;
    try {
      bytes = await fetchBytes(att);
    } catch {
      bytes = null;
    }
    if (!bytes || bytes.byteLength === 0) {
      skipped.push(att.name || `附件 #${att.id}`);
      continue;
    }
    if (bytes.byteLength > MAX_ZIP_ATTACHMENT_BYTES) {
      skipped.push(`${att.name}（超过 25 MB 上限）`);
      continue;
    }

    const folder = classifyAttachmentFolder(att);
    const baseName = sanitizeZipFilename(att.name, `attachment-${att.id}`);
    let zipPath = `${folder}/${baseName}`;
    if (usedPaths.has(zipPath)) {
      const dot = baseName.lastIndexOf('.');
      const stem = dot > 0 ? baseName.slice(0, dot) : baseName;
      const ext = dot > 0 ? baseName.slice(dot) : '';
      let seq = 2;
      while (usedPaths.has(`${folder}/${stem}-${seq}${ext}`)) seq += 1;
      zipPath = `${folder}/${stem}-${seq}${ext}`;
    }
    usedPaths.add(zipPath);
    entries.push({ path: zipPath, content: bytes });
    if (folder === '04_AI效果图与视口渲染') renderCount += 1;
    else otherCount += 1;
  }

  return { entries, renderCount, otherCount, skipped };
}

/** 将 UTF-8 文本或二进制 Uint8Array 文件列表打包为标准 .ZIP 字节数组（STORE 无损存储，兼容所有系统解压工具）。 */
export function buildZipBytes(files: DeliverableFileEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.path);
    const dataBytes =
      file.content instanceof Uint8Array ? file.content : encoder.encode(file.content);
    const checksum = crc32(dataBytes);
    const size = dataBytes.length;

    // Local File Header (30 bytes + filename)
    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); // PK\x03\x04
    lv.setUint16(4, 20, true); // version needed: 2.0
    lv.setUint16(6, 0x0800, true); // general purpose bit 11: UTF-8 filename
    lv.setUint16(8, 0, true); // compression method: 0 (STORE)
    lv.setUint16(10, 0, true); // mod time
    lv.setUint16(12, 0x5421, true); // mod date
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);

    localParts.push(local, dataBytes);

    // Central Directory Header (46 bytes + filename)
    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true); // PK\x01\x02
    cv.setUint16(4, 20, true); // version made by
    cv.setUint16(6, 20, true); // version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // STORE
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);

    centralParts.push(central);
    offset += local.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // PK\x05\x06
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalSize);
  let cursor = 0;
  for (const part of localParts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  out.set(eocd, cursor);
  return out;
}

/** 触发浏览器下载全链路成果 .ZIP 压缩包，返回文件数与字节数。 */
export function downloadDeliverableZip(
  files: DeliverableFileEntry[],
  filename: string,
): { fileCount: number; bytes: number } {
  const bytes = buildZipBytes(files);
  const safeBytes = new Uint8Array(bytes.byteLength);
  safeBytes.set(bytes);
  const blob = new Blob([safeBytes], { type: 'application/zip' });
  triggerBlobDownload(blob, filename);
  return { fileCount: files.length, bytes: bytes.byteLength };
}

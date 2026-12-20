// 成果包与整库备份。
//
// 两条边界：
//   1. **备份绝不带密钥**：secrets.json 里有 API Key，而备份常被丢进网盘。
//   2. **安全拉链（VACUUM INTO）而不是复制文件**：WAL 下最新改动还在 -wal 里。
import { Inject, Injectable } from '@nestjs/common';
import type Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq, getTableName } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  buildDeepenInstruction,
  buildProperties,
  buildZip,
  chainToMarkdown,
  csvEscape,
  dxfSummary,
  ifcSummary,
  planBackcheck,
  readZip,
  toDxf,
  toIfc,
  type DeepenInstruction,
  type ZipFile,
} from '@archai/core';
import * as schema from '../../db/schema.js';
import { openDatabase, SchemaTooNewError } from '../../db/open.js';
import { DB_HANDLE } from '../project/project.tokens.js';
import { CONFIG, PATHS } from '../db/db.tokens.js';
import type { AppConfig, AppPaths } from '../../config.js';
import { HttpError, notFound } from '../../common/http-error.js';
import { ZONING_SVC } from '../zoning/zoning.tokens.js';
import { MASSING_SVC } from '../massing/massing.tokens.js';
import { STYLE_SVC } from '../style/style.tokens.js';
import { CHAIN_SVC } from '../chain/chain.tokens.js';
import type { ZoningService } from '../zoning/zoning.service.js';
import type { MassingService } from '../massing/massing.service.js';
import type { StyleService } from '../style/style.service.js';
import type { ChainService } from '../project/chain.service.js';
import { checkBackupZip } from './backup-verify.js';

export interface BackupResult {
  zip: Uint8Array;
  name: string;
  notes: string[];
  uploadCount: number;
  siteAssetCount: number;
  dbBytes: number;
}

export interface PackageResult {
  zip: Uint8Array;
  name: string;
  /** 缺了哪些件。在清单里点名，不静默跳过。 */
  missing: string[];
  files: string[];
}

export interface RestoreResult {
  ok: true;
  safetyBackup: string;
  restored: {
    projects: number;
    uploads: number;
    siteAssets: number;
    sqliteBytes: number;
  };
}

function safeSubPath(rootDir: string, rel: string): string | null {
  const clean = rel.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || clean.endsWith('/')) return null;
  const target = path.resolve(rootDir, clean);
  const diff = path.relative(rootDir, target);
  if (!diff || diff.startsWith('..') || path.isAbsolute(diff)) return null;
  return target;
}

/**
 * 文件名安全化：去掉路径分隔与保留字符，避免解压时越界。
 *
 * 控制字符按码点过滤而不是写进正则字面量 —— 正则里的 \u0000-\u001f
 * 读起来像乱码，而且会让 lint 的 no-control-regex 报警。
 */
const UNSAFE_FILENAME = new Set(['/', '\\', ':', '*', '?', '"', '<', '>', '|']);

function safeBase(name: string): string {
  const cleaned = Array.from(String(name ?? ''))
    .filter((ch) => {
      const code = ch.codePointAt(0) ?? 0;
      if (code < 0x20 || code === 0x7f) return false;
      return !UNSAFE_FILENAME.has(ch);
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  return cleaned || 'project';
}

/** 收集目录里的普通文件，跳过符号链接，避免备份把仓库外的东西带出去。 */
function collectDirectory(
  dir: string,
  prefix: string,
  depth = 0,
): { files: ZipFile[]; count: number } {
  if (depth > 4 || !existsSync(dir)) return { files: [], count: 0 };
  const files: ZipFile[] = [];
  let count = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = collectDirectory(full, `${prefix}/${entry.name}`, depth + 1);
      files.push(...nested.files);
      count += nested.count;
      continue;
    }
    if (!entry.isFile()) continue;
    try {
      files.push({ name: `${prefix}/${entry.name}`, data: readFileSync(full) });
      count += 1;
    } catch {
      // 单个损坏/占用文件不能把整份备份拖死；缺件由上层 README 计数说明。
    }
  }
  return { files, count };
}

function fileExtension(name: string): string {
  const ext = path.extname(String(name ?? '')).toLowerCase();
  return /^\.(png|jpg|jpeg|webp|pdf|gif|dxf)$/.test(ext) ? ext : '.bin';
}

/** 表格单元格转义：体块名可能带竖线，不转义会把列冲散（同 deepen.controller）。 */
function cell(text: string): string {
  return text.replace(/\|/g, '\\|');
}

/** 深化指令转 Markdown 作业单：一行 = 一个体块的一层，构件挂在该层。 */
function deepenToMarkdown(instruction: DeepenInstruction): string {
  const lines = [
    `# 深化作业单 · 项目 ${instruction.projectId}`,
    '',
    `- 版本：${instruction.version}（单位 ${instruction.units}）`,
    `- 正负零：${instruction.datum.level}，标高 ${instruction.datum.elevation} mm`,
    `- 容差：面积 ±${instruction.tolerance.areaPct}% / 高度 ±${instruction.tolerance.heightPct}% / 覆盖 ±${instruction.tolerance.coveragePct}% / 标高 ±${instruction.tolerance.elevationMm} mm`,
    '',
    '| 体块 | 名称 | 楼层 | 层高(mm) | 构件 |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const block of instruction.blocks) {
    for (const floor of block.floors) {
      const components = floor.components.length
        ? floor.components.map((component) => `${component.id} ×${component.qty}`).join('、')
        : '—';
      lines.push(
        `| ${cell(block.id)} | ${cell(block.name)} | ${cell(floor.level)} | ${floor.heightMm} | ${cell(components)} |`,
      );
    }
  }
  return `${lines.join('\n')}\n`;
}

@Injectable()
export class PackageService {
  constructor(
    @Inject(DB_HANDLE) private readonly db: BetterSQLite3Database<typeof schema>,
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(PATHS) private readonly paths: AppPaths,
    @Inject(ZONING_SVC) private readonly zoning: ZoningService,
    @Inject(MASSING_SVC) private readonly massing: MassingService,
    @Inject(STYLE_SVC) private readonly style: StyleService,
    @Inject(CHAIN_SVC) private readonly chain: ChainService,
    @Inject('RAW_DB') private readonly raw: Database.Database,
    @Inject('APP_VERSION') private readonly version: string,
  ) {}

  /** 备份包可用性预检：只读字节，不落盘。 */
  checkBackup(dataBase64: string) {
    if (typeof dataBase64 !== 'string') {
      throw new HttpError(400, 'dataBase64 必须是字符串');
    }
    const bytes = Buffer.from(dataBase64, 'base64');
    return checkBackupZip(bytes);
  }

  /** 从备份 zip 安全还原：先验包 + 迁移校验 + 备份当前库，再事务替换并恢复附件与底图资产。 */
  restoreBackup(dataBase64: string): RestoreResult {
    if (typeof dataBase64 !== 'string') {
      throw new HttpError(400, 'dataBase64 必须是字符串');
    }
    const bytes = Buffer.from(dataBase64, 'base64');
    const check = checkBackupZip(bytes);
    if (!check.ok) {
      throw new HttpError(400, `备份包无效：${check.problems.join('；')}`);
    }

    const entries = readZip(bytes);
    const sqliteEntry = entries.find((e) => e.name === 'archai.sqlite');
    if (!sqliteEntry) {
      throw new HttpError(400, '备份包缺少 archai.sqlite');
    }

    const tmp = mkdtempSync(path.join(os.tmpdir(), 'archai-restore-'));
    try {
      const tmpSqlite = path.join(tmp, 'restore.sqlite');
      writeFileSync(tmpSqlite, sqliteEntry.data);

      // 用同一套 openDatabase 校验并把老版本库迁移到当前 SCHEMA_VERSION；新版库直接拒收。
      try {
        const opened = openDatabase({ dataDir: tmp, dbFile: tmpSqlite, backup: false });
        opened.raw.pragma('wal_checkpoint(TRUNCATE)');
        opened.raw.close();
      } catch (err) {
        if (err instanceof SchemaTooNewError) {
          throw new HttpError(400, err.message);
        }
        throw new HttpError(
          400,
          `备份数据库无法打开或校验失败：${err instanceof Error ? err.message : String(err)}`,
        );
      }

      // 先在临时目录写好 uploads 与 site-assets，避免路径异常在写库后才暴露。
      const stageUploads = path.join(tmp, 'uploads');
      const stageAssets = path.join(tmp, 'site-assets');
      mkdirSync(stageUploads, { recursive: true });
      mkdirSync(stageAssets, { recursive: true });
      let uploadCount = 0;
      let assetCount = 0;
      for (const entry of entries) {
        const normalized = entry.name.replace(/\\/g, '/');
        if (normalized.startsWith('uploads/')) {
          const target = safeSubPath(stageUploads, normalized.slice('uploads/'.length));
          if (!target) continue;
          mkdirSync(path.dirname(target), { recursive: true });
          writeFileSync(target, entry.data);
          uploadCount += 1;
        } else if (normalized.startsWith('site-assets/')) {
          const target = safeSubPath(stageAssets, normalized.slice('site-assets/'.length));
          if (!target) continue;
          mkdirSync(path.dirname(target), { recursive: true });
          writeFileSync(target, entry.data);
          assetCount += 1;
        }
      }

      // 还原前强制对当前库做一次热备份，兜底可回退。
      mkdirSync(this.paths.backups, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const safetyBackup = path.join(this.paths.backups, `pre-restore-${stamp}.sqlite`);
      this.raw.exec(`VACUUM INTO '${safetyBackup.replace(/'/g, "''")}'`);

      const tables = schema.ALL_TABLES.map((t) => getTableName(t));
      this.raw.pragma('foreign_keys = OFF');
      let attached = false;
      try {
        this.raw.exec(`ATTACH DATABASE '${tmpSqlite.replace(/'/g, "''")}' AS restore_src`);
        attached = true;

        const copyTx = this.raw.transaction(() => {
          for (const table of [...tables].reverse()) {
            this.raw.exec(`DELETE FROM main."${table}"`);
          }
          for (const table of tables) {
            const cols = (
              this.raw.prepare(`PRAGMA main.table_info("${table}")`).all() as { name: string }[]
            ).map((c) => `"${c.name}"`);
            if (cols.length === 0) continue;
            const colList = cols.join(', ');
            this.raw.exec(
              `INSERT INTO main."${table}" (${colList}) SELECT ${colList} FROM restore_src."${table}"`,
            );
          }
          const hasMainSeq = Boolean(
            this.raw
              .prepare("SELECT 1 FROM main.sqlite_master WHERE type='table' AND name='sqlite_sequence'")
              .get(),
          );
          const hasSrcSeq = Boolean(
            this.raw
              .prepare(
                "SELECT 1 FROM restore_src.sqlite_master WHERE type='table' AND name='sqlite_sequence'",
              )
              .get(),
          );
          if (hasMainSeq) {
            this.raw.exec('DELETE FROM main.sqlite_sequence');
            if (hasSrcSeq) {
              this.raw.exec(
                'INSERT INTO main.sqlite_sequence (name, seq) SELECT name, seq FROM restore_src.sqlite_sequence',
              );
            }
          }
        });
        copyTx();
      } finally {
        if (attached) {
          try {
            this.raw.exec('DETACH DATABASE restore_src');
          } catch {
            /* 若已自动卸载则忽略 */
          }
        }
        this.raw.pragma('foreign_keys = ON');
      }

      try {
        this.raw.pragma('wal_checkpoint(TRUNCATE)');
      } catch {
        /* 内存库或只读状态下忽略 */
      }

      const siteAssetsDir = path.join(this.config.dataDir, 'site-assets');
      rmSync(this.paths.uploads, { recursive: true, force: true });
      mkdirSync(this.paths.uploads, { recursive: true });
      cpSync(stageUploads, this.paths.uploads, { recursive: true });

      rmSync(siteAssetsDir, { recursive: true, force: true });
      mkdirSync(siteAssetsDir, { recursive: true });
      cpSync(stageAssets, siteAssetsDir, { recursive: true });

      const projectCount = (
        this.raw.prepare('SELECT COUNT(*) AS c FROM projects').get() as { c: number }
      ).c;

      return {
        ok: true,
        safetyBackup,
        restored: {
          projects: projectCount,
          uploads: uploadCount,
          siteAssets: assetCount,
          sqliteBytes: check.sqliteBytes,
        },
      };
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  backup(): BackupResult {
    const notes: string[] = [];
    const files: ZipFile[] = [];
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'archai-backup-'));
    try {
      const snapFile = path.join(tmp, 'archai.sqlite');
      let dbBytes: Uint8Array;
      try {
        // 路径里的单引号要转义，否则会把 SQL 拼坏
        this.raw.exec(`VACUUM INTO '${snapFile.replace(/'/g, "''")}'`);
        dbBytes = readFileSync(snapFile);
        files.push({ name: 'archai.sqlite', data: dbBytes });
      } catch (err) {
        // 快照失败时不要在备份里塞一个看起来正常的残包
        throw new HttpError(
          500,
          `数据库快照失败：${(err as Error).message}。清理磁盘后重试，或手动复制数据目录 ${this.config.dataDir}`,
        );
      }

      let uploadCount = 0;
      try {
        for (const entry of readdirSync(this.paths.uploads, { withFileTypes: true })) {
          if (!entry.isFile()) continue;
          files.push({
            name: `uploads/${entry.name}`,
            data: readFileSync(path.join(this.paths.uploads, entry.name)),
          });
          uploadCount += 1;
        }
      } catch {
        // uploads 不存在不是错误：新装的应用还没传过文件
      }

      // 独立底图资产不经过 uploads；漏掉它会让恢复后的场地只剩指针，几何全丢。
      const siteAssets = collectDirectory(
        path.join(this.config.dataDir, 'site-assets'),
        'site-assets',
      );
      files.push(...siteAssets.files);

      const sha = createHash('sha256').update(Buffer.from(dbBytes)).digest('hex');
      const generatedAt = new Date().toISOString();
      files.unshift({
        name: 'README.md',
        data: [
          '# ArchAI Studio 数据备份',
          '',
          `- 生成时间：${generatedAt.slice(0, 16).replace('T', ' ')}`,
          `- 版本：${this.version}`,
          `- 数据库：archai.sqlite（${(dbBytes.length / 1024).toFixed(0)} KB）`,
          `- 数据库 SHA256：${sha}`,
          `- 附件：${uploadCount} 个`,
          `- 底图资产：${siteAssets.count} 个`,
          '',
          '## 恢复',
          '',
          '1. 退出应用。',
          '2. 把 archai.sqlite 覆盖到数据目录。',
          '3. 把 uploads/ 整个覆盖到数据目录下的 uploads/。',
          '4. 把 site-assets/ 整个覆盖到数据目录下的 site-assets/。',
          `5. 当前数据目录：${this.config.dataDir}`,
          '',
          '## 包里没有的东西',
          '',
          '- API Key 与账号令牌（secrets.json）：备份常被放到网盘或发给别人，',
          '  带出密钥比重新填一次设置麻烦得多。重装后到「设置 → AI」重新填即可。',
          '',
        ].join('\n'),
      });

      notes.push('不含 API Key 与账号令牌');
      notes.push(`含 ${uploadCount} 个附件`);
      notes.push(`含 ${siteAssets.count} 个底图资产`);

      return {
        zip: buildZip(files),
        name: `archai-backup-${generatedAt.replace(/[:.]/g, '-').slice(0, 19)}.zip`,
        notes,
        uploadCount,
        siteAssetCount: siteAssets.count,
        dbBytes: dbBytes.length,
      };
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  /** 项目成果包：图纸、模型、指标、思维链与清单。缺件在清单里点名。 */
  packageProject(projectId: number, columnGrid?: { x: number; y: number }): PackageResult {
    const project = this.db.select().from(schema.projects).where(eq(schema.projects.id, projectId)).get();
    if (!project) throw notFound('项目不存在');
    const siteRow = this.db
      .select()
      .from(schema.sites)
      .where(eq(schema.sites.project_id, projectId))
      .get();
    const attachmentRows = this.db
      .select()
      .from(schema.attachments)
      .where(eq(schema.attachments.project_id, projectId))
      .all();
    const attachmentById = new Map(attachmentRows.map((row) => [Number(row.id), row]));

    const files: ZipFile[] = [];
    const missing: string[] = [];
    const rows: string[][] = [['文件', '内容', '口径']];

    // 场地与底图是设计成果的输入证据；没有它，成果包只剩一个悬空的分区/体块。
    if (siteRow) {
      const layersRaw = JSON.parse(String(siteRow.layers ?? '[]')) as unknown;
      const layers = Array.isArray(layersRaw)
        ? layersRaw.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
        : [];
      const packagedLayers: Record<string, unknown>[] = [];
      for (const [index, layer] of layers.entries()) {
        const layerId = String(layer.id ?? `layer-${index + 1}`);
        const copy: Record<string, unknown> = { ...layer };
        const attachmentId = Number(layer.attachmentId ?? 0);
        const renderAttachmentId = Number(layer.renderAttachmentId ?? 0);
        const assetId = typeof layer.assetId === 'string' ? layer.assetId : '';
        const source = attachmentById.get(attachmentId);
        const render = attachmentById.get(renderAttachmentId);
        const sourceName = source?.file ? `site/files/${layerId}-source${fileExtension(String(source.name ?? ''))}` : '';
        const renderName = render?.file ? `site/files/${layerId}-page-${Number(layer.page ?? 1)}${fileExtension(String(render.name ?? ''))}` : '';
        if (source?.file) {
          try {
            files.push({ name: sourceName, data: readFileSync(String(source.file)) });
            copy.sourceFile = sourceName;
            rows.push([sourceName, '底图原文件', `附件 #${attachmentId}，随项目归档`]);
          } catch {
            missing.push(`底图原文件（图层 ${layerId}）`);
          }
        }
        if (render?.file && renderAttachmentId !== attachmentId) {
          try {
            files.push({ name: renderName, data: readFileSync(String(render.file)) });
            copy.renderFile = renderName;
            rows.push([renderName, 'PDF 当前页渲染图', `附件 #${renderAttachmentId}`]);
          } catch {
            missing.push(`PDF 当前页渲染图（图层 ${layerId}）`);
          }
        }
        if (assetId) {
          const assetFile = path.join(this.config.dataDir, 'site-assets', String(projectId), `${assetId}.json.gz`);
          const assetName = `site/assets/${layerId}.json.gz`;
          if (existsSync(assetFile)) {
            try {
              files.push({ name: assetName, data: readFileSync(assetFile) });
              copy.assetFile = assetName;
              rows.push([assetName, 'DXF 几何资产', `gzip JSON；assetId ${assetId}`]);
            } catch {
              missing.push(`DXF 几何资产（图层 ${layerId}）`);
            }
          } else {
            missing.push(`DXF 几何资产（图层 ${layerId}）`);
          }
        }
        packagedLayers.push(copy);
      }

      const siteJson = {
        name: siteRow.name,
        boundary: JSON.parse(String(siteRow.boundary ?? '[]')),
        holes: JSON.parse(String(siteRow.holes ?? '[]')),
        origin: JSON.parse(String(siteRow.origin ?? '{"x":0,"y":0}')),
        north_angle: siteRow.north_angle,
        crs: siteRow.crs,
        extent: siteRow.extent ? JSON.parse(String(siteRow.extent)) : null,
        layers: packagedLayers,
        terrain: siteRow.terrain ? JSON.parse(String(siteRow.terrain)) : null,
        settings: JSON.parse(String(siteRow.settings ?? '{}')),
        revision: siteRow.revision,
      };
      files.push({ name: 'site/site.json', data: JSON.stringify(siteJson, null, 2) });
      rows.push(['site/site.json', '场地与底图索引', `边界、图层、配准、地形；引用 site/files 与 site/assets`]);
      if (!layers.length) missing.push('底图（先在第 1 步导入总平面）');
    } else {
      missing.push('场地模型');
    }

    const zoning = this.zoning.list(projectId)[0];
    if (zoning) {
      files.push({ name: 'drawings/zoning.svg', data: String(zoning.svg ?? '') });
      files.push({
        name: 'drawings/zoning.json',
        data: JSON.stringify(
          {
            site: { w: zoning.site_w, d: zoning.site_d, area: zoning.site_area },
            zones: zoning.zones,
            strategy: zoning.strategy,
            revision: zoning.revision,
          },
          null,
          2,
        ),
      });
      rows.push(['drawings/zoning.svg', '功能分区图', '红线、网格、指北针、比例尺；坐标归一化 0–100']);
      rows.push(['drawings/zoning.json', '分区数据', '分区坐标、面积（m²）、层数']);
    } else {
      missing.push('功能分区（先在第 4 步生成一版）');
    }

    const massing = this.massing.list(projectId)[0];
    // 深化件只在「有体块记录且体块数 > 0」时生成；判空口径与 deepen.controller 一致。
    const deepen = massing && massing.blocks.length > 0 ? massing : null;
    if (massing) {
      const out = this.massing.exports(massing.id);
      files.push({ name: 'model/massing.obj', data: out.obj });
      files.push({ name: 'model/massing-axo.svg', data: out.axo });
      files.push({ name: 'model/rules.json', data: JSON.stringify(massing.rules, null, 2) });
      files.push({ name: 'model/blocks.json', data: JSON.stringify(massing.blocks, null, 2) });
      files.push({ name: 'model/massing-envelope.obj', data: out.objEnvelope });
      // 属性集不在 MassingExports 里：它由 core 的 buildProperties 从体块与层推导，
      // 在导出时现算，避免存两份（存两份就会有一天不一致）。
      const props = buildProperties({
        blocks: massing.blocks,
        levels: massing.levels,
        site: (massing.rules.site ?? {}) as { width?: number; depth?: number; area?: number },
        projectName: String(project.name ?? ''),
      });
      files.push({ name: 'model/properties.json', data: JSON.stringify(props, null, 2) });
      rows.push(['model/massing.obj', '体块 OBJ（逐层）', '米制，原点西南角，含 site_boundary']);
      rows.push(['model/massing-axo.svg', '体块轴测', '等距投影，单位米']);
      rows.push(['model/rules.json', '参数化规则', '体块尺寸、层数、层高、退让建议']);
      rows.push(['model/blocks.json', '体块原始数据', '未归一化，便于二次处理']);
      rows.push(['model/properties.json', '构件属性集', 'Pset_Common/Geometry/FireSafety/Material']);
      // 2D 平面 DXF 与三维 IFC4 随包一起出，方便直接带进 CAD / Rhino / BIM 深化。
      const savedSite = (massing.rules.site ?? {}) as { width?: number; depth?: number };
      const dxfSite = {
        w: Number(savedSite.width ?? 0) || 0,
        d: Number(savedSite.depth ?? 0) || 0,
      };
      const dxf = dxfSummary({ blocks: massing.blocks }, dxfSite);
      const ifc = ifcSummary({ blocks: massing.blocks });
      files.push({ name: 'model/massing.dxf', data: toDxf({ blocks: massing.blocks }, dxfSite) });
      files.push({
        name: 'model/massing.ifc',
        data: toIfc({ blocks: massing.blocks }, { name: String(project.name ?? '') }),
      });
      rows.push(['model/massing.dxf', '2D 平面 DXF（R2000）', `毫米制，${dxf.faces} 条闭合多段线，按楼层分图层`]);
      rows.push(['model/massing.ifc', '三维 IFC4 模型', `米制，${ifc.slabs} 块楼板实体，含 Pset_Archai`]);
    } else {
      missing.push('体块（先在第 5 步生成一版）');
    }

    // 深化指令是体块的派生视图，不复制几何；没有体块就不出件，由清单说缺什么。
    if (deepen) {
      const instruction = buildDeepenInstruction({
        projectId,
        blocks: deepen.blocks,
        levels: deepen.levels,
        ...(columnGrid ? { columnGrid } : {}),
      });
      const criteria = planBackcheck(instruction);
      const template = Object.fromEntries(criteria.map((c) => [c.code, c.expected]));
      files.push({ name: 'deepen.json', data: JSON.stringify(instruction, null, 2) });
      files.push({ name: 'deepen.md', data: deepenToMarkdown(instruction) });
      files.push({
        name: 'deepen-checklist.json',
        data: JSON.stringify(
          {
            version: instruction.version,
            projectId,
            columnGrid: columnGrid ?? { x: 8, y: 8 },
            criteria,
            template,
          },
          null,
          2,
        ),
      });
      rows.push(['deepen.json', '深化指令', `archai-deepen/1；项目 #${projectId} 体块与标高派生`]);
      rows.push(['deepen.md', '深化作业单', '一行 = 一个体块的一层，构件挂在该层']);
      rows.push(['deepen-checklist.json', '回校清单与实测模板', `共 ${criteria.length} 条判据，含 code 模板 JSON`]);
    }

    const style = this.style.list(projectId)[0];
    if (style) {
      files.push({ name: 'analysis/style.json', data: JSON.stringify(style, null, 2) });
      rows.push(['analysis/style.json', '风格评分', '六维 0–10，含依据片段或语义标注']);
    } else {
      missing.push('风格评估（先在第 6 步评估一次）');
    }

    const entries = this.chain.list(projectId);
    const chainMd = chainToMarkdown(
      String(project.name ?? ''),
      entries
        .filter((e) => typeof e.seq === 'number')
        .map((e) => ({
          seq: e.seq as number,
          kind: String(e.kind ?? ''),
          title: String(e.title ?? ''),
          body: String(e.body ?? ''),
          created_at: String(e.created_at ?? ''),
        })),
    );
    files.push({ name: 'analysis/chain.md', data: chainMd });
    rows.push(['analysis/chain.md', '思维链', '带时间戳的推导条目']);
    if (!entries.length) missing.push('思维链记录（导出时还没有任何记录，文件为空）');

    // 指标表：一行一个口径，方便直接贴进汇报
    const metrics: string[][] = [['指标', '数值', '口径']];
    const siteArea = Number(zoning?.site_area) || Number((project.site_data as { area?: number } | null)?.area) || 0;
    if (zoning) {
      const built = zoning.zones.filter((z) => z.kind === 'volume' || z.kind === 'support');
      const footprint = built.reduce((sum, z) => sum + (z.area ?? 0), 0);
      metrics.push(['基地面积', String(Math.round(siteArea * 10) / 10), '红线内，m²']);
      metrics.push(['建筑基底', String(Math.round(footprint * 10) / 10), '可建分区占地，m²']);
    }
    if (project.brief) metrics.push(['任务书字数', String(project.brief.length), '含全部正文，供核对']);
    if (massing) {
      const summary = (massing.rules.summary ?? {}) as {
        footprint?: number;
        gfa?: number;
        far?: number;
        maxHeight?: number;
      };
      metrics.push(['体块基底', String(summary.footprint ?? ''), '体块占地，m²']);
      metrics.push(['估算建筑面积', String(summary.gfa ?? ''), '体块基底 × 层数，m²']);
      metrics.push(['容积率', String(summary.far ?? ''), 'GFA ÷ 基地面积']);
      metrics.push(['最高点', String(summary.maxHeight ?? ''), 'm']);
    }
    if (style) {
      metrics.push(['风格倾向', style.leading.join('、') || '中性', '文本证据评分，非定论']);
    }
    if (siteRow) {
      const layerCount = (JSON.parse(String(siteRow.layers ?? '[]')) as unknown[]).length;
      metrics.push(['底图图层', String(layerCount), '场地工作台当前保存的图层数']);
      const pdfPages = (JSON.parse(String(siteRow.layers ?? '[]')) as { kind?: string; pageCount?: number }[])
        .filter((layer) => layer.kind === 'pdf')
        .reduce((sum, layer) => sum + (Number(layer.pageCount) || 0), 0);
      if (pdfPages) metrics.push(['PDF 页数', String(pdfPages), '已导入 PDF 的总页数']);
    }
    // BOM 让 Excel 直接认出 UTF-8，不然中文全变乱码
    files.push({
      name: 'indicators.csv',
      data: `\uFEFF${metrics.map((row) => row.map(csvEscape).join(',')).join('\n')}\n`,
    });

    const generatedAt = new Date().toISOString();
    const manifest = [
      `# ${project.name} · 成果包`,
      '',
      `- 生成时间：${generatedAt.slice(0, 16).replace('T', ' ')}`,
      `- 项目：${project.name}（#${project.id}）`,
      '- 生成工具：ArchAI Studio（本地，单用户）',
      '',
      '## 包含的文件',
      '',
      '| 文件 | 内容 | 口径 |',
      '|---|---|---|',
      ...rows.slice(1).map((r) => `| ${r[0]} | ${r[1]} | ${r[2]} |`),
      '',
      '## 缺失的件',
      '',
      // 缺件清单与阶段结论解耦：没有体块时 missing 必含「体块」，
      // 若把阶段结论挂在清单为空这一支，八阶段文案永远走不到。
      missing.length
        ? missing.map((item) => `- ${item}`).join('\n')
        : '无。',
      '',
      deepen
        ? '本包含九阶段产出（含深化指令与作业单）。'
        : '本包为八阶段产出，缺深化指令（项目还没有体块）。',
      '',
      '## 使用说明',
      '',
      '- OBJ 可直接导入 SketchUp / Rhino / Blender，量出来就是真实尺寸。',
      '- site/site.json 是场地与底图索引；site/files 存原始底图/PDF 页渲染图，site/assets 存 gzip DXF 几何。',
      '- 若后续改了分区或体块，重新导出即可，本包不参与版本管理。',
      '',
    ].join('\n');

    files.unshift({ name: 'README.md', data: manifest });

    return {
      zip: buildZip(files),
      name: `${safeBase(String(project.name ?? ''))}-成果包-${generatedAt.slice(0, 10)}.zip`,
      missing,
      files: files.map((f) => f.name),
    };
  }
}
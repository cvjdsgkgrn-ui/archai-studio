// 服务端 DXF 导入：附件是事实来源，解析后的几何写成独立资产，
// site.layers 只保留指针和元数据，避免把几万条折线塞进 PATCH body。
import { randomUUID } from 'node:crypto';
import {
  boundsOfPoints,
  fitLayerIntoBounds,
  parseDxf,
  parseSvg,
  SiteLayerSchema,
  type Bounds,
  type SiteLayer,
  type XY,
} from '@archai/core';
import { HttpError, badRequest, notFound } from '../../common/http-error.js';
import type { AttachmentService } from '../attachment/attachment.service.js';
import type {
  ReadSiteAsset,
  SavedSiteAsset,
  SiteAssetService,
} from './site-asset.service.js';
import type { SiteService } from './site.service.js';

function isDxf(fileName: string, mime: string): boolean {
  return fileName.toLowerCase().endsWith('.dxf') || mime === 'application/dxf';
}

/** 默认把 DXF 的源图包围盒中心对到当前场地的中心；不改变 CAD 自身单位。 */
function fitTransform(boundary: XY[], bounds: Bounds | null, unitScale: number) {
  const siteBounds = boundsOfPoints(boundary);
  if (!siteBounds) return { scale: unitScale, rotation: 0, tx: 0, ty: 0 };
  const source = bounds ?? { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  const sourceCenter = {
    x: (source.minX + source.maxX) / 2,
    y: (source.minY + source.maxY) / 2,
  };
  const siteCenter = {
    x: (siteBounds.minX + siteBounds.maxX) / 2,
    y: (siteBounds.minY + siteBounds.maxY) / 2,
  };
  return {
    scale: unitScale,
    rotation: 0,
    tx: siteCenter.x - sourceCenter.x * unitScale,
    ty: siteCenter.y - sourceCenter.y * unitScale,
  };
}

export interface ImportDxfBody {
  attachmentId?: unknown;
  kind?: unknown;
  name?: unknown;
  transform?: unknown;
  fit?: unknown;
}

export interface ImportSvgBody {
  svgText?: unknown;
  name?: unknown;
  transform?: unknown;
  fit?: unknown;
}

const MAX_SVG_BYTES = 15 * 1024 * 1024;

export interface ImportPdfBody {
  attachmentId?: unknown;
  renderAttachmentId?: unknown;
  page?: unknown;
  pageCount?: unknown;
  width?: unknown;
  height?: unknown;
  pageRotation?: unknown;
  name?: unknown;
  transform?: unknown;
  fit?: unknown;
}

export interface ImportPdfResult {
  layer: SiteLayer;
}

function isPdf(fileName: string, mime: string): boolean {
  return fileName.toLowerCase().endsWith('.pdf') || mime === 'application/pdf';
}

function isImage(fileName: string, mime: string, kind: string): boolean {
  return kind === 'image' || mime.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(fileName);
}

function integerIn(value: unknown, label: string, min: number, max: number): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw badRequest(`${label}必须是 ${min}–${max} 的整数`);
  }
  return number;
}

function allowedPageRotation(value: unknown): 0 | 90 | 180 | 270 {
  const number = Number(value ?? 0);
  if (number !== 0 && number !== 90 && number !== 180 && number !== 270) {
    throw badRequest('pageRotation 只能是 0 / 90 / 180 / 270');
  }
  return number;
}

function imageSize(value: unknown, label: string): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 2 || number > 200000) {
    throw badRequest(`${label}必须是 2–200000 的整数像素`);
  }
  return number;
}

export interface ImportDxfResult {
  layer: SiteLayer;
  report: {
    assetId: string;
    checksum: string;
    byteSize: number;
    entityCount: number;
    pointCount: number;
    units: string;
    unitScale: number;
    bounds: SavedSiteAsset['bounds'];
    vectorLayers: SavedSiteAsset['vectorLayers'];
    warnings: string[];
  };
}

export class SiteImportService {
  constructor(
    private readonly sites: SiteService,
    private readonly attachments: AttachmentService,
    private readonly assets: SiteAssetService,
  ) {}

  async importDxf(projectId: number, body: ImportDxfBody): Promise<ImportDxfResult> {
    if (body.kind !== 'dxf') throw badRequest('当前只支持 kind=dxf 的矢量底图导入');
    const attachmentId = Number(body.attachmentId);
    if (!Number.isInteger(attachmentId) || attachmentId <= 0) {
      throw badRequest('attachmentId 必须是正整数');
    }

    const { row, buffer } = await this.attachments.readBytes(projectId, attachmentId);
    const fileName = String(row.name ?? '');
    if (!isDxf(fileName, String(row.mime ?? ''))) {
      throw badRequest('只能导入 .dxf 文件');
    }

    let parsed: ReturnType<typeof parseDxf>;
    try {
      parsed = parseDxf(buffer.toString('utf8'));
    } catch (error) {
      throw new HttpError(422, `DXF 解析失败：${error instanceof Error ? error.message : String(error)}`);
    }
    if (!parsed.entities.length) {
      throw new HttpError(422, 'DXF 没有可显示的实体，检查是否为空图或只有不支持的图块');
    }

    const current = this.sites.get(projectId);
    const transform =
      body.transform !== undefined
        ? body.transform
        : body.fit === false
          ? { scale: parsed.unitScale, rotation: 0, tx: 0, ty: 0 }
          : fitTransform(current.boundary, parsed.bounds, parsed.unitScale);
    const layer = SiteLayerSchema.parse({
      id: `dxf-${randomUUID()}`,
      kind: 'dxf',
      name: String(body.name || fileName || 'DXF 底图').slice(0, 160),
      attachmentId,
      transform,
      opacity: 0.82,
      locked: true,
      zIndex: Math.min(100, current.layers.reduce((max, item) => Math.max(max, item.zIndex), 0) + 1),
      vectors: [],
      vectorLayers: parsed.layers,
      vectorSource: parsed.source,
      entityCount: parsed.entities.length,
    });

    const stored = await this.assets.save(projectId, {
      layerId: layer.id,
      units: parsed.units,
      unitScale: parsed.unitScale,
      bounds: parsed.bounds,
      vectorLayers: parsed.layers,
      vectorSource: parsed.source,
      entities: parsed.entities,
    });

    const next: SiteLayer = {
      ...layer,
      assetId: stored.assetId,
      assetRevision: 1,
      assetChecksum: stored.checksum,
      entityCount: stored.entityCount,
      // 完整几何只在资产文件里；site JSON 保留图层级元数据，方便不拉资产就能 fit。
      vectorLayers: stored.vectorLayers,
    };

    try {
      this.sites.update(projectId, { layers: [...current.layers, next] });
    } catch (error) {
      // 场地写失败时把刚落的资产删掉，避免留下没有图层引用的孤儿文件。
      await this.assets.delete(projectId, stored.assetId).catch(() => false);
      throw error;
    }

    return {
      layer: next,
      report: {
        assetId: stored.assetId,
        checksum: stored.checksum,
        byteSize: stored.byteSize,
        entityCount: stored.entityCount,
        pointCount: stored.pointCount,
        units: parsed.units,
        unitScale: parsed.unitScale,
        bounds: stored.bounds,
        vectorLayers: stored.vectorLayers,
        warnings: parsed.source.warnings,
      },
    };
  }

  /**
   * SVG 不走附件表（attachment.service 明确拒绝 .svg 以防存储型 XSS）：
   * 服务端直接把传入的 SVG 文本解析成纯数值矢量几何，落盘为 gzip JSON 资产。
   */
  async importSvg(projectId: number, body: ImportSvgBody): Promise<ImportDxfResult> {
    if (typeof body.svgText !== 'string' || !body.svgText.trim()) {
      throw badRequest('svgText 不能为空');
    }
    if (Buffer.byteLength(body.svgText, 'utf8') > MAX_SVG_BYTES) {
      throw badRequest('SVG 超过 15 MB，请简化或按图层拆分后再导入');
    }

    let parsed: ReturnType<typeof parseSvg>;
    try {
      parsed = parseSvg(body.svgText);
    } catch (error) {
      throw new HttpError(422, `SVG 解析失败：${error instanceof Error ? error.message : String(error)}`);
    }
    if (!parsed.entities.length) {
      throw new HttpError(422, 'SVG 没有可显示的矢量几何，检查是否只含文字、位图或空图层');
    }

    const current = this.sites.get(projectId);
    if (current.layers.length >= 50) throw badRequest('底图图层最多 50 个');
    const transform =
      body.transform !== undefined
        ? body.transform
        : body.fit === false
          ? { scale: parsed.unitScale, rotation: 0, tx: 0, ty: 0 }
          : fitTransform(current.boundary, parsed.bounds, parsed.unitScale);
    const layer = SiteLayerSchema.parse({
      id: `svg-${randomUUID()}`,
      kind: 'svg',
      name: String(body.name || 'SVG 底图').slice(0, 160),
      attachmentId: null,
      transform,
      opacity: 0.82,
      locked: true,
      zIndex: Math.min(100, current.layers.reduce((max, item) => Math.max(max, item.zIndex), 0) + 1),
      vectors: [],
      vectorLayers: parsed.layers,
      vectorSource: parsed.source,
      entityCount: parsed.entities.length,
    });

    const stored = await this.assets.save(projectId, {
      layerId: layer.id,
      units: parsed.units,
      unitScale: parsed.unitScale,
      bounds: parsed.bounds,
      vectorLayers: parsed.layers,
      vectorSource: parsed.source,
      entities: parsed.entities,
    });

    const next: SiteLayer = {
      ...layer,
      assetId: stored.assetId,
      assetRevision: 1,
      assetChecksum: stored.checksum,
      entityCount: stored.entityCount,
      vectorLayers: stored.vectorLayers,
    };

    try {
      this.sites.update(projectId, { layers: [...current.layers, next] });
    } catch (error) {
      await this.assets.delete(projectId, stored.assetId).catch(() => false);
      throw error;
    }

    return {
      layer: next,
      report: {
        assetId: stored.assetId,
        checksum: stored.checksum,
        byteSize: stored.byteSize,
        entityCount: stored.entityCount,
        pointCount: stored.pointCount,
        units: parsed.units,
        unitScale: parsed.unitScale,
        bounds: stored.bounds,
        vectorLayers: stored.vectorLayers,
        warnings: parsed.source.warnings,
      },
    };
  }

  /**
   * PDF 不交给服务端渲染：前端用 PDF.js 按目标页渲染成 PNG，
   * 服务端只校验两个附件（原 PDF / 当页 PNG）和页号，避免引入 canvas 原生依赖。
   */
  async importPdf(projectId: number, body: ImportPdfBody): Promise<ImportPdfResult> {
    const attachmentId = integerIn(body.attachmentId, 'attachmentId', 1, Number.MAX_SAFE_INTEGER);
    const renderAttachmentId = integerIn(
      body.renderAttachmentId,
      'renderAttachmentId',
      1,
      Number.MAX_SAFE_INTEGER,
    );
    const page = integerIn(body.page, 'page', 1, 5000);
    const pageCount = integerIn(body.pageCount, 'pageCount', 1, 5000);
    if (page > pageCount) throw badRequest('page 不能大于 pageCount');
    const width = imageSize(body.width, 'width');
    const height = imageSize(body.height, 'height');
    const pageRotation = allowedPageRotation(body.pageRotation);

    const { row: pdfRow } = await this.attachments.readBytes(projectId, attachmentId);
    if (!isPdf(String(pdfRow.name ?? ''), String(pdfRow.mime ?? ''))) {
      throw badRequest('原附件必须是 .pdf');
    }
    const { row: renderRow } = await this.attachments.readBytes(projectId, renderAttachmentId);
    if (!isImage(String(renderRow.name ?? ''), String(renderRow.mime ?? ''), String(renderRow.kind ?? ''))) {
      throw badRequest('PDF 当页渲染附件必须是图片');
    }

    const current = this.sites.get(projectId);
    if (current.layers.length >= 50) throw badRequest('底图图层最多 50 个');
    const siteBounds = boundsOfPoints(current.boundary);
    if (!siteBounds) throw badRequest('场地边界无效，无法计算底图初始位置');
    const transform =
      body.transform !== undefined
        ? body.transform
        : body.fit === false
          ? { scale: 1, rotation: 0, tx: 0, ty: 0 }
          : fitLayerIntoBounds({ width, height }, siteBounds, 0.8);
    const layer = SiteLayerSchema.parse({
      id: `pdf-${randomUUID()}`,
      kind: 'pdf',
      name: String(body.name || pdfRow.name || 'PDF 底图').slice(0, 160),
      url: String(renderRow.url ?? `/api/v1/attachments/${renderAttachmentId}/file`),
      attachmentId,
      renderAttachmentId,
      page,
      pageCount,
      pageRotation,
      width,
      height,
      transform,
      opacity: 0.72,
      locked: true,
      zIndex: Math.min(100, current.layers.reduce((max, item) => Math.max(max, item.zIndex), 0) + 1),
      calibration: null,
    });

    try {
      this.sites.update(projectId, { layers: [...current.layers, layer] });
    } catch (error) {
      // 原始 PDF 留给用户重试切页；当页渲染图没有图层引用，直接回收。
      await this.attachments.remove(renderAttachmentId).catch(() => undefined);
      throw error;
    }
    return { layer };
  }

  /** 切页：换当前页渲染图并清空配准；旧 render 在所有图层都不再引用时回收。 */
  async updatePdfPage(
    projectId: number,
    layerId: string,
    body: Pick<ImportPdfBody, 'renderAttachmentId' | 'page' | 'width' | 'height' | 'pageRotation'>,
  ): Promise<ImportPdfResult> {
    const current = this.sites.get(projectId);
    const layer = current.layers.find((item) => item.id === layerId);
    if (!layer) throw notFound('底图图层不存在');
    if (layer.kind !== 'pdf') throw badRequest('只有 PDF 底图支持切页');
    if (!layer.renderAttachmentId) throw badRequest('PDF 图层缺当前页渲染附件');

    const renderAttachmentId = integerIn(
      body.renderAttachmentId,
      'renderAttachmentId',
      1,
      Number.MAX_SAFE_INTEGER,
    );
    const page = integerIn(body.page, 'page', 1, layer.pageCount);
    const width = imageSize(body.width, 'width');
    const height = imageSize(body.height, 'height');
    const pageRotation = allowedPageRotation(body.pageRotation);
    const { row } = await this.attachments.readBytes(projectId, renderAttachmentId);
    if (!isImage(String(row.name ?? ''), String(row.mime ?? ''), String(row.kind ?? ''))) {
      throw badRequest('PDF 当页渲染附件必须是图片');
    }

    const next = SiteLayerSchema.parse({
      ...layer,
      url: String(row.url ?? `/api/v1/attachments/${renderAttachmentId}/file`),
      renderAttachmentId,
      page,
      width,
      height,
      pageRotation,
      calibration: null,
    });
    this.sites.update(projectId, {
      layers: current.layers.map((item) => (item.id === layerId ? next : item)),
    });

    const oldRenderId = layer.renderAttachmentId;
    if (oldRenderId !== renderAttachmentId) {
      const saved = this.sites.get(projectId);
      const stillUsed = saved.layers.some((item) => item.renderAttachmentId === oldRenderId);
      if (!stillUsed) await this.attachments.remove(oldRenderId).catch(() => undefined);
    }
    return { layer: next };
  }

  async readAsset(projectId: number, layerId: string): Promise<ReadSiteAsset> {
    const site = this.sites.get(projectId);
    const layer = site.layers.find((item) => item.id === layerId);
    if (!layer) throw notFound('底图图层不存在');
    if (!layer.assetId) throw notFound('该图层没有独立几何资产');
    return this.assets.read(projectId, layer.assetId);
  }
}

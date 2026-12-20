import { useEffect, useMemo, useRef, useState } from 'react';
import {
  boundsOfPoints,
  calibrateLayerByTwoPoints,
  defaultExtent,
  extractTerrainFromVectorLayer,
  fitLayerIntoBounds,
  interpolateElevation,
  isRasterLayer,
  isVectorLayer,
  dxfAciToHex,
  parseSpotLevelsCsv,
  polygonArea,
  polygonPerimeter,
  polygonSelfIntersects,
  summarizeTerrain,
  type SiteLayer,
  type Terrain,
  type XY,
} from '@archai/core';
import { Button } from '../../components/Button.js';
import { Callout } from '../../components/Callout.js';
import { Card, CardHead } from '../../components/Card.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input, Label } from '../../components/Field.js';
import { SiteCanvas } from '../../components/SiteCanvas.js';
import { renderPdfPage } from '../../lib/pdf.js';
import { projectPath } from '../../lib/router.js';
import {
  useImportSiteDxf,
  useImportSitePdf,
  useImportSiteSvg,
  useSite,
  useSiteLayerAssets,
  useUpdateSite,
  useUpdateSitePdfPage,
  useUploadAttachment,
} from '../../lib/queries.js';

function num(value: number): string {
  return String(Math.round(value * 100) / 100);
}

function format(value: number, digits = 4): string {
  return String(Math.round(value * 10 ** digits) / 10 ** digits);
}

const VECTOR_UNIT_LABEL: Record<string, string> = {
  unitless: '未声明',
  m: '米',
  mm: '毫米',
  cm: '厘米',
  dm: '分米',
  km: '千米',
  inch: '英寸',
  ft: '英尺',
  mile: '英里',
  yard: '码',
  pt: '磅',
  pc: '派卡',
  px: '像素',
};

function vectorUnitLabel(units: string): string {
  return VECTOR_UNIT_LABEL[units] ?? units;
}

function vectorLayerSummary(layer: SiteLayer): string {
  const count = layer.entityCount || layer.vectors.length;
  const unit = layer.vectorSource ? vectorUnitLabel(layer.vectorSource.units) : '未知单位';
  return `${layer.kind} · ${unit} · ${count} 实体`;
}

function pdfPageSummary(layer: SiteLayer): string {
  return `pdf · 第 ${layer.page}/${layer.pageCount} 页 · ${layer.width}×${layer.height}px · ${
    layer.calibration ? '已配准' : '未配准'
  }`;
}

function attachmentFileUrl(id: number): string {
  return `/api/v1/attachments/${id}/file`;
}

async function readAttachmentFile(id: number, name: string): Promise<File> {
  const response = await fetch(attachmentFileUrl(id));
  if (!response.ok) throw new Error(`原 PDF 读取失败（HTTP ${response.status}）`);
  const blob = await response.blob();
  return new File([blob], name, { type: 'application/pdf' });
}

/** 读取图片真实像素尺寸；上传前拿不到尺寸就没法给图层算初始比例。 */
async function readImageSize(file: File): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('图片无法解码，换一张 PNG / JPG / WebP 试试'));
      image.src = url;
    });
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('图片尺寸为 0');
    return { width: image.naturalWidth, height: image.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function newLayerId(): string {
  const suffix =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `base-${Date.now().toString(36)}-${suffix}`;
}

function layerBounds(draft: XY[]) {
  return (
    boundsOfPoints(draft) ?? {
      minX: 0,
      minY: 0,
      maxX: 80,
      maxY: 60,
      width: 80,
      height: 60,
    }
  );
}

/**
 * 场地工作台：项目级模型，无限视口只是观察方式，场地本身没有画布边界。
 * 所有持久化数值以后端为准；画布上的面积/周长只是拖点时的实时预览。
 */
export function SiteStage({ projectId }: { projectId: number }) {
  const site = useSite(projectId);
  const update = useUpdateSite(projectId);
  const upload = useUploadAttachment(projectId);
  const importDxf = useImportSiteDxf(projectId);
  const importSvg = useImportSiteSvg(projectId);
  const importPdf = useImportSitePdf(projectId);
  const updatePdfPage = useUpdateSitePdfPage(projectId);
  const [draft, setDraft] = useState<XY[]>([]);
  const [name, setName] = useState('');
  const [layers, setLayers] = useState<SiteLayer[]>([]);
  const [northAngle, setNorthAngle] = useState(0);
  const [activeLayerId, setActiveLayerId] = useState<string | null>(null);
  const [calibrationLayerId, setCalibrationLayerId] = useState<string | null>(null);
  const [calibrationPoints, setCalibrationPoints] = useState<XY[]>([]);
  const [knownDistance, setKnownDistance] = useState('');
  const [bearing, setBearing] = useState('');
  const [layerError, setLayerError] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState<string | null>(null);
  const [terrain, setTerrain] = useState<Terrain | null>(null);
  const [showTerrain, setShowTerrain] = useState(true);
  const [spotPickMode, setSpotPickMode] = useState(false);
  const [spotElevation, setSpotElevation] = useState('0');
  const [terrainNote, setTerrainNote] = useState<string | null>(null);
  const [cursor, setCursor] = useState<XY | null>(null);
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [fitRequest, setFitRequest] = useState(0);
  const [undoStack, setUndoStack] = useState<XY[][]>([]);
  const [holes, setHoles] = useState<XY[][]>(() => site.data?.holes ?? []);
  const [renamingLayer, setRenamingLayer] = useState<string | null>(null);
  const [renamingName, setRenamingName] = useState('');
  const renameCancelled = useRef(false);
  const loadedRevision = useRef<number | null>(null);
  const layerAssets = useSiteLayerAssets(projectId, layers);
  const renderLayers = useMemo(
    () =>
      layers.map((layer) => {
        const asset = layerAssets.byLayer.get(layer.id);
        if (!asset) return layer;
        return {
          ...layer,
          vectors: asset.entities,
          vectorLayers: asset.vectorLayers,
          vectorSource: asset.vectorSource,
          entityCount: asset.entities.length,
        };
      }),
    [layerAssets.byLayer, layers],
  );

  useEffect(() => {
    if (!site.data || loadedRevision.current === site.data.revision) return;
    loadedRevision.current = site.data.revision;
    setDraft(site.data.boundary);
    setName(site.data.name ?? '');
    setLayers(site.data.layers);
    setTerrain(site.data.terrain ?? null);
    setNorthAngle(site.data.north_angle);
    setActiveLayerId(null);
    setCalibrationLayerId(null);
    setCalibrationPoints([]);
    setKnownDistance('');
    setBearing('');
    setLayerError(null);
    setSpotPickMode(false);
    setTerrainNote(null);
    setDirty(false);
    setSelected(null);
    setUndoStack([]);
  }, [site.data]);

  // 服务端 holes 换了引用（首次载入 / 保存后重新拉取）才同步，避免覆盖本地正在编辑的洞。
  const savedHoles = site.data?.holes;
  useEffect(() => {
    if (!savedHoles) return;
    setHoles((current) => (current === savedHoles ? current : savedHoles));
  }, [savedHoles]);

  const beginEdit = () => {
    setUndoStack((stack) => [...stack.slice(-29), draft]);
  };

  const commit = (next: XY[]) => {
    setDraft(next);
    setDirty(true);
  };

  const changePoint = (index: number, axis: 'x' | 'y', raw: string) => {
    const value = Number(raw);
    if (!Number.isFinite(value)) return;
    commit(draft.map((point, i) => (i === index ? { ...point, [axis]: value } : point)));
  };

  const undo = () => {
    const previous = undoStack[undoStack.length - 1];
    if (!previous) return;
    setUndoStack((stack) => stack.slice(0, -1));
    setDraft(previous);
    setSelected(null);
    const savedBoundary = site.data?.boundary ?? [];
    setDirty(
      JSON.stringify(previous) !== JSON.stringify(savedBoundary) ||
        name !== (site.data?.name ?? '') ||
        JSON.stringify(layers) !== JSON.stringify(site.data?.layers ?? []) ||
        northAngle !== (site.data?.north_angle ?? 0),
    );
  };

  const removeSelected = () => {
    if (selected === null || draft.length <= 3) return;
    beginEdit();
    const next = draft.filter((_, index) => index !== selected);
    commit(next);
    setSelected(Math.min(selected, next.length - 1));
  };

  /** 在边界包围盒中心挖一个 4×4 m 的矩形洞，4 个点按多边形顺序排列。 */
  const addHole = () => {
    const bounds = layerBounds(draft);
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;
    const half = 2;
    const hole: XY[] = [
      { x: centerX - half, y: centerY - half },
      { x: centerX + half, y: centerY - half },
      { x: centerX + half, y: centerY + half },
      { x: centerX - half, y: centerY + half },
    ];
    setHoles((current) => [...current, hole]);
  };

  const clearHoles = () => {
    setHoles([]);
  };

  const selfIntersects = draft.length >= 3 && polygonSelfIntersects(draft);
  const holesDirty = JSON.stringify(holes) !== JSON.stringify(site.data?.holes ?? []);
  const canSave =
    (dirty || holesDirty) &&
    !selfIntersects &&
    draft.length >= 3 &&
    !update.isPending &&
    !upload.isPending &&
    !importDxf.isPending &&
    !importSvg.isPending &&
    !importPdf.isPending &&
    !updatePdfPage.isPending &&
    !pdfBusy;

  const undoRef = useRef(undo);
  undoRef.current = undo;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.key.toLowerCase() !== 'z') return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      event.preventDefault();
      undoRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const selectedPoint = selected !== null ? draft[selected] : null;

  const terrainStats = useMemo(() => summarizeTerrain(terrain), [terrain]);
  const cursorElevation = useMemo(
    () => (cursor ? interpolateElevation(cursor, terrain) : null),
    [cursor, terrain],
  );
  const loadedDxfLayers = useMemo(
    () => renderLayers.filter((layer) => layer.kind === 'dxf' && layer.vectors.length > 0),
    [renderLayers],
  );

  const ensureTerrain = (prev: Terrain | null): Terrain =>
    prev ?? { kind: 'contours', contours: [], spotLevels: [], quality: '' };

  const addSpotLevelAt = (point: XY) => {
    const z = Number(spotElevation);
    if (!Number.isFinite(z)) {
      setTerrainNote('先输入有效的高程数值（米）再在画布点选。');
      return;
    }
    setTerrainNote(null);
    setTerrain((prev) => {
      const base = ensureTerrain(prev);
      if (base.spotLevels.length >= 5000) return base;
      return {
        ...base,
        kind: base.contours.length ? 'contours' : 'underlay',
        spotLevels: [
          ...base.spotLevels,
          { x: Math.round(point.x * 100) / 100, y: Math.round(point.y * 100) / 100, z },
        ],
      };
    });
    setDirty(true);
  };

  const removeSpotLevel = (index: number) => {
    setTerrain((prev) => {
      if (!prev) return null;
      const nextSpots = prev.spotLevels.filter((_, i) => i !== index);
      if (!nextSpots.length && !prev.contours.length) return null;
      return { ...prev, spotLevels: nextSpots };
    });
    setDirty(true);
  };

  const importTerrainCsv = async (file: File) => {
    setTerrainNote(null);
    try {
      const text = await file.text();
      const parsed = parseSpotLevelsCsv(text);
      if (!parsed.spotLevels.length) {
        setTerrainNote(parsed.warnings.join(' ') || 'CSV 中未解析出有效高程点');
        return;
      }
      setTerrain((prev) => {
        const base = ensureTerrain(prev);
        const merged = [...base.spotLevels, ...parsed.spotLevels].slice(0, 5000);
        return {
          ...base,
          kind: base.contours.length ? 'contours' : 'underlay',
          spotLevels: merged,
        };
      });
      setDirty(true);
      const note = `已导入 ${parsed.spotLevels.length} 个高程点${parsed.skipped ? `（跳过 ${parsed.skipped} 行表头/无效行）` : ''}，请点击“保存场地”落库。`;
      setTerrainNote(parsed.warnings.length ? `${note} ${parsed.warnings.join(' ')}` : note);
    } catch (error) {
      setTerrainNote(error instanceof Error ? error.message : '高程 CSV 读取失败');
    }
  };

  const extractTerrainFromLayer = (layer: SiteLayer) => {
    setTerrainNote(null);
    const extracted = extractTerrainFromVectorLayer(layer);
    if (!extracted.contours.length && !extracted.spotLevels.length) {
      setTerrainNote(extracted.warnings.join(' ') || '未检测到非零 Z 高程');
      return;
    }
    setTerrain((prev) => {
      const base = ensureTerrain(prev);
      return {
        ...base,
        kind: 'contours',
        contours: [...base.contours, ...extracted.contours].slice(0, 5000),
        spotLevels: [...base.spotLevels, ...extracted.spotLevels].slice(0, 5000),
      };
    });
    setDirty(true);
    setTerrainNote(
      `已从 ${layer.name || 'DXF'} 提取 ${extracted.contours.length} 条等高线、${extracted.spotLevels.length} 个高程点，请点击“保存场地”落库。`,
    );
  };

  const clearTerrain = () => {
    setTerrain(null);
    setSpotPickMode(false);
    setTerrainNote('已清空当前地形要素，保存后生效。');
    setDirty(true);
  };

  const save = () => {
    update.mutate(
      {
        boundary: draft,
        holes,
        name: name.trim(),
        north_angle: northAngle,
        layers,
        terrain,
      },
      {
        onSuccess: () => {
          setDirty(false);
          setSelected(null);
          setUndoStack([]);
          setCalibrationLayerId(null);
          setCalibrationPoints([]);
        },
      },
    );
  };

  // 纯前端导出：世界坐标 Y 向上，SVG Y 向下，用 translate(0, minY+maxY) scale(1,-1) 翻转，
  // 这样 viewBox 仍保持世界坐标，形状上下不翻；文字不进 flip 组，按翻转后的 Y 单独定位。
  const exportSvg = () => {
    if (draft.length < 3) return;
    const bounds = layerBounds(draft);
    const pad = 10;
    const width = bounds.width + pad * 2;
    const height = bounds.height + pad * 2;
    const points = draft.map((point) => `${format(point.x)} ${format(point.y)}`).join(' ');
    const ringPoints = (ring: XY[]) =>
      ring.map((point) => `${format(point.x)} ${format(point.y)}`).join(' ');
    const flip = `translate(0,${format(bounds.minY + bounds.maxY)}) scale(1,-1)`;
    // 世界 Y 翻到 SVG 后的屏幕 Y（文字不进 flip 组，直接用这个值落位）。
    const screenY = (worldY: number) => bounds.minY + bounds.maxY - worldY;

    // 10 m 网格：从包围盒左下角起铺满边界范围，竖横线都套同一个 flip。
    const grid: string[] = [];
    const cols = Math.floor((bounds.maxX - bounds.minX) / 10);
    const rows = Math.floor((bounds.maxY - bounds.minY) / 10);
    for (let i = 0; i <= cols; i += 1) {
      const x = bounds.minX + i * 10;
      grid.push(
        `<line x1="${format(x)}" y1="${format(bounds.minY)}" x2="${format(x)}" y2="${format(
          bounds.maxY,
        )}" />`,
      );
    }
    for (let j = 0; j <= rows; j += 1) {
      const y = bounds.minY + j * 10;
      grid.push(
        `<line x1="${format(bounds.minX)}" y1="${format(y)}" x2="${format(
          bounds.maxX,
        )}" y2="${format(y)}" />`,
      );
    }

    // 内洞：和边界同一套 flip，细一号的描边。
    const holesSvg = holes
      .filter((ring) => ring.length >= 3)
      .map(
        (ring) =>
          `<polygon points="${ringPoints(ring)}" transform="${flip}" fill="none" stroke="#111" stroke-width="0.25" />`,
      )
      .join('');

    // 比例尺：世界坐标左下角内缩 10 m 起画 20 m，米制下 20 单位就是 20 m。
    const barX = bounds.minX + 10;
    const barY = bounds.minY + 10;
    const scaleBar =
      `<g transform="${flip}" stroke="#111" stroke-width="0.3">` +
      `<line x1="${format(barX)}" y1="${format(barY)}" x2="${format(barX + 20)}" y2="${format(
        barY,
      )}" />` +
      `<line x1="${format(barX)}" y1="${format(barY - 2)}" x2="${format(barX)}" y2="${format(
        barY + 2,
      )}" />` +
      `<line x1="${format(barX + 20)}" y1="${format(barY - 2)}" x2="${format(
        barX + 20,
      )}" y2="${format(barY + 2)}" />` +
      `</g>` +
      `<text x="${format(barX + 10)}" y="${format(
        screenY(barY) + 5,
      )}" text-anchor="middle" font-family="sans-serif" font-size="4" fill="#111">20 m</text>`;

    // 指北针：右上角内缩 12 m，箭头整组套 flip（翻转后 rotate 视觉上顺时针为正）。
    const northX = bounds.maxX - 12;
    const northY = bounds.maxY - 12;
    const northRad = (northAngle * Math.PI) / 180;
    const northLabelX = northX + 12 * Math.sin(northRad);
    const northLabelY = screenY(northY + 12 * Math.cos(northRad));
    const northArrow =
      `<g transform="${flip}"><g transform="rotate(${format(-northAngle)} ${format(
        northX,
      )} ${format(northY)})">` +
      `<line x1="${format(northX)}" y1="${format(northY - 2)}" x2="${format(
        northX,
      )}" y2="${format(northY + 6)}" stroke="#111" stroke-width="0.3" />` +
      `<polygon points="${format(northX)} ${format(northY + 9)} ${format(
        northX - 1.5,
      )} ${format(northY + 5)} ${format(northX + 1.5)} ${format(northY + 5)}" fill="#111" />` +
      `</g></g>` +
      `<text x="${format(northLabelX)}" y="${format(
        northLabelY,
      )}" text-anchor="middle" font-family="sans-serif" font-size="4" fill="#111">N</text>`;

    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${format(bounds.minX - pad)} ${format(
        bounds.minY - pad,
      )} ${format(width)} ${format(height)}">` +
      `<g transform="${flip}" stroke="#ddd" stroke-width="0.15">${grid.join('')}</g>` +
      holesSvg +
      `<polygon points="${points}" transform="${flip}" fill="none" stroke="#111" stroke-width="0.4" />` +
      scaleBar +
      northArrow +
      `</svg>`;
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `site-${projectId}.svg`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const updateLayer = (id: string, patch: Partial<SiteLayer>) => {
    setLayers((current) => current.map((layer) => (layer.id === id ? { ...layer, ...patch } : layer)));
    setDirty(true);
  };

  const startRenameLayer = (layer: SiteLayer) => {
    renameCancelled.current = false;
    setRenamingLayer(layer.id);
    setRenamingName(layer.name ?? '');
  };

  /** 提交行内改名：回车或失焦触发；Esc 走 renameCancelled 直接退出，不落库。 */
  const commitRenameLayer = (layer: SiteLayer) => {
    if (renameCancelled.current) {
      renameCancelled.current = false;
      setRenamingLayer(null);
      return;
    }
    const nextName = renamingName.trim();
    setRenamingLayer(null);
    if (!nextName || nextName === (layer.name ?? '')) return;
    updateLayer(layer.id, { name: nextName });
  };

  const toggleVectorLayer = (layer: SiteLayer, name: string, visible: boolean) => {
    updateLayer(layer.id, {
      vectorLayers: layer.vectorLayers.map((item) =>
        item.name === name ? { ...item, visible } : item,
      ),
    });
  };

  const setVectorScale = (layer: SiteLayer, raw: string) => {
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) return;
    updateLayer(layer.id, {
      transform: { ...layer.transform, scale: value },
      vectorSource: layer.vectorSource ? { ...layer.vectorSource, unitScale: value } : null,
    });
  };

  const importLayer = async (file: File) => {
    setLayerError(null);
    try {
      if (/\.pdf$/i.test(file.name)) {
        if (file.size > 30 * 1024 * 1024) throw new Error('PDF 超过 30 MB，请拆分后再导入');
        setPdfBusy('正在渲染 PDF 第 1 页…');
        const pdfAttachment = await upload.mutateAsync(file);
        const rendered = await renderPdfPage(file, 1);
        const renderAttachment = await upload.mutateAsync(
          new File([rendered.blob], `${file.name.replace(/\.pdf$/i, '')}-p${rendered.page}.png`, {
            type: 'image/png',
          }),
        );
        const imported = await importPdf.mutateAsync({
          attachmentId: pdfAttachment.id,
          renderAttachmentId: renderAttachment.id,
          page: rendered.page,
          pageCount: rendered.pageCount,
          width: rendered.width,
          height: rendered.height,
          pageRotation: rendered.pageRotation,
          name: file.name.slice(0, 160),
          fit: true,
        });
        setLayers((current) => [...current, imported.layer]);
        setActiveLayerId(imported.layer.id);
        setDirty(false);
        setFitRequest((value) => value + 1);
        return;
      }

      const isSvg = /\.svg$/i.test(file.name) || file.type === 'image/svg+xml';
      if (isSvg) {
        if (file.size > 15 * 1024 * 1024) throw new Error('SVG 超过 15 MB，请简化或按图层拆分后再导入');
        // SVG 不进附件表（避免存储型 XSS），直接发文本给服务端提取纯数值几何资产。
        const svgText = await file.text();
        const imported = await importSvg.mutateAsync({
          svgText,
          name: file.name.slice(0, 160),
          fit: true,
        });
        setLayers((current) => [...current, imported.layer]);
        setActiveLayerId(imported.layer.id);
        setDirty(false);
        setFitRequest((value) => value + 1);
        if (imported.report.warnings.length) {
          setLayerError(imported.report.warnings.join(' '));
        }
        return;
      }

      const isDxf = /\.dxf$/i.test(file.name);
      if (isDxf) {
        if (file.size > 30 * 1024 * 1024) throw new Error('DXF 超过 30 MB，请按图层拆分后再导入');
        // 解析在服务端做：前端只上传附件和拿返回的图层元数据，不再把大几何
        // 塞进 React state 后再随 PATCH 回传。
        const attachment = await upload.mutateAsync(file);
        const imported = await importDxf.mutateAsync({
          attachmentId: attachment.id,
          name: file.name.slice(0, 160),
          fit: true,
        });
        setLayers((current) => [...current, imported.layer]);
        setActiveLayerId(imported.layer.id);
        setDirty(false);
        setFitRequest((value) => value + 1);
        if (imported.report.warnings.length) {
          setLayerError(imported.report.warnings.join(' '));
        }
        return;
      }

      if (file.size > 30 * 1024 * 1024) throw new Error('图片超过 30 MB，请压缩或换一张');
      const size = await readImageSize(file);
      if (size.width > 200000 || size.height > 200000) throw new Error('图片像素尺寸过大');
      const attachment = await upload.mutateAsync(file);
      const bounds = layerBounds(draft);
      const transform = fitLayerIntoBounds(size, bounds, 0.8);
      const layer: SiteLayer = {
        id: newLayerId(),
        kind: 'raster',
        name: file.name.slice(0, 160),
        url: attachment.url || `/api/v1/attachments/${attachment.id}/file`,
        attachmentId: attachment.id,
        width: size.width,
        height: size.height,
        transform,
        opacity: 0.6,
        visible: true,
        locked: true,
        zIndex: Math.min(100, layers.reduce((max, item) => Math.max(max, item.zIndex), 0) + 1),
        license: '',
        calibration: null,
        assetId: null,
        assetRevision: null,
        assetChecksum: null,
        entityCount: 0,
        page: 1,
        pageCount: 1,
        pageRotation: 0,
        renderAttachmentId: null,
        vectors: [],
        vectorLayers: [],
        vectorSource: null,
      };
      setLayers((current) => [...current, layer]);
      setActiveLayerId(layer.id);
      setDirty(true);
    } catch (error) {
      setLayerError(error instanceof Error ? error.message : '底图导入失败');
    } finally {
      setPdfBusy(null);
    }
  };

  /** PDF 切页：重新拉原文件、渲染目标页、上传新 PNG，再由服务端替换并清配准。 */
  const changePdfPage = async (layer: SiteLayer, targetPage: number) => {
    if (pdfBusy) return;
    if (!layer.attachmentId) {
      setLayerError('PDF 图层缺原文件，无法切页');
      return;
    }
    const page = Math.min(Math.max(1, Math.trunc(targetPage)), layer.pageCount);
    if (page === layer.page && layer.renderAttachmentId) {
      // 同页也允许重渲染：文件可能被替换，或第一次渲染边缘被裁掉。
    }
    setLayerError(null);
    setPdfBusy(`正在渲染第 ${page} 页…`);
    try {
      const original = await readAttachmentFile(layer.attachmentId, layer.name || 'drawing.pdf');
      const rendered = await renderPdfPage(original, page);
      const renderAttachment = await upload.mutateAsync(
        new File([rendered.blob], `${(layer.name || 'drawing').replace(/\.pdf$/i, '')}-p${rendered.page}.png`, {
          type: 'image/png',
        }),
      );
      const updated = await updatePdfPage.mutateAsync({
        layerId: layer.id,
        renderAttachmentId: renderAttachment.id,
        page: rendered.page,
        width: rendered.width,
        height: rendered.height,
        pageRotation: rendered.pageRotation,
      });
      setLayers((current) =>
        current.map((item) => (item.id === layer.id ? updated.layer : item)),
      );
      setActiveLayerId(layer.id);
      setDirty(false);
      setFitRequest((value) => value + 1);
      if (page !== layer.page) {
        setLayerError(`已切到第 ${page} 页，旧页配准已清空；需要重新两点配准。`);
      }
    } catch (error) {
      setLayerError(error instanceof Error ? error.message : 'PDF 切页失败');
    } finally {
      setPdfBusy(null);
    }
  };

  const removeLayer = (id: string) => {
    setLayers((current) => current.filter((layer) => layer.id !== id));
    if (activeLayerId === id) setActiveLayerId(null);
    if (calibrationLayerId === id) {
      setCalibrationLayerId(null);
      setCalibrationPoints([]);
    }
    setDirty(true);
  };

  const startCalibration = (layer: SiteLayer) => {
    if (!isRasterLayer(layer)) {
      setLayerError('当前只有栅格 / PDF 底图支持两点配准');
      return;
    }
    if (layer.locked) {
      setLayerError('先解锁图层，再改配准；锁定是为了防止误拖底图');
      return;
    }
    setActiveLayerId(layer.id);
    setCalibrationLayerId(layer.id);
    setCalibrationPoints(layer.calibration?.points.map((point) => ({ ...point })) ?? []);
    setKnownDistance(layer.calibration ? String(layer.calibration.distance) : '');
    setBearing(
      layer.calibration && layer.calibration.bearing !== null
        ? String(layer.calibration.bearing)
        : '',
    );
    setLayerError(null);
  };

  const cancelCalibration = () => {
    setCalibrationLayerId(null);
    setCalibrationPoints([]);
    setLayerError(null);
  };

  const applyCalibration = () => {
    const layer = layers.find((candidate) => candidate.id === calibrationLayerId);
    if (!layer) return;
    if (calibrationPoints.length !== 2) {
      setLayerError('先在底图上点两个已知点');
      return;
    }
    const distance = Number(knownDistance);
    if (!Number.isFinite(distance) || distance <= 0) {
      setLayerError('已知距离必须大于 0');
      return;
    }
    const bearingValue = bearing.trim() === '' ? null : Number(bearing);
    if (bearingValue !== null && !Number.isFinite(bearingValue)) {
      setLayerError('方位角不是有效数字');
      return;
    }
    const result = calibrateLayerByTwoPoints(layer, {
      points: [calibrationPoints[0]!, calibrationPoints[1]!],
      distance,
      bearing: bearingValue,
    });
    if (!result) {
      setLayerError('两个点重合或数值退化，无法配准');
      return;
    }
    setLayers((current) =>
      current.map((candidate) =>
        candidate.id === layer.id
          ? {
              ...candidate,
              transform: result.transform,
              calibration: result.calibration,
            }
          : candidate,
      ),
    );
    setDirty(true);
    setCalibrationLayerId(null);
    setCalibrationPoints([]);
    setLayerError(null);
  };


  if (site.error) return <ErrorNote error={site.error} />;
  if (site.isLoading || !site.data)
    return <div className="text-[12px] text-muted">读取场地模型…</div>;

  // 显式图框优先；没保存过就按当前边界实时外扩，拖动时虚线跟着走。
  const extent = site.data.extent ?? defaultExtent(draft);
  const extentArea = polygonArea(extent);

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_268px]">
      <div className="min-w-0">
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <Button size="sm" onClick={() => setFitRequest((value) => value + 1)}>
            适配视图
          </Button>
          <Button size="sm" onClick={undo} disabled={!undoStack.length}>
            撤销
          </Button>
          <Button
            size="sm"
            onClick={removeSelected}
            disabled={selected === null || draft.length <= 3}
          >
            删除顶点
          </Button>
          <Button size="sm" onClick={addHole}>
            加内洞
          </Button>
          <Button size="sm" variant="ghost" onClick={clearHoles}>
            清洞
          </Button>
          <Button size="sm" onClick={exportSvg}>
            导出 SVG
          </Button>
          <span className="ml-1 text-[11px] text-muted">
            拖空白平移 · 滚轮缩放 · 拖点改边界 · 双击边线插点 · Delete 删点 · ⌘/Ctrl+Z 撤销
          </span>          <span className="flex-1" />
          {dirty || holesDirty ? (
            <span className="text-[11px] font-medium text-warning">未保存</span>
          ) : (
            <a href={projectPath(projectId, 'brief')} className="text-xs text-ink hover:text-accent-strong">
              下一步：任务书 →
            </a>
          )}
          <Button size="sm" variant="primary" onClick={save} disabled={!canSave}>
            {update.isPending ? '保存中…' : '保存场地'}
          </Button>
        </div>

        {selfIntersects ? (
          <div className="mb-2">
            <Callout tone="error" title="边界自交">
              当前多边形有交叉边，后端会拒绝保存。拖开交叉的顶点，或撤销后重画。
            </Callout>
          </div>
        ) : null}
        {update.error ? (
          <div className="mb-2">
            <ErrorNote error={update.error} />
          </div>
        ) : null}

        <div className="overflow-hidden rounded-[13px] border border-line bg-surface shadow-card">
          <div className="h-[62vh] min-h-[380px]">
            <SiteCanvas
              boundary={draft}
              holes={holes}
              extent={site.data.extent}
              layers={renderLayers}
              terrain={terrain}
              showTerrain={showTerrain}
              spotPickMode={spotPickMode}
              activeLayerId={activeLayerId}
              calibration={
                calibrationLayerId
                  ? { layerId: calibrationLayerId, points: calibrationPoints }
                  : null
              }
              northAngle={northAngle}
              fitRequest={fitRequest}
              selectedIndex={selected}
              readOnly={update.isPending}
              onSelect={setSelected}
              onBeforeEdit={beginEdit}
              onChange={commit}
              onCursor={setCursor}
              onAddSpotLevel={addSpotLevelAt}
              onCalibrationPoint={(point) =>
                setCalibrationPoints((current) =>
                  current.length >= 2 ? [point] : [...current, point],
                )
              }
            />
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] leading-relaxed text-faint">
          <span>
            画布上的面积/周长是拖点时的实时预览，落库口径以后端为准。场地没有固定画布尺寸；虚线只是当前出图范围，可随边界自动外扩。
          </span>
          {cursor ? (
            <span className="num shrink-0 text-muted">
              X {num(cursor.x)} m · Y {num(cursor.y)} m
              {cursorElevation !== null ? ` · Z ≈ ${num(cursorElevation)} m` : ''}
            </span>
          ) : null}
        </div>
      </div>

      <div className="grid content-start gap-3">
        <Card>
          <CardHead title="场地属性" note={`修订 ${site.data.revision}`} />
          <div className="grid gap-3">
            <div>
              <Label htmlFor="site-name">名称</Label>
              <Input
                id="site-name"
                value={name}
                placeholder="例如：南侧临街不规则地块"
                disabled={update.isPending}
                onChange={(event) => {
                  setName(event.target.value);
                  setDirty(true);
                }}
              />
            </div>
            <div>
              <Label htmlFor="site-north" hint="0° 北向上，顺时针为正">
                北向角（°）
              </Label>
              <Input
                id="site-north"
                type="number"
                aria-label="北向角（度）"
                min="0"
                max="360"
                step="1"
                value={northAngle}
                disabled={update.isPending}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (!Number.isFinite(value)) return;
                  setNorthAngle(((value % 360) + 360) % 360);
                  setDirty(true);
                }}
              />
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11.5px]">
              <dt className="text-muted">顶点</dt>
              <dd className="num text-right font-medium">{draft.length}</dd>
              <dt className="text-muted">面积（预览）</dt>
              <dd className="num text-right font-medium">{num(polygonArea(draft))} ㎡</dd>
              <dt className="text-muted">周长（预览）</dt>
              <dd className="num text-right font-medium">{num(polygonPerimeter(draft))} m</dd>
              <dt className="text-muted">内洞</dt>
              <dd className="num text-right font-medium">{holes.length}</dd>
              {holes.length > 0 ? (
                <div className="col-span-2 mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[10.5px] text-muted">
                  {holes.map((ring, i) => {
                    const xs = ring.map((p) => p.x);
                    const ys = ring.map((p) => p.y);
                    const w = Math.max(...xs) - Math.min(...xs);
                    const h = Math.max(...ys) - Math.min(...ys);
                    return (
                      <span key={i} className="num">
                        洞{i + 1} · {ring.length} 点 · {num(w)}×{num(h)} m
                      </span>
                    );
                  })}
                </div>
              ) : null}
              <dt className="text-muted">底图图层</dt>
              <dd className="num text-right font-medium">
                {layers.filter((layer) => layer.visible).length}
              </dd>
              <dt className="text-muted">地形要素</dt>
              <dd className="num text-right font-medium">
                {terrain ? terrain.spotLevels.length + terrain.contours.length : 0}
              </dd>
              <dt className="text-muted">出图范围</dt>
              <dd className="num text-right font-medium">
                {site.data.extent ? `${num(extentArea)} ㎡` : `自动 ${num(extentArea)} ㎡`}
              </dd>
            </dl>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                className="h-7"
                disabled={update.isPending}
                onClick={() => update.mutate({ extent: draft })}
              >
                以当前边界为图框
              </Button>
              {site.data.extent ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7"
                  disabled={update.isPending}
                  onClick={() => update.mutate({ extent: null })}
                >
                  恢复自动外扩
                </Button>
              ) : null}
            </div>
            <details className="mt-2 rounded-[9px] border border-line bg-surface-2 px-2.5 py-2">
              <summary className="cursor-pointer select-none text-[11.5px] font-medium text-muted">
                顶点坐标（{draft.length}）
              </summary>
              <ol className="mt-1.5 grid gap-y-0.5 pl-4 text-[11px] text-muted">
                {draft.map((point, index) => {
                  const next = draft[(index + 1) % draft.length]!;
                  const edge = Math.hypot(next.x - point.x, next.y - point.y);
                  return (
                    <li key={index} className="num list-decimal">
                      P{index + 1} ({num(point.x)}, {num(point.y)}) · 边长 {num(edge)} m
                    </li>
                  );
                })}
              </ol>
            </details>
          </div>
        </Card>

        <Card>
          <CardHead title="底图与配准" note={`${layers.length} 图层`} />
          <div className="grid gap-2">
            <label
              className={`flex cursor-pointer items-center justify-center rounded-[9px] border border-dashed border-line-strong bg-surface-2 px-2.5 py-2 text-[11.5px] font-medium text-muted transition-colors hover:bg-surface ${
                upload.isPending ||
                importDxf.isPending ||
                importSvg.isPending ||
                importPdf.isPending ||
                updatePdfPage.isPending ||
                pdfBusy ||
                update.isPending
                  ? 'pointer-events-none opacity-55'
                  : ''
              }`}
            >
              {pdfBusy
                ? pdfBusy
                : importDxf.isPending
                  ? '解析 DXF…'
                  : importSvg.isPending
                    ? '解析 SVG…'
                    : importPdf.isPending
                      ? '登记 PDF…'
                      : upload.isPending
                        ? '上传中…'
                        : '导入底图 PNG / JPG / WebP / DXF / SVG / PDF'}
              <input
                type="file"
                aria-label="导入底图文件"
                accept="image/png,image/jpeg,image/webp,.dxf,application/dxf,application/octet-stream,.svg,image/svg+xml,.pdf,application/pdf"
                className="sr-only"
                disabled={
                  upload.isPending ||
                  importDxf.isPending ||
                  importSvg.isPending ||
                  importPdf.isPending ||
                  updatePdfPage.isPending ||
                  Boolean(pdfBusy) ||
                  update.isPending
                }
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void importLayer(file);
                }}
              />
            </label>
            <p className="text-[10.5px] leading-relaxed text-faint">
              PNG/JPG/WebP 可两点配准；PDF 会按目标页在本地渲染成图片，切页后旧配准清空；DXF/SVG
              按矢量图层提取路径与几何，不展开 INSERT 图块，也不把乱线自动当成墙或等高线。
            </p>

            {layers.length === 0 ? (
              <p className="rounded-[8px] bg-surface-2 px-2 py-3 text-[11px] leading-relaxed text-muted">
                还没有底图。先导入一张总平面或地形图；栅格图解锁后做两点配准，DXF / SVG 直接按矢量图层显示。
              </p>
            ) : (
              layers
                .slice()
                .sort((a, b) => a.zIndex - b.zIndex)
                .map((layer) => {
                  const active = layer.id === activeLayerId;
                  const calibrating = layer.id === calibrationLayerId;
                  return (
                    <div
                      key={layer.id}
                      className={`rounded-[9px] border p-2 ${
                        active ? 'border-accent bg-accent-soft/30' : 'border-line bg-surface-2/60'
                      }`}
                    >
                      <div className="flex w-full items-start justify-between gap-2">
                        {renamingLayer === layer.id ? (
                          <input
                            autoFocus
                            className="min-w-0 flex-1 rounded-[6px] border border-line bg-surface px-1.5 py-1 text-[11.5px] font-semibold text-ink outline-none focus:border-accent"
                            value={renamingName}
                            onChange={(event) => setRenamingName(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                commitRenameLayer(layer);
                              } else if (event.key === 'Escape') {
                                event.preventDefault();
                                renameCancelled.current = true;
                                setRenamingLayer(null);
                              }
                            }}
                            onBlur={() => commitRenameLayer(layer)}
                          />
                        ) : (
                          <button
                            type="button"
                            className="flex min-w-0 flex-1 items-start justify-between gap-2 text-left"
                            onClick={() => {
                              if (calibrationLayerId && calibrationLayerId !== layer.id) {
                                cancelCalibration();
                              }
                              setActiveLayerId(layer.id);
                              setLayerError(null);
                            }}
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-[11.5px] font-semibold text-ink">
                                {layer.name || '未命名底图'}
                              </span>
                              <span className="mt-0.5 block text-[10px] text-faint">
                                {isVectorLayer(layer)
                                  ? vectorLayerSummary(layer)
                                  : layer.kind === 'pdf'
                                    ? pdfPageSummary(layer)
                                    : `${layer.kind} · ${layer.width}×${layer.height}px · ${
                                        layer.calibration ? '已配准' : '未配准'
                                      }`}
                              </span>
                              {isVectorLayer(layer) && layer.assetId ? (
                                <span className="mt-0.5 block text-[10px] text-faint">
                                  {!layer.visible
                                    ? '隐藏时不加载几何'
                                    : layerAssets.errors.get(layer.id)
                                      ? `资产读取失败：${layerAssets.errors.get(layer.id)!.message}`
                                      : layerAssets.loading.has(layer.id)
                                        ? '加载几何…'
                                        : '几何已加载'}
                                </span>
                              ) : null}
                            </span>
                          </button>
                        )}
                        <span className="flex shrink-0 flex-col items-end gap-1">
                          <span className="text-[10px] text-muted">
                            {layer.visible ? '显示' : '隐藏'}
                          </span>
                          {renamingLayer === layer.id ? null : (
                            <button
                              type="button"
                              className="rounded-[5px] border border-line px-1.5 py-0.5 text-[10px] text-muted hover:border-accent hover:text-ink"
                              onClick={() => startRenameLayer(layer)}
                            >
                              改名
                            </button>
                          )}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[10.5px] text-muted">
                        <label className="flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={layer.visible}
                            onChange={(event) =>
                              updateLayer(layer.id, { visible: event.target.checked })
                            }
                          />
                          显示
                        </label>
                        {layer.kind === 'raster' || layer.kind === 'pdf' ? (
                          <label className="flex items-center gap-1">
                            <input
                              type="checkbox"
                              checked={!layer.locked}
                              onChange={(event) =>
                                updateLayer(layer.id, { locked: !event.target.checked })
                              }
                            />
                            解锁
                          </label>
                        ) : null}
                        <span className="flex-1" />
                        <Button
                          size="sm"
                          variant="danger"
                          className="h-7"
                          onClick={() => removeLayer(layer.id)}
                        >
                          删除
                        </Button>
                      </div>

                      {active ? (
                        <div className="mt-2 grid gap-2 border-t border-line pt-2">
                          <label className="grid grid-cols-[48px_1fr_32px] items-center gap-1 text-[10.5px] text-muted">
                            <span>不透明度</span>
                            <input
                              type="range"
                              min="0.1"
                              max="1"
                              step="0.05"
                              value={layer.opacity}
                              className="accent-accent"
                              onChange={(event) =>
                                updateLayer(layer.id, { opacity: Number(event.target.value) })
                              }
                            />
                            <span className="num text-right">
                              {Math.round(layer.opacity * 100)}%
                            </span>
                          </label>

                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <Label htmlFor={`tx-${layer.id}`}>原点 X（m）</Label>
                              <Input
                                id={`tx-${layer.id}`}
                                type="number"
                                step="0.1"
                                value={format(layer.transform.tx)}
                                onChange={(event) => {
                                  const value = Number(event.target.value);
                                  if (!Number.isFinite(value)) return;
                                  updateLayer(layer.id, {
                                    transform: { ...layer.transform, tx: value },
                                  });
                                }}
                              />
                            </div>
                            <div>
                              <Label htmlFor={`ty-${layer.id}`}>原点 Y（m）</Label>
                              <Input
                                id={`ty-${layer.id}`}
                                type="number"
                                step="0.1"
                                value={format(layer.transform.ty)}
                                onChange={(event) => {
                                  const value = Number(event.target.value);
                                  if (!Number.isFinite(value)) return;
                                  updateLayer(layer.id, {
                                    transform: { ...layer.transform, ty: value },
                                  });
                                }}
                              />
                            </div>
                          </div>
                          {layer.kind === 'pdf' ? (
                            <div className="grid gap-1.5 rounded-[8px] border border-line bg-surface p-2">
                              <div className="flex items-center gap-1.5 text-[10.5px] text-muted">
                                <span className="shrink-0">页</span>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-6 px-1.5"
                                  disabled={layer.page <= 1 || Boolean(pdfBusy)}
                                  onClick={() => void changePdfPage(layer, layer.page - 1)}
                                >
                                  上一页
                                </Button>
                                <Input
                                  key={`${layer.id}-${layer.page}`}
                                  type="number"
                                  min="1"
                                  max={layer.pageCount}
                                  defaultValue={layer.page}
                                  disabled={Boolean(pdfBusy)}
                                  onKeyDown={(event) => {
                                    if (event.key === 'Enter') event.currentTarget.blur();
                                  }}
                                  onBlur={(event) => {
                                    const next = Number(event.target.value);
                                    if (Number.isInteger(next) && next !== layer.page) {
                                      void changePdfPage(layer, next);
                                    }
                                  }}
                                />
                                <span className="num shrink-0">/ {layer.pageCount}</span>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-6 px-1.5"
                                  disabled={layer.page >= layer.pageCount || Boolean(pdfBusy)}
                                  onClick={() => void changePdfPage(layer, layer.page + 1)}
                                >
                                  下一页
                                </Button>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <Button
                                  size="sm"
                                  className="h-7"
                                  disabled={Boolean(pdfBusy)}
                                  onClick={() => void changePdfPage(layer, layer.page)}
                                >
                                  重渲染当前页
                                </Button>
                                <span className="text-[10px] leading-relaxed text-faint">
                                  {pdfBusy
                                    ? pdfBusy
                                    : `页面旋转 ${layer.pageRotation}° · 切页会清空配准`}
                                </span>
                              </div>
                            </div>
                          ) : null}

                          {isVectorLayer(layer) ? (
                            <div className="grid gap-1.5">
                              <div>
                                <Label htmlFor={`scale-${layer.id}`}>1 图形单位 = 多少米</Label>
                                <Input
                                  id={`scale-${layer.id}`}
                                  type="number"
                                  min="0.000001"
                                  step="0.001"
                                  value={format(layer.transform.scale, 8)}
                                  onChange={(event) => setVectorScale(layer, event.target.value)}
                                />
                              </div>
                              <p className="text-[10px] leading-relaxed text-faint">
                                源单位 {vectorUnitLabel(layer.vectorSource?.units ?? 'unitless')} ·
                                旋转 {format(layer.transform.rotation)}°
                              </p>
                            </div>
                          ) : (
                            <dl className="grid grid-cols-2 gap-x-2 gap-y-1 text-[10.5px]">
                              <dt className="text-muted">比例</dt>
                              <dd className="num text-right">
                                {format(layer.transform.scale)} m/px
                              </dd>
                              <dt className="text-muted">旋转</dt>
                              <dd className="num text-right">
                                {format(layer.transform.rotation)}°
                              </dd>
                            </dl>
                          )}

                          {isVectorLayer(layer) ? (
                            <div className="grid gap-1.5 rounded-[8px] border border-line bg-surface p-2">
                              <div className="flex items-center justify-between text-[10.5px] text-muted">
                                <span>{layer.kind === 'svg' ? 'SVG 图层' : 'CAD 图层'}</span>
                                <span className="num">
                                  {layer.vectorLayers.filter((item) => item.visible).length}/
                                  {layer.vectorLayers.length}
                                </span>
                              </div>
                              <div className="grid max-h-28 gap-1 overflow-auto pr-1">
                                {layer.vectorLayers.length ? (
                                  layer.vectorLayers.map((item) => (
                                    <label
                                      key={item.name}
                                      className="flex items-center gap-1.5 text-[10.5px] text-muted"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={item.visible}
                                        onChange={(event) =>
                                          toggleVectorLayer(
                                            layer,
                                            item.name,
                                            event.target.checked,
                                          )
                                        }
                                      />
                                      <span
                                        className="inline-block size-2 shrink-0 rounded-full"
                                        style={{ backgroundColor: dxfAciToHex(item.color) }}
                                      />
                                      <span className="min-w-0 flex-1 truncate">{item.name}</span>
                                      <span className="num shrink-0 text-faint">
                                        {item.entityCount}
                                      </span>
                                    </label>
                                  ))
                                ) : (
                                  <p className="text-[10px] text-faint">
                                    没有 LAYER 表，实体都在 0 层。
                                  </p>
                                )}
                              </div>
                              {layer.vectorSource ? (
                                <>
                                  <p className="text-[10px] leading-relaxed text-faint">
                                    {layer.vectorSource.counts
                                      .slice(0, 5)
                                      .map((item) => `${item.type} ${item.count}`)
                                      .join(' · ')}
                                  </p>
                                  {layer.vectorSource.warnings.slice(0, 3).map((warning) => (
                                    <p
                                      key={warning}
                                      className="text-[10px] leading-relaxed text-warning"
                                    >
                                      {warning}
                                    </p>
                                  ))}
                                </>
                              ) : null}
                            </div>
                          ) : null}

                          {layer.kind === 'raster' || layer.kind === 'pdf' ? (
                            calibrating ? (
                            <div className="grid gap-2 rounded-[8px] border border-warning/30 bg-warning-soft/40 p-2">
                              <p className="text-[10.5px] leading-relaxed text-muted">
                                在底图上点两个已知点。第一点作为锚点不动；方位角留空只改比例，填了则同时旋转。
                              </p>
                              <div className="flex items-center justify-between text-[10.5px]">
                                <span>已选 {calibrationPoints.length} / 2</span>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-6 px-1.5"
                                  onClick={() => setCalibrationPoints([])}
                                >
                                  重新选点
                                </Button>
                              </div>
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <Label htmlFor={`distance-${layer.id}`}>已知距离（m）</Label>
                                  <Input
                                    id={`distance-${layer.id}`}
                                    type="number"
                                    min="0.01"
                                    step="0.01"
                                    value={knownDistance}
                                    onChange={(event) => setKnownDistance(event.target.value)}
                                  />
                                </div>
                                <div>
                                  <Label htmlFor={`bearing-${layer.id}`}>方位角（°）</Label>
                                  <Input
                                    id={`bearing-${layer.id}`}
                                    type="number"
                                    step="1"
                                    placeholder="留空只改比例"
                                    value={bearing}
                                    onChange={(event) => setBearing(event.target.value)}
                                  />
                                </div>
                              </div>
                              <div className="flex gap-1.5">
                                <Button
                                  size="sm"
                                  onClick={applyCalibration}
                                  disabled={calibrationPoints.length !== 2}
                                >
                                  应用配准
                                </Button>
                                <Button size="sm" variant="ghost" onClick={cancelCalibration}>
                                  取消
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Button
                                size="sm"
                                onClick={() => startCalibration(layer)}
                                disabled={layer.locked || !isRasterLayer(layer)}
                              >
                                两点配准
                              </Button>
                              {layer.locked ? (
                                <span className="text-[10px] text-faint">先勾选“解锁”</span>
                              ) : null}
                              {layer.calibration ? (
                                <span className="text-[10px] text-faint">
                                  基线 {format(layer.calibration.distance)} m
                                </span>
                              ) : null}
                            </div>
                          )
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })
            )}
            {layerError ? (
              <p className="rounded-[8px] bg-danger-soft px-2 py-1.5 text-[10.5px] leading-relaxed text-danger">
                {layerError}
              </p>
            ) : null}
          </div>
        </Card>

        <Card>
          <CardHead
            title="地形与高程"
            note={`${terrainStats.spotCount} 点 · ${terrainStats.contourCount} 线`}
          />
          <div className="grid gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-muted">
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={showTerrain}
                  onChange={(event) => setShowTerrain(event.target.checked)}
                />
                画布显示等高线与高程点
              </label>
              {terrain && (terrain.spotLevels.length > 0 || terrain.contours.length > 0) ? (
                <button
                  type="button"
                  className="text-[10.5px] text-danger hover:underline"
                  onClick={clearTerrain}
                >
                  清空
                </button>
              ) : null}
            </div>

            {terrainStats.minElevation !== null && terrainStats.maxElevation !== null ? (
              <dl className="grid grid-cols-2 gap-x-2 gap-y-1 rounded-[8px] bg-surface-2 px-2.5 py-2 text-[11px]">
                <dt className="text-muted">标高范围</dt>
                <dd className="num text-right font-medium">
                  {num(terrainStats.minElevation)} ~ {num(terrainStats.maxElevation)} m
                </dd>
                <dt className="text-muted">最大高差 ΔZ</dt>
                <dd className="num text-right font-medium">{num(terrainStats.relief)} m</dd>
                <dt className="text-muted">估算平均坡度</dt>
                <dd className="num text-right font-medium">
                  {terrainStats.avgSlopePercent !== null
                    ? `${terrainStats.avgSlopePercent}%`
                    : '—'}
                </dd>
              </dl>
            ) : (
              <p className="rounded-[8px] bg-surface-2 px-2 py-2.5 text-[11px] leading-relaxed text-muted">
                还没有高程数据。可在画布直接点选高程点、导入 x,y,z 格式 CSV，或从带 Z 值的 DXF 地形图一键提取。
              </p>
            )}

            {terrainStats.warnings.map((warning) => (
              <p
                key={warning}
                className="rounded-[8px] border border-warning/30 bg-warning-soft/40 px-2 py-1.5 text-[10.5px] leading-relaxed text-warning"
              >
                {warning}
              </p>
            ))}

            <div className="grid grid-cols-[92px_1fr] items-end gap-1.5">
              <div>
                <Label htmlFor="spot-z">标高 Z（m）</Label>
                <Input
                  id="spot-z"
                  type="number"
                  step="0.1"
                  value={spotElevation}
                  onChange={(event) => setSpotElevation(event.target.value)}
                />
              </div>
              <Button
                size="sm"
                variant={spotPickMode ? 'primary' : undefined}
                onClick={() => {
                  setSpotPickMode((v) => !v);
                  setCalibrationLayerId(null);
                }}
              >
                {spotPickMode ? '停止画布采点' : '画布点选高程点'}
              </Button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <label className="flex cursor-pointer items-center justify-center rounded-[8px] border border-dashed border-line-strong bg-surface-2 px-2.5 py-1.5 text-[11px] font-medium text-muted transition-colors hover:bg-surface">
                导入高程点 CSV
                <input
                  type="file"
                  aria-label="导入高程点 CSV"
                  accept=".csv,.txt,text/csv,text/plain"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) void importTerrainCsv(file);
                  }}
                />
              </label>
              {loadedDxfLayers.map((layer) => (
                <Button
                  key={`extract-${layer.id}`}
                  size="sm"
                  onClick={() => extractTerrainFromLayer(layer)}
                >
                  提取 DXF 高程
                </Button>
              ))}
            </div>

            {terrain && terrain.spotLevels.length > 0 ? (
              <details className="rounded-[8px] border border-line bg-surface-2 px-2.5 py-1.5">
                <summary className="cursor-pointer select-none text-[11px] font-medium text-muted">
                  高程点列表（{terrain.spotLevels.length}）
                </summary>
                <ul className="mt-1.5 grid max-h-32 gap-1 overflow-auto pr-1 text-[10.5px] text-muted">
                  {terrain.spotLevels.slice(0, 30).map((spot, idx) => (
                    <li key={idx} className="flex items-center justify-between gap-2">
                      <span className="num truncate">
                        ({num(spot.x)}, {num(spot.y)}) · Z {spot.z >= 0 ? `+${num(spot.z)}` : num(spot.z)} m
                      </span>
                      <button
                        type="button"
                        className="shrink-0 text-[10px] text-danger hover:underline"
                        onClick={() => removeSpotLevel(idx)}
                      >
                        删
                      </button>
                    </li>
                  ))}
                  {terrain.spotLevels.length > 30 ? (
                    <li className="text-[10px] text-faint">
                      仅展示前 30 条，共 {terrain.spotLevels.length} 个高程点。
                    </li>
                  ) : null}
                </ul>
              </details>
            ) : null}

            {terrainNote ? (
              <p className="rounded-[8px] bg-surface-2 px-2 py-1.5 text-[10.5px] leading-relaxed text-muted">
                {terrainNote}
              </p>
            ) : null}
          </div>
        </Card>

        <Card>
          <CardHead title="选中顶点" note={selected !== null ? `P${selected + 1}` : '未选中'} />
          {selectedPoint ? (
            (() => {
              const index = selected!;
              const prevPoint = draft[(index - 1 + draft.length) % draft.length]!;
              const nextPoint = draft[(index + 1) % draft.length]!;
              const prevEdge = Math.hypot(selectedPoint.x - prevPoint.x, selectedPoint.y - prevPoint.y);
              const nextEdge = Math.hypot(nextPoint.x - selectedPoint.x, nextPoint.y - selectedPoint.y);
              return (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label htmlFor="vertex-x">X（m）</Label>
                    <Input
                      id="vertex-x"
                      type="number"
                      step="0.1"
                      value={num(selectedPoint.x)}
                      disabled={update.isPending}
                      onFocus={beginEdit}
                      onChange={(event) => changePoint(selected!, 'x', event.target.value)}
                    />
                  </div>
                  <div>
                    <Label htmlFor="vertex-y">Y（m）</Label>
                    <Input
                      id="vertex-y"
                      type="number"
                      step="0.1"
                      value={num(selectedPoint.y)}
                      disabled={update.isPending}
                      onFocus={beginEdit}
                      onChange={(event) => changePoint(selected!, 'y', event.target.value)}
                    />
                  </div>
                  <div className="col-span-2 flex flex-wrap gap-x-3 text-[11px] text-muted">
                    <span className="num">← 边长 {num(prevEdge)} m</span>
                    <span className="num">→ 边长 {num(nextEdge)} m</span>
                  </div>
                </div>
              );
            })()
          ) : (
            <p className="text-[11.5px] leading-relaxed text-muted">
              点一个蓝色顶点，就能在这里输入精确坐标。坐标单位是米，Y
              轴向上，原点由项目场地自己定义。
            </p>
          )}
        </Card>

        <Callout tone="info" title="S1 范围">
          PNG/JPG/WebP、PDF 按页导入与两点配准、DXF/SVG 矢量底图、地形高程点（画布采点 / CSV /
          DXF Z 提取）与高差坡度统计已可用。INSERT 展开、三维 TIN 网格与识图候选留待后续版本。
        </Callout>
      </div>
    </div>
  );
}

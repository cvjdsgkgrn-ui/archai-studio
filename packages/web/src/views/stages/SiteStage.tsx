import { useEffect, useMemo, useRef, useState } from 'react';
import {
  calibrateLayerByTwoPoints,
  defaultExtent,
  extractTerrainFromVectorLayer,
  fitLayerIntoBounds,
  interpolateElevation,
  isRasterLayer,
  parseSpotLevelsCsv,
  polygonArea,
  polygonPerimeter,
  polygonSelfIntersects,
  summarizeTerrain,
  type SiteContextBuilding,
  type SiteEnvironment,
  type SiteFeature,
  type SiteFeatureKind,
  type SiteLayer,
  type SiteLocation,
  type Terrain,
  type XY,
} from '@archai/core';
import { SupportingPaneLayout } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { Callout } from '../../components/Callout.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import {
  IconBuildingContext,
  IconCompass,
  IconDimensions,
  IconDownload,
  IconHole,
  IconMagnet,
  IconMapPin,
  IconMaximize,
  IconRedo,
  IconRuler,
  IconSave,
  IconSparkles,
  IconTrash,
  IconUndo,
} from '../../components/Icons.js';
import { useWorkspaceUi } from '../../components/Notifications.js';
import { SiteCanvas } from '../../components/SiteCanvas.js';
import {
  isAgentDrawerOpen,
  openAgentDrawerWithPrompt,
} from '../../lib/agent-stage-prompts.js';
import { renderPdfPage } from '../../lib/pdf.js';
import {
  useImportSiteDxf,
  useImportSitePdf,
  useImportSiteSvg,
  useProject,
  useSite,
  useSiteLayerAssets,
  useUpdateProject,
  useUpdateSite,
  useUpdateSitePdfPage,
  useUploadAttachment,
} from '../../lib/queries.js';
import { SiteAttributesCard, type SiteSetbacksValue } from './site/SiteAttributesCard.js';
import { SiteContextCard } from './site/SiteContextCard.js';
import { SiteEnvironmentCard } from './site/SiteEnvironmentCard.js';
import { SiteLayersCard } from './site/SiteLayersCard.js';
import { SiteMapPickerModal } from './site/SiteMapPickerModal.js';
import { SiteTerrainCard } from './site/SiteTerrainCard.js';
import { SiteVertexCard } from './site/SiteVertexCard.js';
import {
  autoDetectSiteFeatures,
  computeSiteSolarSummary,
  computeTerrainDrainage,
  formatCompassDirection,
} from './site/site-analysis.js';
import {
  computeNetSiteArea,
  computeSetbackPolygon,
  downloadSiteSvg,
  layerBounds,
  newLayerId,
  num,
  readAttachmentFile,
  readImageSize,
} from './site/site-helpers.js';

function readSiteSetbacks(siteData: Record<string, unknown> | undefined): SiteSetbacksValue {
  const raw = (siteData?.setbacks ?? {}) as Record<string, unknown>;
  const numOrZero = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };
  return {
    north: numOrZero(raw.north),
    south: numOrZero(raw.south),
    east: numOrZero(raw.east),
    west: numOrZero(raw.west),
  };
}

function readSiteLocation(siteData: Record<string, unknown> | undefined): SiteLocation | null {
  const raw = siteData?.location as Record<string, unknown> | undefined;
  if (!raw || typeof raw !== 'object') return null;
  const lat = Number(raw.lat);
  const lng = Number(raw.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return {
    lat,
    lng,
    zoom: Number.isFinite(Number(raw.zoom)) ? Number(raw.zoom) : undefined,
    address: typeof raw.address === 'string' ? raw.address : undefined,
    climateZone: typeof raw.climateZone === 'string' ? raw.climateZone : undefined,
  };
}

function readContextBuildings(siteData: Record<string, unknown> | undefined): SiteContextBuilding[] {
  const raw = siteData?.contextBuildings;
  return Array.isArray(raw) ? (raw as SiteContextBuilding[]) : [];
}

function readSiteFeatures(siteData: Record<string, unknown> | undefined): SiteFeature[] {
  const raw = siteData?.features;
  return Array.isArray(raw) ? (raw as SiteFeature[]) : [];
}

function readSiteEnvironment(siteData: Record<string, unknown> | undefined): SiteEnvironment {
  const raw = siteData?.environment as Record<string, unknown> | undefined;
  if (!raw || typeof raw !== 'object') {
    return { summerWindDeg: 135, winterWindDeg: 315, noiseSide: 'none', notes: '' };
  }
  return {
    summerWindDeg: Number.isFinite(Number(raw.summerWindDeg)) ? Number(raw.summerWindDeg) : 135,
    winterWindDeg: Number.isFinite(Number(raw.winterWindDeg)) ? Number(raw.winterWindDeg) : 315,
    noiseSide: (raw.noiseSide as SiteEnvironment['noiseSide']) ?? 'none',
    notes: typeof raw.notes === 'string' ? raw.notes : '',
  };
}

const FEATURE_DEFAULT_NAMES: Record<SiteFeatureKind, string> = {
  viewpoint: '景观视点',
  focal: '空间焦点',
  preserved: '场地保留物',
  renovatable: '可改造构筑物',
};

export function SiteStage({ projectId }: { projectId: number }) {
  const { notify } = useWorkspaceUi();
  const project = useProject(projectId);
  const updateProject = useUpdateProject();
  const site = useSite(projectId);
  const update = useUpdateSite(projectId);
  const upload = useUploadAttachment(projectId);

  const [setbacks, setSetbacks] = useState<SiteSetbacksValue>({ north: 0, south: 0, east: 0, west: 0 });
  const [setbacksDirty, setSetbacksDirty] = useState(false);
  const [showSetbacks, setShowSetbacks] = useState(true);
  const [showDimensions, setShowDimensions] = useState(true);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [measureMode, setMeasureMode] = useState(false);
  const [measurePoints, setMeasurePoints] = useState<XY[]>([]);

  // 地图选址、周边建筑、场地要素与自然环境分析状态
  const [location, setLocation] = useState<SiteLocation | null>(null);
  const [mapPickerOpen, setMapPickerOpen] = useState(false);
  const [contextBuildings, setContextBuildings] = useState<SiteContextBuilding[]>([]);
  const [buildingsDirty, setBuildingsDirty] = useState(false);
  const [drawBuildingMode, setDrawBuildingMode] = useState(false);
  const [buildingDraftPoints, setBuildingDraftPoints] = useState<XY[]>([]);
  const [selectedBuildingId, setSelectedBuildingId] = useState<string | null>(null);
  const [features, setFeatures] = useState<SiteFeature[]>([]);
  const [featuresDirty, setFeaturesDirty] = useState(false);
  const [featurePickKind, setFeaturePickKind] = useState<SiteFeatureKind | null>(null);
  const [selectedFeatureId, setSelectedFeatureId] = useState<string | null>(null);
  const [environment, setEnvironment] = useState<SiteEnvironment>({
    summerWindDeg: 135,
    winterWindDeg: 315,
    noiseSide: 'none',
    notes: '',
  });
  const [environmentDirty, setEnvironmentDirty] = useState(false);
  const [showEnvOverlay, setShowEnvOverlay] = useState(false);

  useEffect(() => {
    if (!project.data) return;
    if (!setbacksDirty) setSetbacks(readSiteSetbacks(project.data.site_data));
    setLocation(readSiteLocation(project.data.site_data));
    if (!buildingsDirty) setContextBuildings(readContextBuildings(project.data.site_data));
    if (!featuresDirty) setFeatures(readSiteFeatures(project.data.site_data));
    if (!environmentDirty) setEnvironment(readSiteEnvironment(project.data.site_data));
  }, [project.data, setbacksDirty, buildingsDirty, featuresDirty, environmentDirty]);

  const saveSetbacks = () => {
    updateProject.mutate(
      { id: projectId, patch: { site_data: { setbacks } } },
      {
        onSuccess: () => {
          setSetbacksDirty(false);
          notify({ tone: 'ok', title: '规划退线已保存' });
        },
      },
    );
  };

  const saveLocationOnly = (nextLoc: SiteLocation) => {
    setLocation(nextLoc);
    updateProject.mutate(
      { id: projectId, patch: { site_data: { location: nextLoc } } },
      {
        onSuccess: () => notify({ tone: 'ok', title: '地图选址已保存' }),
      },
    );
  };

  const saveContextBuildings = () => {
    updateProject.mutate(
      { id: projectId, patch: { site_data: { contextBuildings } } },
      {
        onSuccess: () => {
          setBuildingsDirty(false);
          notify({ tone: 'ok', title: `已保存 ${contextBuildings.length} 栋周边建筑` });
        },
      },
    );
  };

  const saveFeatures = () => {
    updateProject.mutate(
      { id: projectId, patch: { site_data: { features } } },
      {
        onSuccess: () => {
          setFeaturesDirty(false);
          notify({ tone: 'ok', title: `已保存 ${features.length} 项场地要素` });
        },
      },
    );
  };

  const saveEnvironment = () => {
    updateProject.mutate(
      { id: projectId, patch: { site_data: { environment } } },
      {
        onSuccess: () => {
          setEnvironmentDirty(false);
          notify({ tone: 'ok', title: '自然环境参数已保存' });
        },
      },
    );
  };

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
  const [undoStack, setUndoStack] = useState<Array<{ boundary: XY[]; holes: XY[][] }>>([]);
  const [redoStack, setRedoStack] = useState<Array<{ boundary: XY[]; holes: XY[][] }>>([]);
  const [holes, setHoles] = useState<XY[][]>(() => site.data?.holes ?? []);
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
  const setbackPolygon = useMemo(
    () => computeSetbackPolygon(draft, setbacks),
    [draft, setbacks],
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
    setMeasureMode(false);
    setMeasurePoints([]);
    setDrawBuildingMode(false);
    setBuildingDraftPoints([]);
    setFeaturePickKind(null);
    setTerrainNote(null);
    setDirty(false);
    setSelected(null);
    setUndoStack([]);
    setRedoStack([]);
  }, [site.data]);

  const savedHoles = site.data?.holes;
  useEffect(() => {
    if (!savedHoles) return;
    setHoles((current) => (current === savedHoles ? current : savedHoles));
  }, [savedHoles]);

  const computeGeometryDirty = (boundary: XY[], nextHoles: XY[][]) => {
    const savedBoundary = site.data?.boundary ?? [];
    const persistedHoles = site.data?.holes ?? [];
    return (
      JSON.stringify(boundary) !== JSON.stringify(savedBoundary) ||
      JSON.stringify(nextHoles) !== JSON.stringify(persistedHoles) ||
      name !== (site.data?.name ?? '') ||
      JSON.stringify(layers) !== JSON.stringify(site.data?.layers ?? []) ||
      northAngle !== (site.data?.north_angle ?? 0) ||
      JSON.stringify(terrain) !== JSON.stringify(site.data?.terrain ?? null)
    );
  };

  const beginEdit = () => {
    setUndoStack((stack) => [...stack.slice(-29), { boundary: draft, holes }]);
    setRedoStack([]);
  };

  const commit = (next: XY[]) => {
    setDraft(next);
    setDirty(true);
  };

  const applyPresetBoundary = (nextBoundary: XY[]) => {
    beginEdit();
    commit(nextBoundary);
    setSelected(null);
    setFitRequest((value) => value + 1);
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
    setRedoStack((stack) => [...stack.slice(-29), { boundary: draft, holes }]);
    setDraft(previous.boundary);
    setHoles(previous.holes);
    setSelected(null);
    setDirty(computeGeometryDirty(previous.boundary, previous.holes));
  };

  const redo = () => {
    const next = redoStack[redoStack.length - 1];
    if (!next) return;
    setRedoStack((stack) => stack.slice(0, -1));
    setUndoStack((stack) => [...stack.slice(-29), { boundary: draft, holes }]);
    setDraft(next.boundary);
    setHoles(next.holes);
    setSelected(null);
    setDirty(computeGeometryDirty(next.boundary, next.holes));
  };

  const removeSelected = () => {
    if (selected === null || draft.length <= 3) return;
    beginEdit();
    const next = draft.filter((_, index) => index !== selected);
    commit(next);
    setSelected(Math.min(selected, next.length - 1));
  };

  const addHole = () => {
    beginEdit();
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
    const nextHoles = [...holes, hole];
    setHoles(nextHoles);
    setDirty(computeGeometryDirty(draft, nextHoles));
  };

  const clearHoles = () => {
    if (!holes.length) return;
    beginEdit();
    setHoles([]);
    setDirty(computeGeometryDirty(draft, []));
  };

  const finishBuildingDraft = () => {
    if (buildingDraftPoints.length < 3) return;
    const id = `ctx-${Date.now().toString(36)}-${contextBuildings.length + 1}`;
    const next: SiteContextBuilding = {
      id,
      name: `周边建筑 ${contextBuildings.length + 1}`,
      polygon: buildingDraftPoints,
      height: 18,
      floors: 6,
      usage: 'residential',
    };
    setContextBuildings((prev) => [...prev, next]);
    setSelectedBuildingId(id);
    setBuildingDraftPoints([]);
    setDrawBuildingMode(false);
    setBuildingsDirty(true);
    notify({ tone: 'ok', title: '已描摹周边建筑轮廓，请点击“保存周边”落库' });
  };

  const handleAddFeaturePoint = (pt: XY) => {
    if (!featurePickKind) return;
    const id = `feat-${Date.now().toString(36)}-${features.length + 1}`;
    const sameKindCount = features.filter((f) => f.kind === featurePickKind).length + 1;
    const next: SiteFeature = {
      id,
      kind: featurePickKind,
      name: `${FEATURE_DEFAULT_NAMES[featurePickKind]} ${sameKindCount}`,
      x: Math.round(pt.x * 100) / 100,
      y: Math.round(pt.y * 100) / 100,
      radius: featurePickKind === 'preserved' ? 6 : 4,
      note: '',
    };
    setFeatures((prev) => [...prev, next]);
    setSelectedFeatureId(id);
    setFeaturesDirty(true);
    setFeaturePickKind(null);
  };

  const handleAutoDetectFeatures = () => {
    const detected = autoDetectSiteFeatures(draft, holes, terrain, features);
    if (detected.length === 0) {
      notify({ tone: 'info', title: '未发现新的候选要素（可添加内洞或高程点后再识别）' });
      return;
    }
    setFeatures((prev) => [...prev, ...detected]);
    setFeaturesDirty(true);
    notify({ tone: 'ok', title: `已自动识别 ${detected.length} 项候选要素` });
  };

  const handleCaptureMapLayer = async ({
    location: nextLoc,
    file,
    metersPerPixel,
  }: {
    location: SiteLocation;
    file: File;
    metersPerPixel: number;
  }) => {
    setLocation(nextLoc);
    updateProject.mutate({ id: projectId, patch: { site_data: { location: nextLoc } } });
    const size = await readImageSize(file);
    const attachment = await upload.mutateAsync(file);
    const bounds = layerBounds(draft);
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    const worldW = size.width * metersPerPixel;
    const worldH = size.height * metersPerPixel;
    const layer: SiteLayer = {
      id: newLayerId(),
      kind: 'raster',
      name: nextLoc.address ? `地图底图 · ${nextLoc.address.slice(0, 24)}` : file.name.slice(0, 160),
      url: attachment.url || `/api/v1/attachments/${attachment.id}/file`,
      attachmentId: attachment.id,
      width: size.width,
      height: size.height,
      transform: {
        scale: metersPerPixel,
        rotation: 0,
        tx: cx - worldW / 2,
        ty: cy + worldH / 2,
      },
      opacity: 0.65,
      visible: true,
      locked: true,
      zIndex: Math.min(100, layers.reduce((max, item) => Math.max(max, item.zIndex), 0) + 1),
      license: 'Map Tile Capture',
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
    setFitRequest((value) => value + 1);
    notify({ tone: 'ok', title: '地图底图已按真实米制比例导入，请点击“保存场地”落库' });
  };

  const askAgentSiteReview = () => {
    const grossArea = polygonArea(draft);
    const netArea = computeNetSiteArea(draft, holes);
    const perimeter = polygonPerimeter(draft);
    const buildableArea = setbackPolygon ? polygonArea(setbackPolygon) : 0;
    const lat = location?.lat ?? 31.2;
    const solar = computeSiteSolarSummary(lat, northAngle);
    const drainage = computeTerrainDrainage(terrain);
    const preservedList = features
      .filter((f) => f.kind === 'preserved')
      .map((f) => `${f.name}${f.note ? `（${f.note}）` : ''}`);
    const renovatableList = features
      .filter((f) => f.kind === 'renovatable')
      .map((f) => `${f.name}${f.note ? `（${f.note}）` : ''}`);
    const lines = [
      `请基于当前第 1 阶段场地「${name.trim() || '未命名地块'}」做专业建筑场地条件分析（仅做只读评估，不修改工作台数据）：`,
      `- 用地面积 ${num(grossArea)} ㎡${holes.length ? `（扣 ${holes.length} 个内洞后净用地 ${num(netArea)} ㎡）` : ''}，周长 ${num(perimeter)} m，北向角 ${northAngle}°`,
      `- 四向规划退线：北 ${setbacks.north}m / 南 ${setbacks.south}m / 东 ${setbacks.east}m / 西 ${setbacks.west}m${buildableArea > 0 ? `，退线后可建面积约 ${num(buildableArea)} ㎡` : ''}`,
      location
        ? `- 地理位置：${location.address || '自定义坐标'}（${location.lat.toFixed(4)}°N, ${location.lng.toFixed(4)}°E），冬至日照间距参考 1:${solar.winterShadowRatio}H`
        : `- 气候参考纬度 ${solar.latitude}°N，冬至日照间距参考 1:${solar.winterShadowRatio}H`,
      `- 主导风向：夏 ${formatCompassDirection(environment.summerWindDeg ?? 135)}风 / 冬 ${formatCompassDirection(environment.winterWindDeg ?? 315)}风${drainage ? `，地形排水 ${drainage.directionLabel}` : ''}`,
      contextBuildings.length > 0
        ? `- 已描摹周边建筑 ${contextBuildings.length} 栋（高度 ${Math.min(...contextBuildings.map((b) => b.height))}~${Math.max(...contextBuildings.map((b) => b.height))}m）`
        : null,
      preservedList.length > 0 ? `- 场地保留物：${preservedList.join('；')}` : null,
      renovatableList.length > 0 ? `- 场地可改造物：${renovatableList.join('；')}` : null,
      `请综合评估日照遮挡、通风与排水组织、保留/改造物处理策略、主次入口布局及下一步任务书面积控制建议。`,
    ].filter(Boolean);
    openAgentDrawerWithPrompt(lines.join('\n'), { requiresWrite: false });
  };

  const selfIntersects = draft.length >= 3 && polygonSelfIntersects(draft);
  const holesDirty = JSON.stringify(holes) !== JSON.stringify(site.data?.holes ?? []);
  const uploadBusy =
    upload.isPending ||
    importDxf.isPending ||
    importSvg.isPending ||
    importPdf.isPending ||
    updatePdfPage.isPending ||
    Boolean(pdfBusy);
  const canSave =
    (dirty || holesDirty) &&
    !selfIntersects &&
    draft.length >= 3 &&
    !update.isPending &&
    !uploadBusy;

  const save = () => {
    if (!canSave) return;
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
          setRedoStack([]);
          setCalibrationLayerId(null);
          setCalibrationPoints([]);
          notify({ tone: 'ok', title: '场地已保存' });
        },
      },
    );
  };

  const undoRef = useRef(undo);
  undoRef.current = undo;
  const redoRef = useRef(redo);
  redoRef.current = redo;
  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isAgentDrawerOpen()) return;
      if (!(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();

      if (key === 's') {
        event.preventDefault();
        saveRef.current();
        return;
      }

      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }

      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        undoRef.current();
      } else if ((key === 'z' && event.shiftKey) || key === 'y') {
        event.preventDefault();
        redoRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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

  const updateLayer = (id: string, patch: Partial<SiteLayer>) => {
    setLayers((current) => current.map((layer) => (layer.id === id ? { ...layer, ...patch } : layer)));
    setDirty(true);
  };

  const toggleVectorLayer = (layer: SiteLayer, layerName: string, visible: boolean) => {
    updateLayer(layer.id, {
      vectorLayers: layer.vectorLayers.map((item) =>
        item.name === layerName ? { ...item, visible } : item,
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

  const changePdfPage = async (layer: SiteLayer, targetPage: number) => {
    if (pdfBusy) return;
    if (!layer.attachmentId) {
      setLayerError('PDF 图层缺原文件，无法切页');
      return;
    }
    const page = Math.min(Math.max(1, Math.trunc(targetPage)), layer.pageCount);
    setLayerError(null);
    setPdfBusy(`正在渲染第 ${page} 页…`);
    try {
      const original = await readAttachmentFile(layer.attachmentId, layer.name || 'drawing.pdf');
      const rendered = await renderPdfPage(original, page);
      const renderAttachment = await upload.mutateAsync(
        new File(
          [rendered.blob],
          `${(layer.name || 'drawing').replace(/\.pdf$/i, '')}-p${rendered.page}.png`,
          { type: 'image/png' },
        ),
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
    setMeasureMode(false);
    setDrawBuildingMode(false);
    setFeaturePickKind(null);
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

  const measureSummary = useMemo(() => {
    if (measurePoints.length !== 2) return null;
    const [a, b] = measurePoints as [XY, XY];
    const dx = Math.abs(b.x - a.x);
    const dy = Math.abs(b.y - a.y);
    const dist = Math.hypot(dx, dy);
    const azimuth = Math.round(((Math.atan2(b.x - a.x, b.y - a.y) * 180) / Math.PI + 360) % 360 * 10) / 10;
    return `测距 ${num(dist)} m（ΔX ${num(dx)} · ΔY ${num(dy)} · 方位 ${azimuth}°）`;
  }, [measurePoints]);

  if (site.error) return <ErrorNote error={site.error} />;
  if (site.isLoading || !site.data)
    return <div className="text-[12px] text-muted">读取场地模型…</div>;

  const extent = site.data.extent ?? defaultExtent(draft);
  const extentArea = polygonArea(extent);
  const uploadBusyLabel = pdfBusy
    ? pdfBusy
    : importDxf.isPending
      ? '解析 DXF…'
      : importSvg.isPending
        ? '解析 SVG…'
        : importPdf.isPending
          ? '登记 PDF…'
          : upload.isPending
            ? '上传中…'
            : null;

  return (
    <>
      <SupportingPaneLayout
        storageKey="site-inspector"
        supportingTitle="场地检查器"
        enableShortcut
        className="flex flex-col lg:h-[calc(100dvh-9.5rem)] lg:min-h-[540px]"
        primary={
          <div className="flex min-h-0 min-w-0 flex-col gap-2">
            {selfIntersects ? (
              <div className="shrink-0">
                <Callout tone="error" title="边界自交">
                  当前多边形有交叉边，后端会拒绝保存。拖开交叉的顶点，或撤销后重画。
                </Callout>
              </div>
            ) : null}
            {update.error ? (
              <div className="shrink-0">
                <ErrorNote error={update.error} />
              </div>
            ) : null}

            <div className="flex min-h-[440px] flex-1 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card">
              <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-line bg-surface-2/60 px-2 py-1.5 [&>button]:!h-7 [&>button]:!px-1.5 [&>button]:!text-[11px]">
                <Button size="sm" onClick={() => setFitRequest((value) => value + 1)}>
                  <IconMaximize size={12} />
                  <span>适配</span>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="撤销"
                  title="撤销（⌘Z / Ctrl+Z）"
                  onClick={undo}
                  disabled={!undoStack.length}
                >
                  <IconUndo size={12} />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="重做"
                  title="重做（⇧⌘Z / Ctrl+Y）"
                  onClick={redo}
                  disabled={!redoStack.length}
                >
                  <IconRedo size={12} />
                </Button>
                <span aria-hidden="true" className="h-4 w-px bg-line" />
                <Button size="sm" onClick={() => setMapPickerOpen(true)}>
                  <IconMapPin size={12} />
                  <span>选址</span>
                </Button>
                <Button
                  size="sm"
                  variant={drawBuildingMode ? 'primary' : 'ghost'}
                  aria-pressed={drawBuildingMode}
                  onClick={() => {
                    setDrawBuildingMode((v) => {
                      if (v) setBuildingDraftPoints([]);
                      return !v;
                    });
                    setMeasureMode(false);
                    setFeaturePickKind(null);
                    setSpotPickMode(false);
                  }}
                >
                  <IconBuildingContext size={12} />
                  <span>描周边</span>
                </Button>
                <Button
                  size="sm"
                  variant={showEnvOverlay ? 'primary' : 'ghost'}
                  aria-pressed={showEnvOverlay}
                  onClick={() => setShowEnvOverlay((v) => !v)}
                >
                  <IconCompass size={12} />
                  <span>环境</span>
                </Button>
                <Button
                  size="sm"
                  variant={snapEnabled ? 'primary' : 'ghost'}
                  aria-pressed={snapEnabled}
                  onClick={() => setSnapEnabled((v) => !v)}
                  title="拖点、描周边与测距按 0.5m 网格吸附"
                >
                  <IconMagnet size={12} />
                  <span>0.5m</span>
                </Button>
                <Button
                  size="sm"
                  variant={showDimensions ? 'primary' : 'ghost'}
                  aria-pressed={showDimensions}
                  onClick={() => setShowDimensions((v) => !v)}
                >
                  <IconDimensions size={12} />
                  <span>边长</span>
                </Button>
                <Button
                  size="sm"
                  variant={measureMode ? 'primary' : 'ghost'}
                  aria-pressed={measureMode}
                  onClick={() => {
                    setMeasureMode((v) => {
                      if (v) setMeasurePoints([]);
                      return !v;
                    });
                    setDrawBuildingMode(false);
                    setFeaturePickKind(null);
                    setSpotPickMode(false);
                  }}
                >
                  <IconRuler size={12} />
                  <span>测距</span>
                </Button>
                <span aria-hidden="true" className="h-4 w-px bg-line" />
                <Button
                  size="sm"
                  onClick={removeSelected}
                  disabled={selected === null || draft.length <= 3}
                >
                  <IconTrash size={12} />
                  <span>删点</span>
                </Button>
                <Button size="sm" onClick={addHole}>
                  <IconHole size={12} />
                  <span>加内洞</span>
                </Button>
                <Button size="sm" variant="ghost" onClick={clearHoles} disabled={!holes.length}>
                  清洞
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    downloadSiteSvg({
                      projectId,
                      draft,
                      holes,
                      northAngle,
                      setbackPolygon: showSetbacks ? setbackPolygon : null,
                    })
                  }
                >
                  <IconDownload size={12} />
                  <span>SVG</span>
                </Button>
                <span className="flex-1" />
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="AI 场地分析"
                  title="AI 场地分析"
                  onClick={askAgentSiteReview}
                >
                  <IconSparkles size={12} />
                  <span>AI 分析</span>
                </Button>
                {dirty || holesDirty ? (
                  <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10.5px] font-medium text-warning">
                    未保存
                  </span>
                ) : null}
                <Button size="sm" variant="primary" onClick={save} disabled={!canSave}>
                  <IconSave size={12} />
                  <span>{update.isPending ? '保存中…' : '保存场地'}</span>
                </Button>
              </div>

              <div className="min-h-0 flex-1">
                <SiteCanvas
                  boundary={draft}
                  holes={holes}
                  setbackPolygon={setbackPolygon}
                  showSetbacks={showSetbacks}
                  showDimensions={showDimensions}
                  snapStep={snapEnabled ? 0.5 : 0}
                  measureMode={measureMode}
                  measurePoints={measurePoints}
                  contextBuildings={contextBuildings}
                  drawBuildingMode={drawBuildingMode}
                  buildingDraftPoints={buildingDraftPoints}
                  selectedBuildingId={selectedBuildingId}
                  features={features}
                  featurePickKind={featurePickKind}
                  selectedFeatureId={selectedFeatureId}
                  showEnvOverlay={showEnvOverlay}
                  environment={environment}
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
                  onMeasurePoint={(pt) =>
                    setMeasurePoints((prev) => (prev.length >= 2 ? [pt] : [...prev, pt]))
                  }
                  onAddBuildingPoint={(pt) => setBuildingDraftPoints((prev) => [...prev, pt])}
                  onSelectBuilding={setSelectedBuildingId}
                  onAddFeaturePoint={handleAddFeaturePoint}
                  onSelectFeature={setSelectedFeatureId}
                  onCalibrationPoint={(point) =>
                    setCalibrationPoints((current) =>
                      current.length >= 2 ? [point] : [...current, point],
                    )
                  }
                />
              </div>

              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line bg-surface-2/40 px-3 py-1.5 text-[11px] text-faint">
                {drawBuildingMode ? (
                  <span className="flex items-center gap-2 text-accent-strong">
                    <span className="font-medium">
                      描周边建筑模式：在画布依次点击多边形顶点（已点 {buildingDraftPoints.length} 点）
                    </span>
                    <button
                      type="button"
                      disabled={buildingDraftPoints.length < 3}
                      onClick={finishBuildingDraft}
                      className="font-semibold underline disabled:opacity-40"
                    >
                      完成轮廓
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDrawBuildingMode(false);
                        setBuildingDraftPoints([]);
                      }}
                      className="underline hover:text-ink"
                    >
                      取消
                    </button>
                  </span>
                ) : featurePickKind ? (
                  <span className="flex items-center gap-2 text-accent-strong">
                    <span className="font-medium">
                      落点模式：在画布点击位置添加「{FEATURE_DEFAULT_NAMES[featurePickKind]}」
                    </span>
                    <button
                      type="button"
                      onClick={() => setFeaturePickKind(null)}
                      className="underline hover:text-ink"
                    >
                      取消
                    </button>
                  </span>
                ) : measureMode ? (
                  <span className="flex items-center gap-2 text-accent-strong">
                    <span className="font-medium">
                      {measureSummary ??
                        (measurePoints.length === 1
                          ? '已选起点，请在画布点击终点测量距离与方位角'
                          : '测距模式：在画布依次点击两点测量直线距离与方位角')}
                    </span>
                    {measurePoints.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => setMeasurePoints([])}
                        className="underline hover:text-ink"
                      >
                        清空
                      </button>
                    ) : null}
                  </span>
                ) : (
                  <span>
                    拖空白平移 · 滚轮缩放 · 拖点改边界 · 双击边线插点 · Delete 删点 · ⌘Z/⇧⌘Z 撤销重做 · ⌘S 保存
                  </span>
                )}
                {cursor ? (
                  <span className="num shrink-0 font-medium text-muted">
                    X {num(cursor.x)} m · Y {num(cursor.y)} m
                    {cursorElevation !== null ? ` · Z ≈ ${num(cursorElevation)} m` : ''}
                  </span>
                ) : (
                  <span className="shrink-0 text-faint">虚线为出图/退线范围 · 面积以保存后为准</span>
                )}
              </div>
            </div>
          </div>
        }
        supporting={
          <div className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1 [&>*]:shrink-0">
            {updateProject.error ? <ErrorNote error={updateProject.error} /> : null}
            <SiteAttributesCard
              revision={site.data.revision}
              name={name}
              northAngle={northAngle}
              setbacks={setbacks}
              setbacksDirty={setbacksDirty}
              savingSetbacks={updateProject.isPending}
              setbackPolygon={setbackPolygon}
              showSetbacks={showSetbacks}
              draft={draft}
              holes={holes}
              layers={layers}
              terrain={terrain}
              hasExplicitExtent={Boolean(site.data.extent)}
              extentArea={extentArea}
              saving={update.isPending}
              onNameChange={(value) => {
                setName(value);
                setDirty(true);
              }}
              onNorthAngleChange={(value) => {
                setNorthAngle(value);
                setDirty(true);
              }}
              onSetbackChange={(side, value) => {
                setSetbacks((prev) => ({ ...prev, [side]: value }));
                setSetbacksDirty(true);
              }}
              onSaveSetbacks={saveSetbacks}
              onToggleShowSetbacks={setShowSetbacks}
              onApplyPresetBoundary={applyPresetBoundary}
              onSetExtentToBoundary={() => update.mutate({ extent: draft })}
              onResetExtent={() => update.mutate({ extent: null })}
            />

            <SiteContextCard
              projectId={projectId}
              location={location}
              contextBuildings={contextBuildings}
              buildingsDirty={buildingsDirty}
              savingContext={updateProject.isPending}
              drawBuildingMode={drawBuildingMode}
              buildingDraftPoints={buildingDraftPoints}
              selectedBuildingId={selectedBuildingId}
              features={features}
              featuresDirty={featuresDirty}
              featurePickKind={featurePickKind}
              selectedFeatureId={selectedFeatureId}
              onOpenMapPicker={() => setMapPickerOpen(true)}
              onToggleDrawBuilding={() => {
                setDrawBuildingMode((v) => {
                  if (v) setBuildingDraftPoints([]);
                  return !v;
                });
                setMeasureMode(false);
                setFeaturePickKind(null);
                setSpotPickMode(false);
              }}
              onFinishBuildingDraft={finishBuildingDraft}
              onCancelBuildingDraft={() => {
                setDrawBuildingMode(false);
                setBuildingDraftPoints([]);
              }}
              onSelectBuilding={setSelectedBuildingId}
              onUpdateBuilding={(id, patch) => {
                setContextBuildings((prev) =>
                  prev.map((b) => (b.id === id ? { ...b, ...patch } : b)),
                );
                setBuildingsDirty(true);
              }}
              onRemoveBuilding={(id) => {
                setContextBuildings((prev) => prev.filter((b) => b.id !== id));
                if (selectedBuildingId === id) setSelectedBuildingId(null);
                setBuildingsDirty(true);
              }}
              onSaveContextBuildings={saveContextBuildings}
              onToggleFeaturePick={(kind) => {
                setFeaturePickKind((prev) => (prev === kind ? null : kind));
                setDrawBuildingMode(false);
                setMeasureMode(false);
                setSpotPickMode(false);
              }}
              onAutoDetectFeatures={handleAutoDetectFeatures}
              onSelectFeature={setSelectedFeatureId}
              onUpdateFeature={(id, patch) => {
                setFeatures((prev) =>
                  prev.map((f) => (f.id === id ? { ...f, ...patch } : f)),
                );
                setFeaturesDirty(true);
              }}
              onRemoveFeature={(id) => {
                setFeatures((prev) => prev.filter((f) => f.id !== id));
                if (selectedFeatureId === id) setSelectedFeatureId(null);
                setFeaturesDirty(true);
              }}
              onSaveFeatures={saveFeatures}
            />

            <SiteEnvironmentCard
              latitude={location?.lat ?? 31.2}
              northAngle={northAngle}
              terrain={terrain}
              environment={environment}
              environmentDirty={environmentDirty}
              savingEnvironment={updateProject.isPending}
              showEnvOverlay={showEnvOverlay}
              onToggleShowEnvOverlay={setShowEnvOverlay}
              onChangeEnvironment={(patch) => {
                setEnvironment((prev) => ({ ...prev, ...patch }));
                setEnvironmentDirty(true);
              }}
              onSaveEnvironment={saveEnvironment}
            />

            <SiteLayersCard
              layers={layers}
              activeLayerId={activeLayerId}
              calibrationLayerId={calibrationLayerId}
              calibrationPoints={calibrationPoints}
              knownDistance={knownDistance}
              bearing={bearing}
              layerError={layerError}
              pdfBusy={pdfBusy}
              uploadBusyLabel={uploadBusyLabel}
              uploadDisabled={uploadBusy || update.isPending}
              assetErrors={layerAssets.errors}
              assetLoading={layerAssets.loading}
              onSelectLayer={(layerId) => {
                if (calibrationLayerId && calibrationLayerId !== layerId) {
                  cancelCalibration();
                }
                setActiveLayerId(layerId);
                setLayerError(null);
              }}
              onImportFile={(file) => void importLayer(file)}
              onUpdateLayer={updateLayer}
              onRemoveLayer={removeLayer}
              onToggleVectorLayer={toggleVectorLayer}
              onSetVectorScale={setVectorScale}
              onChangePdfPage={(layer, page) => void changePdfPage(layer, page)}
              onStartCalibration={startCalibration}
              onCancelCalibration={cancelCalibration}
              onApplyCalibration={applyCalibration}
              onClearCalibrationPoints={() => setCalibrationPoints([])}
              onKnownDistanceChange={setKnownDistance}
              onBearingChange={setBearing}
            />

            <SiteTerrainCard
              terrain={terrain}
              terrainStats={terrainStats}
              showTerrain={showTerrain}
              spotPickMode={spotPickMode}
              spotElevation={spotElevation}
              terrainNote={terrainNote}
              loadedDxfLayers={loadedDxfLayers}
              onToggleShowTerrain={setShowTerrain}
              onClearTerrain={clearTerrain}
              onSpotElevationChange={setSpotElevation}
              onToggleSpotPickMode={() => {
                setSpotPickMode((v) => !v);
                setMeasureMode(false);
                setDrawBuildingMode(false);
                setFeaturePickKind(null);
                setCalibrationLayerId(null);
              }}
              onImportCsv={(file) => void importTerrainCsv(file)}
              onExtractDxfLayer={extractTerrainFromLayer}
              onRemoveSpotLevel={removeSpotLevel}
            />

            <SiteVertexCard
              draft={draft}
              selected={selected}
              disabled={update.isPending}
              onBeginEdit={beginEdit}
              onChangePoint={changePoint}
            />
          </div>
        }
      />

      <SiteMapPickerModal
        open={mapPickerOpen}
        initialLocation={location}
        busy={upload.isPending || updateProject.isPending}
        onClose={() => setMapPickerOpen(false)}
        onSaveLocationOnly={saveLocationOnly}
        onCaptureMapLayer={handleCaptureMapLayer}
      />
    </>
  );
}

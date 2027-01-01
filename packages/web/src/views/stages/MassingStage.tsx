import type { FacadeStyle, SiteContextBuilding } from '@archai/core';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Pane, SupportingPaneLayout } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { Empty } from '../../components/Card.js';
import { Callout } from '../../components/Callout.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Select } from '../../components/Field.js';
import { useWorkspaceUi } from '../../components/Notifications.js';
import {
  useCreateMassing,
  useCreateZoning,
  useDeleteMassing,
  useDuplicateMassing,
  useImageGenStatus,
  useMassings,
  useOverview,
  useProject,
  useSite,
  useUpdateMassing,
  useUpdateProject,
  useUploadAttachment,
  useZonings,
} from '../../lib/queries.js';
import { IconCompare } from '../../components/Icons.js';
import { isAgentDrawerOpen, openAgentDrawerWithPrompt } from '../../lib/agent-stage-prompts.js';
import { patchSpatialSync, subscribeSpatialSync } from '../../lib/spatial-sync.js';
import {
  buildComplianceFixPrompt,
  evaluateMassingCompliance,
  resolveMassingSetbacks,
} from '../../lib/massing-compliance.js';
import {
  alignBlocks,
  blockTotalHeight,
  computeLiveMetrics,
  createNewBlock,
  distributeBlocks,
  duplicateBlock,
  ensureBlockPolygon,
  moveBlock,
  nudgeBlockRotation,
  removePolygonVertex,
  type BlockAlignAxis,
  type BlockDistributeAxis,
  type SnapStep,
} from '../../lib/massing-edit.js';
import { normalizeRoof, normalizeRotDeg, ROOF_TYPES } from '../../lib/massing-form.js';
import {
  applySchemePrototype,
  carveLShapeBlock,
  chamferBlock,
  createSkybridgeBlock,
  evaluateDesignTargets,
  roundCornersBlock,
  sculptCourtyardUBlock,
  sculptOrganicPodBlock,
  toggleBlockSteppedTerrace,
  toggleGroundDoubleHeight,
  togglePilotiLift,
  toggleSplitLevelBlock,
  toggleTopCantilever,
  type MorphologyPresetId,
} from '../../lib/massing-morphology.js';
import type { ClipAxis, RenderStyle, SolarTerm } from '../../lib/massing-env.js';
import { fileUrl, renderAiImage, type AiRenderImageResult } from '../../lib/api.js';
import { triggerBlobDownload } from '../../lib/floor-plan-export.js';
import { navigate } from '../../lib/router.js';
import {
  buildArchitecturalRenderPrompt,
  buildInitialSiteEnvironment,
  createSiteEnvItem,
  generateSiteEnvironmentPreset,
  RENDER_ATMOSPHERE_META,
  type RenderAtmosphere,
  type SiteEnvItemKind,
  type SiteEnvPresetId,
  type SiteEnvironmentSpec,
} from '../../lib/site-environment.js';
import type { MassingEditMode, MassingViewerHandle } from '../../components/MassingViewer.js';
import type { Massing, MassingBlock, MassingFormMeta } from '../../lib/types.js';
import { MassingBlockTable, adjustmentText, blockOutsideSite } from './MassingBlockTable.js';
import { MassingEditToolbar } from './massing/MassingEditToolbar.js';
import { MassingEnvBar } from './massing/MassingEnvBar.js';
import { MassingInspectorPane, type MassingInspectorTab } from './massing/MassingInspectorPane.js';
import { MassingSiteEnvBar } from './massing/MassingSiteEnvBar.js';

// three.js 只进体块阶段，首屏不背这份体积。
const MassingViewer = lazy(() =>
  import('../../components/MassingViewer.js').then((m) => ({ default: m.MassingViewer })),
);

/** 单个体块/形体草模工作台：3D 直接推拉/雕塑 + 撤销重做 + 右侧实时检查器与深化交接。 */
function MassingWorkbenchCard({
  massing,
  projectId,
  index,
  site,
  project,
  onDuplicate,
  duplicating,
  onDelete,
  onJumpToDeepen,
}: {
  massing: Massing;
  projectId: number;
  index: number;
  site: { boundary?: { x: number; y: number }[]; holes?: { x: number; y: number }[][] } | null;
  project: { site?: string | null; brief?: string | null; site_data?: Record<string, unknown> } | null;
  onDuplicate: () => void;
  duplicating: boolean;
  onDelete: () => void;
  onJumpToDeepen: () => void;
}) {
  const { notify } = useWorkspaceUi();
  const update = useUpdateMassing(projectId);
  const updateProject = useUpdateProject();
  const uploadAttachment = useUploadAttachment(projectId);
  const imageGenStatus = useImageGenStatus();
  const [snapNote, setSnapNote] = useState<string | null>(null);
  const [siteEnv, setSiteEnv] = useState<SiteEnvironmentSpec>(() =>
    buildInitialSiteEnvironment(project),
  );
  const [siteEnvDirty, setSiteEnvDirty] = useState(false);
  const [renderingPng, setRenderingPng] = useState(false);
  const [aiRendering, setAiRendering] = useState(false);
  const [aiRenderResult, setAiRenderResult] = useState<AiRenderImageResult | null>(null);
  const [aiRenderError, setAiRenderError] = useState<string | null>(null);
  const [aiPromptDraft, setAiPromptDraft] = useState('');
  const [savingRenderAttachment, setSavingRenderAttachment] = useState(false);
  const [renderNote, setRenderNote] = useState<string | null>(null);
  const siteW = Number(massing.rules.site?.width) || 80;
  const siteD = Number(massing.rules.site?.depth) || 60;
  const siteArea = Number(massing.rules.site?.area) || siteW * siteD;

  const savedMeta = massing.rules.formMeta;

  const [draftBlocks, setDraftBlocks] = useState<MassingBlock[]>(massing.blocks);
  const [past, setPast] = useState<MassingBlock[][]>([]);
  const [future, setFuture] = useState<MassingBlock[][]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(massing.blocks[0]?.id ?? null);
  const draftBlocksRef = useRef<MassingBlock[]>(draftBlocks);
  draftBlocksRef.current = draftBlocks;

  useEffect(() => {
    patchSpatialSync(projectId, { selectedBlockId: selectedId });
  }, [projectId, selectedId]);

  useEffect(() => {
    return subscribeSpatialSync(projectId, (state) => {
      if (!state.selectedBlockId) return;
      if (draftBlocksRef.current.some((b) => b.id === state.selectedBlockId)) {
        setSelectedId((cur) => (cur === state.selectedBlockId ? cur : state.selectedBlockId));
      }
    });
  }, [projectId]);
  const [multiSelectedIds, setMultiSelectedIds] = useState<string[]>([]);
  const [editMode, setEditMode] = useState<MassingEditMode>('transform');
  const [snap, setSnap] = useState<SnapStep>(0.5);
  const [renderStyle, setRenderStyle] = useState<RenderStyle>('solid');
  const [sunEnabled, setSunEnabled] = useState(true);
  const [latitude, setLatitude] = useState(() => {
    const loc = project?.site_data?.location as { lat?: number } | undefined;
    return typeof loc?.lat === 'number' && Number.isFinite(loc.lat)
      ? Math.round(loc.lat * 10) / 10
      : 32;
  });
  const [solarTerm, setSolarTerm] = useState<SolarTerm>('equinox');
  const [solarHour, setSolarHour] = useState(14);
  const [clipAxis, setClipAxis] = useState<ClipAxis>('none');
  const [clipRatio, setClipRatio] = useState(0.6);
  const [facadeEnabled, setFacadeEnabled] = useState(() => Boolean(savedMeta?.facade?.enabled));
  const [facadeStyle, setFacadeStyle] = useState<FacadeStyle>(
    () => savedMeta?.facade?.style ?? 'fin',
  );
  const [facadeSpacing, setFacadeSpacing] = useState(() => savedMeta?.facade?.spacing ?? 1.55);
  const [facadeDepth, setFacadeDepth] = useState(() => savedMeta?.facade?.depth ?? 1.2);
  const [activePreset, setActivePreset] = useState<string | undefined>(() => savedMeta?.preset);
  const [designNotes, setDesignNotes] = useState(() => savedMeta?.designNotes ?? '');
  const [inspectorTab, setInspectorTab] = useState<MassingInspectorTab>('inspector');
  const [showTable, setShowTable] = useState(false);
  const [openPopover, setOpenPopover] = useState<'none' | 'env' | 'site' | 'more'>('none');
  const popoverBarRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const [pendingRemoteRevision, setPendingRemoteRevision] = useState<number | null>(null);
  const viewerRef = useRef<MassingViewerHandle | null>(null);

  useEffect(() => {
    if (openPopover === 'none') return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (popoverBarRef.current?.contains(target)) return;
      if (moreMenuRef.current?.contains(target)) return;
      setOpenPopover('none');
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPopover('none');
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openPopover]);
  const lastSyncedRef = useRef<{ id: number; revision: number | undefined }>({
    id: massing.id,
    revision: massing.revision,
  });
  const selfSavingRef = useRef(false);
  const dirtyRef = useRef(false);
  dirtyRef.current = past.length > 0;

  // 服务端版本更新时保护未保存的 3D 拖拽草稿：若用户有未保存修改且更新来自外部（如 Agent），弹出冲突保护条而不静默覆盖。
  useEffect(() => {
    const prev = lastSyncedRef.current;
    const sameMassing = prev.id === massing.id;
    const revChanged = prev.revision !== massing.revision;
    lastSyncedRef.current = { id: massing.id, revision: massing.revision };

    if (!sameMassing) {
      setDraftBlocks(massing.blocks);
      setPast([]);
      setFuture([]);
      setPendingRemoteRevision(null);
      setMultiSelectedIds([]);
      setSelectedId((cur) =>
        cur && massing.blocks.some((b) => b.id === cur) ? cur : massing.blocks[0]?.id ?? null,
      );
      const nextMeta = massing.rules.formMeta;
      setFacadeEnabled(Boolean(nextMeta?.facade?.enabled));
      setFacadeStyle(nextMeta?.facade?.style ?? 'fin');
      setFacadeSpacing(nextMeta?.facade?.spacing ?? 1.55);
      setFacadeDepth(nextMeta?.facade?.depth ?? 1.2);
      setActivePreset(nextMeta?.preset);
      setDesignNotes(nextMeta?.designNotes ?? '');
      return;
    }

    if (revChanged && dirtyRef.current && !selfSavingRef.current) {
      setPendingRemoteRevision(massing.revision ?? 1);
      return;
    }

    selfSavingRef.current = false;
    setDraftBlocks(massing.blocks);
    setPast([]);
    setFuture([]);
    setPendingRemoteRevision(null);
    setSelectedId((cur) =>
      cur && massing.blocks.some((b) => b.id === cur) ? cur : massing.blocks[0]?.id ?? null,
    );
  }, [massing.id, massing.revision, massing.blocks, massing.rules.formMeta]);

  const dirty = past.length > 0;
  const liveMetrics = useMemo(() => computeLiveMetrics(draftBlocks, siteArea), [draftBlocks, siteArea]);
  const setbacks = useMemo(
    () => resolveMassingSetbacks(project, siteW, siteD),
    [project, siteW, siteD],
  );
  const compliance = useMemo(
    () =>
      evaluateMassingCompliance(draftBlocks, {
        siteW,
        siteD,
        siteBoundary: site?.boundary,
        siteHoles: site?.holes,
        setbacks,
      }),
    [draftBlocks, siteW, siteD, site?.boundary, site?.holes, setbacks],
  );
  const designTargets = useMemo(
    () => evaluateDesignTargets(liveMetrics, project?.site_data),
    [liveMetrics, project?.site_data],
  );
  const selectedBlock = draftBlocks.find((b) => b.id === selectedId) ?? null;
  const activeMultiIds = useMemo(
    () => multiSelectedIds.filter((id) => draftBlocks.some((b) => b.id === id)),
    [multiSelectedIds, draftBlocks],
  );

  const commitBlocks = (nextBlocks: MassingBlock[]) => {
    setPast((prev) => [...prev.slice(-29), draftBlocks]);
    setFuture([]);
    setDraftBlocks(nextBlocks);
  };

  const previewSingleBlock = (nextBlock: MassingBlock) => {
    setDraftBlocks((prev) => prev.map((b) => (b.id === nextBlock.id ? nextBlock : b)));
  };

  const commitSingleBlock = (nextBlock: MassingBlock, previousBlock: MassingBlock) => {
    const beforeDrag = draftBlocks.map((b) => (b.id === previousBlock.id ? previousBlock : b));
    setPast((prev) => [...prev.slice(-29), beforeDrag]);
    setFuture([]);
    setDraftBlocks((prev) => prev.map((b) => (b.id === nextBlock.id ? nextBlock : b)));
  };

  const patchSelected = (patch: Partial<MassingBlock>) => {
    if (!selectedBlock) return;
    const merged: MassingBlock = {
      ...selectedBlock,
      ...patch,
      ...(patch.baseElev !== undefined ? { levelId: '' } : {}),
    };
    if (patch.layers !== undefined || patch.floorH !== undefined) {
      const nextLayers = Math.max(1, Math.min(40, Math.round(Number(merged.layers) || 1)));
      const nextFloorH = Math.max(2.2, Math.min(8, Number(merged.floorH) || 3.6));
      merged.layers = nextLayers;
      merged.floorH = nextFloorH;
      merged.heights = Array.from({ length: nextLayers }, () => nextFloorH);
      merged.mH = Math.round(nextLayers * nextFloorH * 100) / 100;
    }
    commitBlocks(draftBlocks.map((b) => (b.id === selectedBlock.id ? merged : b)));
  };

  const undo = () => {
    if (!past.length) return;
    const previous = past[past.length - 1]!;
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [draftBlocks, ...f.slice(0, 29)]);
    setDraftBlocks(previous);
  };

  const redo = () => {
    if (!future.length) return;
    const next = future[0]!;
    setFuture((f) => f.slice(1));
    setPast((p) => [...p.slice(-29), draftBlocks]);
    setDraftBlocks(next);
  };

  const switchEditMode = (nextMode: MassingEditMode) => {
    setEditMode(nextMode);
    if (nextMode === 'vertex' && selectedBlock && (!selectedBlock.polygon || selectedBlock.polygon.length < 3)) {
      const promoted = ensureBlockPolygon(selectedBlock);
      commitBlocks(draftBlocks.map((b) => (b.id === selectedBlock.id ? promoted : b)));
    }
  };

  const deleteVertex = (vertexIndex: number) => {
    if (!selectedBlock) return;
    const next = removePolygonVertex(selectedBlock, vertexIndex);
    if (next === selectedBlock) return;
    commitBlocks(draftBlocks.map((b) => (b.id === selectedBlock.id ? next : b)));
  };

  const addBlock = () => {
    const created = createNewBlock(draftBlocks, siteW, siteD);
    commitBlocks([...draftBlocks, created]);
    setSelectedId(created.id);
  };

  const cloneSelected = () => {
    if (!selectedBlock) return;
    const copy = duplicateBlock(selectedBlock, siteW, siteD);
    commitBlocks([...draftBlocks, copy]);
    setSelectedId(copy.id);
  };

  const removeSelected = () => {
    if (!selectedBlock || draftBlocks.length <= 1) return;
    const remaining = draftBlocks.filter((b) => b.id !== selectedBlock.id);
    commitBlocks(remaining);
    setSelectedId(remaining[0]?.id ?? null);
    setMultiSelectedIds((prev) => prev.filter((id) => id !== selectedBlock.id));
  };

  const toggleMultiSelect = (id: string) => {
    setMultiSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const selectAllBlocks = () => {
    setMultiSelectedIds(draftBlocks.map((b) => b.id));
  };

  const clearMultiSelect = () => {
    setMultiSelectedIds([]);
  };

  const handleAlignBlocks = (axis: BlockAlignAxis) => {
    if (activeMultiIds.length < 2) return;
    const next = alignBlocks(draftBlocks, activeMultiIds, axis, siteW, siteD, snap);
    if (next !== draftBlocks) commitBlocks(next);
  };

  const handleDistributeBlocks = (axis: BlockDistributeAxis) => {
    if (activeMultiIds.length < 3) return;
    const next = distributeBlocks(draftBlocks, activeMultiIds, axis, siteW, siteD, snap);
    if (next !== draftBlocks) commitBlocks(next);
  };

  const handleSculptBlock = (
    action:
      | 'chamfer'
      | 'lshape'
      | 'roundCorners'
      | 'organicPod'
      | 'courtyardU'
      | 'doubleHeight'
      | 'piloti'
      | 'splitLevel'
      | 'cantilever'
      | 'terrace',
  ) => {
    if (!selectedBlock) return;
    let next: MassingBlock = selectedBlock;
    if (action === 'chamfer') next = chamferBlock(selectedBlock);
    else if (action === 'lshape') next = carveLShapeBlock(selectedBlock);
    else if (action === 'roundCorners') next = roundCornersBlock(selectedBlock);
    else if (action === 'organicPod') next = sculptOrganicPodBlock(selectedBlock);
    else if (action === 'courtyardU') next = sculptCourtyardUBlock(selectedBlock);
    else if (action === 'doubleHeight') next = toggleGroundDoubleHeight(selectedBlock);
    else if (action === 'piloti') next = togglePilotiLift(selectedBlock);
    else if (action === 'splitLevel') next = toggleSplitLevelBlock(selectedBlock);
    else if (action === 'cantilever') next = toggleTopCantilever(selectedBlock);
    else if (action === 'terrace') next = toggleBlockSteppedTerrace(selectedBlock);
    if (next === selectedBlock) return;
    commitBlocks(draftBlocks.map((b) => (b.id === selectedBlock.id ? next : b)));
  };

  const handleAddSkybridge = () => {
    const bridge = createSkybridgeBlock(draftBlocks, activeMultiIds, siteW, siteD);
    if (!bridge) {
      notify({ tone: 'warn', title: '至少需要 2 个体块才能架设空中连廊' });
      return;
    }
    commitBlocks([...draftBlocks, bridge]);
    setSelectedId(bridge.id);
    notify({ tone: 'ok', title: `已架设${bridge.note || '空中连廊'}` });
  };

  const handleApplyPreset = (preset: MorphologyPresetId) => {
    const next = applySchemePrototype(draftBlocks, preset);
    setActivePreset(preset);
    if (preset === 'biophilic') {
      setFacadeEnabled(true);
      setFacadeStyle('louver');
      setSiteEnv((prev) => ({ ...prev, enabled: true }));
    }
    commitBlocks(next);
    notify({
      tone: 'ok',
      title:
        preset === 'biophilic'
          ? '已应用「绿色呼吸建筑」原型（退台绿槽 + 遮阳百叶 + 错层 + 场地绿化）'
          : preset === 'organic'
            ? '已应用「流线异形地标」原型（椭圆有机主楼 + 圆角流线副楼）'
            : '已应用形体草模原型（可 ⌘Z 撤销或 ⌘S 保存）',
    });
  };

  const buildCurrentFormMeta = (override?: Partial<MassingFormMeta>): MassingFormMeta => ({
    ...(massing.rules.formMeta ?? {}),
    preset: activePreset,
    designNotes: designNotes.trim(),
    facade: {
      enabled: facadeEnabled,
      style: facadeStyle,
      spacing: facadeSpacing,
      depth: facadeDepth,
    },
    ...(override ?? {}),
  });

  const saveDraft = () => {
    selfSavingRef.current = true;
    update.mutate(
      {
        id: massing.id,
        patch: {
          blocks: draftBlocks,
          form_meta: buildCurrentFormMeta(),
        },
      },
      {
        onSuccess: () => {
          setPendingRemoteRevision(null);
          notify({ tone: 'ok', title: '体块已保存' });
        },
        onError: () => {
          selfSavingRef.current = false;
        },
      },
    );
  };

  const saveFormMetaOnly = () => {
    selfSavingRef.current = true;
    update.mutate(
      {
        id: massing.id,
        patch: {
          ...(dirty ? { blocks: draftBlocks } : {}),
          form_meta: buildCurrentFormMeta(),
        },
      },
      {
        onSuccess: () => {
          notify({ tone: 'ok', title: '草模形态与深化意图已保存' });
        },
        onError: () => {
          selfSavingRef.current = false;
        },
      },
    );
  };

  const togglePreferred = () => {
    const nextPreferred = !massing.rules.formMeta?.preferred;
    selfSavingRef.current = true;
    update.mutate(
      {
        id: massing.id,
        patch: {
          form_meta: buildCurrentFormMeta({ preferred: nextPreferred }),
        },
      },
      {
        onSuccess: () => {
          notify({
            tone: 'ok',
            title: nextPreferred ? `已将「${massing.name}」设为主推草模` : '已取消主推标记',
          });
        },
        onError: () => {
          selfSavingRef.current = false;
        },
      },
    );
  };

  const acceptRemoteVersion = () => {
    setDraftBlocks(massing.blocks);
    setPast([]);
    setFuture([]);
    setPendingRemoteRevision(null);
    setSelectedId((cur) =>
      cur && massing.blocks.some((b) => b.id === cur) ? cur : massing.blocks[0]?.id ?? null,
    );
    notify({ tone: 'ok', title: `已切换到服务端修订 r${massing.revision ?? 1}` });
  };

  const discardDraft = () => {
    setDraftBlocks(massing.blocks);
    setPast([]);
    setFuture([]);
    setPendingRemoteRevision(null);
  };

  useEffect(() => {
    if (siteEnvDirty) return;
    setSiteEnv(buildInitialSiteEnvironment(project));
  }, [project?.site_data, siteEnvDirty]);

  const handleToggleSiteEnv = () => {
    setSiteEnvDirty(true);
    setSiteEnv((prev) => {
      if (!prev.enabled && prev.items.length === 0) {
        const next = generateSiteEnvironmentPreset(siteW, siteD, draftBlocks, 'park');
        setSunEnabled(true);
        setSolarHour(RENDER_ATMOSPHERE_META[next.atmosphere].suggestedHour);
        return next;
      }
      return { ...prev, enabled: !prev.enabled };
    });
  };

  const handleApplySiteEnvPreset = (presetId: SiteEnvPresetId) => {
    const next = generateSiteEnvironmentPreset(siteW, siteD, draftBlocks, presetId);
    setSiteEnv(next);
    setSiteEnvDirty(true);
    setSunEnabled(true);
    setSolarHour(RENDER_ATMOSPHERE_META[next.atmosphere].suggestedHour);
    notify({ tone: 'ok', title: `已生成场地环境模型（${next.items.length} 项）` });
  };

  const handleAddSiteEnvItem = (kind: SiteEnvItemKind) => {
    setSiteEnvDirty(true);
    setSiteEnv((prev) => ({
      ...prev,
      enabled: true,
      items: [...prev.items, createSiteEnvItem(kind, siteW, siteD, draftBlocks, prev.items.length)],
    }));
  };

  const handleClearSiteEnv = () => {
    setSiteEnvDirty(true);
    setSiteEnv((prev) => ({ ...prev, items: [] }));
  };

  const handleAtmosphereChange = (atmosphere: RenderAtmosphere) => {
    setSiteEnvDirty(true);
    setSiteEnv((prev) => ({ ...prev, atmosphere }));
    if (atmosphere !== 'default') {
      setSunEnabled(true);
      setSolarHour(RENDER_ATMOSPHERE_META[atmosphere].suggestedHour);
    }
  };

  const handleSaveSiteEnv = async () => {
    try {
      await updateProject.mutateAsync({
        id: projectId,
        patch: {
          site_data: {
            ...(project?.site_data ?? {}),
            siteEnvironment: siteEnv,
          },
        },
      });
      setSiteEnvDirty(false);
      notify({ tone: 'ok', title: '场地环境模型与渲染氛围已保存' });
    } catch {
      notify({ tone: 'warn', title: '保存场地布景失败，请稍后重试' });
    }
  };

  const handleAiRender = async (customPrompt?: string) => {
    const status = imageGenStatus.data;
    if (!status?.ready) {
      const hint =
        status?.hint ||
        '尚未配置生图 API，请先前往「设置 → AI 与模型 → 生图 API」开启并填写密钥';
      setAiRenderError(hint);
      notify({ tone: 'warn', title: '请先配置生图 API' });
      return;
    }

    const promptText =
      (customPrompt ?? aiPromptDraft).trim() ||
      buildArchitecturalRenderPrompt(
        project?.brief?.slice(0, 24) || `项目 #${projectId}`,
        massing,
        siteEnv,
        project?.site_data?.facadeMaterialSpec as Record<string, string> | undefined,
      );
    setAiPromptDraft(promptText);
    setAiRendering(true);
    setAiRenderError(null);
    setRenderNote(null);

    try {
      let referenceImageBase64: string | undefined;
      if (status.useReferenceImage && viewerRef.current) {
        const refBlob = await viewerRef.current.capturePng();
        referenceImageBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const str = String(reader.result ?? '');
            const idx = str.indexOf(',');
            resolve(idx >= 0 ? str.slice(idx + 1) : str);
          };
          reader.onerror = () => reject(new Error('视口底图读取失败'));
          reader.readAsDataURL(refBlob);
        });
      }

      const result = await renderAiImage({
        prompt: promptText,
        referenceImageBase64,
        referenceMime: 'image/png',
      });
      setAiRenderResult(result);
      setRenderNote(`AI 渲染完成（${result.model}）`);
      notify({ tone: 'ok', title: `AI 建筑效果图已生成（${result.model}）` });
      setTimeout(() => setRenderNote(null), 3500);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI 生图渲染失败，请检查生图 API 配置';
      setAiRenderError(msg);
      notify({ tone: 'warn', title: msg });
    } finally {
      setAiRendering(false);
    }
  };

  const base64ToBlob = (b64: string, mime: string): Blob => {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  };

  const handleDownloadAiRender = () => {
    if (!aiRenderResult) return;
    const blob = base64ToBlob(aiRenderResult.imageBase64, aiRenderResult.mime || 'image/png');
    const ext = aiRenderResult.mime.includes('jpeg') ? 'jpg' : aiRenderResult.mime.includes('webp') ? 'webp' : 'png';
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    triggerBlobDownload(blob, `ai-render-${massing.id}-${siteEnv.atmosphere}-${stamp}.${ext}`);
  };

  const handleSaveAiRenderAttachment = async () => {
    if (!aiRenderResult) return;
    setSavingRenderAttachment(true);
    try {
      const blob = base64ToBlob(aiRenderResult.imageBase64, aiRenderResult.mime || 'image/png');
      const ext = aiRenderResult.mime.includes('jpeg') ? 'jpg' : aiRenderResult.mime.includes('webp') ? 'webp' : 'png';
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      const file = new File([blob], `ai-render-${massing.id}-${siteEnv.atmosphere}-${stamp}.${ext}`, {
        type: aiRenderResult.mime || 'image/png',
      });
      await uploadAttachment.mutateAsync(file);
      notify({ tone: 'ok', title: 'AI 效果图已存入项目附件（可随第 9 阶段打包交付）' });
    } catch {
      notify({ tone: 'warn', title: '保存 AI 效果图到附件失败' });
    } finally {
      setSavingRenderAttachment(false);
    }
  };

  const handleRenderPng = async () => {
    const handle = viewerRef.current;
    if (!handle) {
      notify({ tone: 'warn', title: '三维视口尚未就绪，请稍后重试' });
      return;
    }
    setRenderingPng(true);
    setRenderNote(null);
    try {
      const atmLabel = RENDER_ATMOSPHERE_META[siteEnv.atmosphere].label;
      const caption = `${massing.name} · ${atmLabel} · 场地模型 ${siteEnv.enabled ? `${siteEnv.items.length} 项` : '关'}`;
      const blob = await handle.captureRenderPng(caption);
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      triggerBlobDownload(blob, `render-${massing.id}-${siteEnv.atmosphere}-${stamp}.png`);
      setRenderNote('视口底图已下载');
      notify({ tone: 'ok', title: `已导出视口底图（${atmLabel}）` });
      setTimeout(() => setRenderNote(null), 2500);
    } catch {
      setRenderNote('渲染图导出失败');
    } finally {
      setRenderingPng(false);
    }
  };

  const handleAskAgentRender = () => {
    const prompt = buildArchitecturalRenderPrompt(
      project?.brief?.slice(0, 24) || `项目 #${projectId}`,
      massing,
      siteEnv,
      project?.site_data?.facadeMaterialSpec as Record<string, string> | undefined,
    );
    openAgentDrawerWithPrompt(prompt, { autoRun: true });
  };

  const captureSnapshot = async () => {
    const handle = viewerRef.current;
    if (!handle) return;
    setSnapNote(null);
    try {
      const blob = await handle.capturePng();
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      const file = new File([blob], `massing-${massing.id}-${stamp}.png`, { type: 'image/png' });
      await uploadAttachment.mutateAsync(file);
      setSnapNote('已存为附件');
      setTimeout(() => setSnapNote(null), 2500);
    } catch {
      setSnapNote('截图保存失败');
    }
  };

  const nudgeSelectedPosition = (dx: number, dz: number) => {
    if (!selectedBlock) return;
    const next = moveBlock(selectedBlock, dx, dz, siteW, siteD, snap);
    if (next === selectedBlock) return;
    commitBlocks(draftBlocks.map((b) => (b.id === selectedBlock.id ? next : b)));
  };

  const nudgeSelectedRotation = (deltaDeg: number) => {
    if (!selectedBlock) return;
    const next = nudgeBlockRotation(selectedBlock, deltaDeg);
    if (next === selectedBlock) return;
    commitBlocks(draftBlocks.map((b) => (b.id === selectedBlock.id ? next : b)));
  };

  const shortcutRef = useRef({
    undo,
    redo,
    saveDraft,
    switchEditMode,
    cloneSelected,
    removeSelected,
    nudgeSelectedPosition,
    nudgeSelectedRotation,
    clearSelection: () => setSelectedId(null),
    dirty,
    saving: update.isPending,
    hasSelection: Boolean(selectedBlock),
    canDelete: Boolean(selectedBlock && draftBlocks.length > 1),
    snap,
  });
  shortcutRef.current = {
    undo,
    redo,
    saveDraft,
    switchEditMode,
    cloneSelected,
    removeSelected,
    nudgeSelectedPosition,
    nudgeSelectedRotation,
    clearSelection: () => setSelectedId(null),
    dirty,
    saving: update.isPending,
    hasSelection: Boolean(selectedBlock),
    canDelete: Boolean(selectedBlock && draftBlocks.length > 1),
    snap,
  };

  // 当前工作台响应 CAD/3D 常用快捷键：⌘Z/⇧⌘Z 撤销重做、⌘S 保存、⌘D 复制、方向键平移、[/] 旋转、Delete 删除、T/V 切模式。
  useEffect(() => {
    if (index !== 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isAgentDrawerOpen()) return;
      const cur = shortcutRef.current;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 's') {
        if (cur.dirty && !cur.saving) {
          e.preventDefault();
          cur.saveDraft();
        }
        return;
      }

      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) cur.redo();
        else cur.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        cur.redo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'd' && cur.hasSelection) {
        e.preventDefault();
        cur.cloneSelected();
        return;
      }
      if (!mod && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 't') {
          cur.switchEditMode('transform');
          return;
        }
        if (k === 'v') {
          cur.switchEditMode('vertex');
          return;
        }
        if (e.key === 'Escape' && cur.hasSelection) {
          cur.clearSelection();
          return;
        }
        if ((e.key === 'Delete' || e.key === 'Backspace') && cur.canDelete) {
          e.preventDefault();
          cur.removeSelected();
          return;
        }
        if (cur.hasSelection && (e.key === '[' || e.key === ']')) {
          e.preventDefault();
          const delta = (e.shiftKey ? 15 : 5) * (e.key === '[' ? -1 : 1);
          cur.nudgeSelectedRotation(delta);
          return;
        }
        if (cur.hasSelection) {
          const baseStep = cur.snap > 0 ? cur.snap : 0.5;
          const step = e.shiftKey ? baseStep * 4 : baseStep;
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dz = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          if (dx !== 0 || dz !== 0) {
            e.preventDefault();
            cur.nudgeSelectedPosition(dx, dz);
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [index]);

  const isPreferred = Boolean(massing.rules.formMeta?.preferred);
  const envBadge = [
    sunEnabled ? '日照' : null,
    clipAxis !== 'none' ? `剖切${clipAxis.toUpperCase()}` : null,
    facadeEnabled ? (facadeStyle === 'fin' ? '翼片' : facadeStyle === 'eave' ? '挑檐' : '百叶') : null,
  ]
    .filter(Boolean)
    .join('·');

  return (
    <Pane
      role="primary"
      className="!overflow-visible"
      title={
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span>{isPreferred ? `★ ${massing.name}` : massing.name}</span>
          <span className="num text-[11px] font-normal text-muted">
            {draftBlocks.length} 块 · GFA {liveMetrics.gfa} ㎡ · 最高 {liveMetrics.maxHeight} m · FAR {liveMetrics.far}
          </span>
          {compliance.redlineCount ? (
            <span className="rounded bg-danger-soft px-1.5 py-0.5 text-[10px] font-medium text-danger">
              越红线 {compliance.redlineCount} 块
            </span>
          ) : null}
          {compliance.setbackCount ? (
            <span className="rounded bg-warning-soft px-1.5 py-0.5 text-[10px] font-medium text-warning">
              超退线 {compliance.setbackCount} 块
            </span>
          ) : null}
          {designTargets.failCount ? (
            <span className="rounded bg-warning-soft px-1.5 py-0.5 text-[10px] font-medium text-warning">
              指标超标 {designTargets.failCount} 项
            </span>
          ) : null}
          {dirty ? (
            <span className="rounded bg-warning-soft px-1.5 py-0.5 text-[10px] font-medium text-warning">
              未保存
            </span>
          ) : null}
        </div>
      }
      actions={
        <>
          <Button
            size="sm"
            variant={isPreferred ? 'primary' : 'secondary'}
            onClick={togglePreferred}
            disabled={update.isPending}
          >
            {isPreferred ? '★ 主推草模' : '设为主推'}
          </Button>
          <Button
            size="sm"
            variant={showTable ? 'primary' : undefined}
            onClick={() => setShowTable((v) => !v)}
          >
            {showTable ? '收起退台表' : '逐层退台表'}
          </Button>
          <div ref={moreMenuRef} className="relative">
            <Button
              size="sm"
              variant="ghost"
              aria-label="更多草模操作"
              aria-expanded={openPopover === 'more'}
              onClick={() => setOpenPopover((p) => (p === 'more' ? 'none' : 'more'))}
            >
              ···
            </Button>
            {openPopover === 'more' ? (
              <div
                role="menu"
                className="absolute right-0 top-[calc(100%+4px)] z-30 w-36 rounded-xl border border-line bg-surface p-1 shadow-float"
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={duplicating}
                  onClick={() => {
                    setOpenPopover('none');
                    onDuplicate();
                  }}
                  className="flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-[11.5px] text-ink hover:bg-surface-2 disabled:opacity-50"
                >
                  {duplicating ? '复制中…' : '复制分支'}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpenPopover('none');
                    onDelete();
                  }}
                  className="flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-[11.5px] text-danger hover:bg-danger-soft"
                >
                  删除
                </button>
              </div>
            ) : null}
          </div>
        </>
      }
      bodyClassName="grid gap-2.5 p-2.5"
    >
      <div
        ref={popoverBarRef}
        className="relative overflow-visible rounded-xl border border-line bg-surface-2/60"
      >
        <MassingEditToolbar
          editMode={editMode}
          snap={snap}
          pastCount={past.length}
          futureCount={future.length}
          dirty={dirty}
          saving={update.isPending}
          capturing={uploadAttachment.isPending}
          snapNote={snapNote}
          onAddBlock={addBlock}
          onSwitchEditMode={switchEditMode}
          onUndo={undo}
          onRedo={redo}
          onSnapChange={setSnap}
          onCaptureSnapshot={() => void captureSnapshot()}
          onDiscardDraft={discardDraft}
          onSaveDraft={saveDraft}
          extraControls={
            <>
              <div className="relative">
                <button
                  type="button"
                  aria-label="视图与日照"
                  aria-expanded={openPopover === 'env'}
                  onClick={() => setOpenPopover((p) => (p === 'env' ? 'none' : 'env'))}
                  className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors ${
                    openPopover === 'env'
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line bg-surface text-ink hover:border-line-strong'
                  }`}
                >
                  <span>视图与日照</span>
                  {envBadge ? (
                    <span className="rounded bg-surface-2 px-1 text-[9.5px] text-muted">
                      {envBadge}
                    </span>
                  ) : null}
                </button>
                {openPopover === 'env' ? (
                  <div className="absolute right-0 top-[calc(100%+6px)] z-30 w-[340px] max-w-[90vw] rounded-xl border border-line bg-surface shadow-float">
                    <MassingEnvBar
                      renderStyle={renderStyle}
                      sunEnabled={sunEnabled}
                      latitude={latitude}
                      solarTerm={solarTerm}
                      solarHour={solarHour}
                      clipAxis={clipAxis}
                      clipRatio={clipRatio}
                      facadeEnabled={facadeEnabled}
                      facadeStyle={facadeStyle}
                      facadeSpacing={facadeSpacing}
                      facadeDepth={facadeDepth}
                      onRenderStyleChange={setRenderStyle}
                      onToggleSun={() => setSunEnabled((v) => !v)}
                      onLatitudeChange={setLatitude}
                      onSolarTermChange={setSolarTerm}
                      onSolarHourChange={setSolarHour}
                      onClipAxisChange={setClipAxis}
                      onClipRatioChange={setClipRatio}
                      onDisableFacade={() => setFacadeEnabled(false)}
                      onSelectFacadeStyle={(style) => {
                        setFacadeEnabled(true);
                        setFacadeStyle(style);
                      }}
                      onFacadeSpacingChange={setFacadeSpacing}
                      onFacadeDepthChange={setFacadeDepth}
                    />
                  </div>
                ) : null}
              </div>

              <div className="relative">
                <button
                  type="button"
                  aria-label="环境与渲染"
                  aria-expanded={openPopover === 'site'}
                  onClick={() => setOpenPopover((p) => (p === 'site' ? 'none' : 'site'))}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-[11px] font-medium transition-colors ${
                    openPopover === 'site'
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line bg-surface text-ink hover:border-line-strong'
                  }`}
                >
                  {siteEnv.enabled || siteEnvDirty ? (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        siteEnvDirty ? 'bg-warning' : 'bg-success'
                      }`}
                    />
                  ) : null}
                  <span>环境与渲染</span>
                </button>
                {openPopover === 'site' ? (
                  <div className="absolute right-0 top-[calc(100%+6px)] z-30 w-[390px] max-w-[90vw] rounded-xl border border-line bg-surface shadow-float">
                    <MassingSiteEnvBar
                      siteEnv={siteEnv}
                      dirty={siteEnvDirty}
                      saving={updateProject.isPending}
                      rendering={renderingPng}
                      aiRendering={aiRendering}
                      imageGenReady={Boolean(imageGenStatus.data?.ready)}
                      imageGenModel={imageGenStatus.data?.model}
                      renderNote={renderNote}
                      onToggleEnabled={handleToggleSiteEnv}
                      onApplyPreset={handleApplySiteEnvPreset}
                      onAddItem={handleAddSiteEnvItem}
                      onClearItems={handleClearSiteEnv}
                      onAtmosphereChange={handleAtmosphereChange}
                      onSaveSiteEnv={() => void handleSaveSiteEnv()}
                      onAiRender={() => void handleAiRender()}
                      onOpenImageGenSettings={() => navigate({ name: 'settings', section: 'ai' })}
                      onRenderPng={() => void handleRenderPng()}
                      onAskAgentRender={handleAskAgentRender}
                    />
                  </div>
                ) : null}
              </div>
            </>
          }
        />
      </div>

      {aiRenderError ? (
        <Callout tone="warn" title="AI 渲染效果图未完成">
          <span>{aiRenderError}</span>
          <span className="ml-2 inline-flex flex-wrap items-center gap-2 align-middle">
            <Button
              size="sm"
              variant="primary"
              onClick={() => navigate({ name: 'settings', section: 'ai' })}
            >
              前往配置生图 API
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setAiRenderError(null)}>
              关闭
            </Button>
          </span>
        </Callout>
      ) : null}

      {aiRenderResult ? (
        <div className="grid gap-3 rounded-xl border border-accent/35 bg-surface p-3.5 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-accent-soft px-2 py-0.5 text-[10.5px] font-semibold text-accent-strong">
                AI 建筑效果图
              </span>
              <span className="text-[12px] font-medium text-ink">
                {massing.name} · {RENDER_ATMOSPHERE_META[siteEnv.atmosphere].label}
              </span>
              <span className="text-[11px] text-muted">
                模型：{aiRenderResult.model} ·{' '}
                {aiRenderResult.usedReferenceImage ? '已参考 3D 视口底图' : '纯提示词文生图'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button size="sm" variant="primary" onClick={handleDownloadAiRender}>
                下载渲染图（PNG）
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={savingRenderAttachment}
                onClick={() => void handleSaveAiRenderAttachment()}
              >
                {savingRenderAttachment ? '保存中…' : '存入项目附件'}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={aiRendering}
                onClick={() => void handleAiRender(aiPromptDraft)}
              >
                {aiRendering ? '重绘中…' : '重新 AI 渲染'}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setAiRenderResult(null)}>
                收起
              </Button>
            </div>
          </div>

          {aiRenderResult.fallbackNote ? (
            <div className="text-[11px] text-warning">{aiRenderResult.fallbackNote}</div>
          ) : null}

          <div className="grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <div className="overflow-hidden rounded-lg border border-line bg-surface-2">
              <img
                src={`data:${aiRenderResult.mime || 'image/png'};base64,${aiRenderResult.imageBase64}`}
                alt={`AI 建筑渲染图 - ${massing.name}`}
                className="max-h-[420px] w-full object-contain"
              />
            </div>
            <div className="grid content-start gap-2">
              <label className="text-[11px] font-medium text-muted" htmlFor={`ai-render-prompt-${massing.id}`}>
                渲染提示词（修改后点击「重新 AI 渲染」可微调材质、视角与光线）
              </label>
              <textarea
                id={`ai-render-prompt-${massing.id}`}
                rows={6}
                value={aiPromptDraft}
                onChange={(e) => setAiPromptDraft(e.target.value)}
                className="w-full rounded-lg border border-line bg-surface-2 px-2.5 py-2 text-[11.5px] leading-relaxed text-ink focus:border-accent focus:outline-none"
              />
              {aiRenderResult.revisedPrompt ? (
                <p className="m-0 text-[10.5px] leading-relaxed text-muted">
                  模型修订说明：{aiRenderResult.revisedPrompt}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {pendingRemoteRevision !== null ? (
        <Callout
          tone="warn"
          title={`服务端体块已更新至修订 r${pendingRemoteRevision}，已保护当前未保存草稿`}
        >
          <span>外部操作（如 Agent 形态调整）更新了服务端版本，当前 3D 视口仍保留你的未保存修改。</span>
          <span className="ml-2 inline-flex flex-wrap items-center gap-2 align-middle">
            <Button size="sm" variant="primary" onClick={acceptRemoteVersion}>
              采用服务端新版本
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setPendingRemoteRevision(null)}>
              保留当前草稿
            </Button>
          </span>
        </Callout>
      ) : null}

      <SupportingPaneLayout
        storageKey="massing-inspector"
        supportingTitle="检查器与形体草模"
        stickySupporting
        enableShortcut={index === 0}
        primary={
          <Suspense
            fallback={
              <img
                src={fileUrl.massingAxo(massing.id)}
                alt="轴测"
                className="h-full min-h-[460px] w-full rounded-lg border border-line bg-white object-contain lg:min-h-[540px]"
                loading="lazy"
              />
            }
          >
            <MassingViewer
              blocks={draftBlocks}
              siteW={siteW}
              siteD={siteD}
              siteBoundary={site?.boundary}
              siteHoles={site?.holes}
              contextBuildings={
                Array.isArray(project?.site_data?.contextBuildings)
                  ? (project.site_data.contextBuildings as SiteContextBuilding[])
                  : undefined
              }
              buildableRect={compliance.buildableRect}
              complianceById={compliance.byId}
              fallbackSrc={fileUrl.massingAxo(massing.id)}
              selectedId={selectedId}
              onSelect={setSelectedId}
              multiSelectedIds={activeMultiIds}
              onToggleMultiSelect={toggleMultiSelect}
              editable
              editMode={editMode}
              snap={snap}
              renderStyle={renderStyle}
              sunEnabled={sunEnabled}
              latitude={latitude}
              solarTerm={solarTerm}
              solarHour={solarHour}
              clipAxis={clipAxis}
              clipRatio={clipRatio}
              facadeEnabled={facadeEnabled}
              facadeStyle={facadeStyle}
              facadeSpacing={facadeSpacing}
              facadeDepth={facadeDepth}
              siteEnv={siteEnv}
              viewerRef={viewerRef}
              onPreviewBlock={previewSingleBlock}
              onCommitBlock={commitSingleBlock}
            />
          </Suspense>
        }
        supporting={
          <MassingInspectorPane
            massing={massing}
            projectId={projectId}
            siteW={siteW}
            siteD={siteD}
            draftBlocks={draftBlocks}
            selectedId={selectedId}
            selectedBlock={selectedBlock}
            editMode={editMode}
            inspectorTab={inspectorTab}
            liveMetrics={liveMetrics}
            complianceById={compliance.byId}
            dirty={dirty}
            onTabChange={setInspectorTab}
            onSelectBlock={setSelectedId}
            onPatchSelected={patchSelected}
            onDeleteVertex={deleteVertex}
            onCloneSelected={cloneSelected}
            onRemoveSelected={removeSelected}
            multiSelectedIds={activeMultiIds}
            onToggleMultiSelect={toggleMultiSelect}
            onSelectAllBlocks={selectAllBlocks}
            onClearMultiSelect={clearMultiSelect}
            onAlignBlocks={handleAlignBlocks}
            onDistributeBlocks={handleDistributeBlocks}
            onAskAgentSolar={
              selectedBlock
                ? () => {
                    const totalH = blockTotalHeight(selectedBlock);
                    openAgentDrawerWithPrompt(
                      `核算体块「${selectedBlock.label}」（id=${selectedBlock.id}，总高 ${totalH}m，北纬 ${latitude}°）的冬至日照影长与南北向退距参考`,
                      { autoRun: true },
                    );
                  }
                : undefined
            }
            onAskAgentForm={
              selectedBlock
                ? () => {
                    const roof = normalizeRoof(selectedBlock.roof);
                    const rot = normalizeRotDeg(selectedBlock.rotDeg);
                    openAgentDrawerWithPrompt(
                      `调整体块「${selectedBlock.label}」（id=${selectedBlock.id}，当前 ${selectedBlock.mW}×${selectedBlock.mD}m、${selectedBlock.layers}层、层高 ${selectedBlock.floorH}m、旋转 ${rot}°、${ROOF_TYPES[roof.type]}）：`,
                      { autoRun: false },
                    );
                  }
                : undefined
            }
            onAskAgentCheck={
              selectedBlock
                ? () => {
                    openAgentDrawerWithPrompt(
                      `核验体块方案（massingId=${massing.id}）及体块「${selectedBlock.label}」是否越界或触及红线退线限制`,
                      { autoRun: true },
                    );
                  }
                : undefined
            }
            onAskAgentFixCompliance={
              selectedBlock && compliance.byId[selectedBlock.id]?.status !== 'ok'
                ? () => {
                    const prompt = buildComplianceFixPrompt(
                      selectedBlock,
                      compliance.byId[selectedBlock.id],
                      massing.id,
                    );
                    if (prompt) openAgentDrawerWithPrompt(prompt, { autoRun: true, requiresWrite: true });
                  }
                : undefined
            }
            onExportModel={async (format) => {
              const handle = viewerRef.current;
              if (!handle) throw new Error('三维视口尚未加载完成，请稍后重试');
              return handle.exportModel(format, `massing-${massing.id}.${format}`);
            }}
            activePreset={activePreset}
            designNotes={designNotes}
            facadeEnabled={facadeEnabled}
            facadeStyle={facadeStyle}
            facadeSpacing={facadeSpacing}
            facadeDepth={facadeDepth}
            savingMeta={update.isPending}
            targets={designTargets}
            onSculptBlock={handleSculptBlock}
            onAddSkybridge={handleAddSkybridge}
            onApplyPreset={handleApplyPreset}
            onDesignNotesChange={setDesignNotes}
            onSaveFormMeta={saveFormMetaOnly}
            onAskAgentOptimizeTargets={
              designTargets.failCount > 0
                ? () => {
                    const issues = designTargets.items
                      .filter((i) => i.status === 'fail')
                      .map((i) => `${i.label}（当前 ${i.actual}，要求 ${i.target}，${i.detail}）`)
                      .join('；');
                    openAgentDrawerWithPrompt(
                      `体块方案「${massing.name}」(massingId=${massing.id}) 存在规划指标超标：${issues}。请在不破坏主要功能布局的前提下调整层数/体量使其达标。`,
                      { autoRun: true, requiresWrite: true },
                    );
                  }
                : undefined
            }
            onJumpToDeepen={onJumpToDeepen}
          />
        }
      />

      {update.data?.adjustments?.length ? (
        <Callout tone="warn" title={`后端夹紧了 ${update.data.adjustments.length} 处`}>
          {adjustmentText(update.data.adjustments)}
          {update.data.adjustments.length > 6 ? ` 等 ${update.data.adjustments.length} 处` : ''}。
        </Callout>
      ) : null}
      {update.error ? <ErrorNote error={update.error} /> : null}
      {massing.rules.tip ? <Callout tone="warn">{massing.rules.tip}</Callout> : null}
      {showTable ? <MassingBlockTable massing={massing} projectId={projectId} site={site} /> : null}
    </Pane>
  );
}

/** 多方案版本对比矩阵：当项目有 ≥2 版体块方案时横向对比 GFA/差值/FAR/最高高度/密度/合规，点击行即可切换 3D 视口。 */
function MassingSchemeCompareBar({
  massings,
  activeId,
  onSelectActive,
  site,
  project,
}: {
  massings: Massing[];
  activeId: number | null;
  onSelectActive: (id: number) => void;
  site: { boundary?: { x: number; y: number }[]; holes?: { x: number; y: number }[][] } | null;
  project: { site?: string | null; brief?: string | null; site_data?: Record<string, unknown> } | null;
}) {
  const rows = useMemo(() => {
    return massings.map((m) => {
      const siteW = Number(m.rules.site?.width) || 80;
      const siteD = Number(m.rules.site?.depth) || 60;
      const siteArea = Number(m.rules.site?.area) || siteW * siteD;
      const metrics = computeLiveMetrics(m.blocks, siteArea);
      const setbacks = resolveMassingSetbacks(project, siteW, siteD);
      const compliance = evaluateMassingCompliance(m.blocks, {
        siteW,
        siteD,
        siteBoundary: site?.boundary,
        siteHoles: site?.holes,
        setbacks,
      });
      return { massing: m, metrics, compliance };
    });
  }, [massings, site, project]);

  const baseGfa = rows[0]?.metrics.gfa ?? 0;

  const askAgentCompare = () => {
    const summary = rows
      .map(({ massing: m, metrics, compliance }, idx) => {
        const status =
          compliance.redlineCount > 0
            ? `越红线${compliance.redlineCount}块`
            : compliance.setbackCount > 0
              ? `超退线${compliance.setbackCount}块`
              : '合规';
        return `${idx + 1}. 「${m.name}」(id=${m.id}, r${m.revision ?? 1})：GFA ${metrics.gfa}㎡、FAR ${metrics.far}、最高 ${metrics.maxHeight}m、密度 ${Math.round(metrics.density * 100)}%、${m.blocks.length}块、${status}`;
      })
      .join('；');
    openAgentDrawerWithPrompt(
      `对比以下 ${rows.length} 版体块方案的指标与合规表现，给出优缺点与首选推荐：${summary}`,
      { autoRun: true },
    );
  };

  return (
    <Pane
      role="supporting"
      eyebrow="SCHEME MATRIX"
      title="方案指标对比"
      note={`共 ${rows.length} 版体块 · 点击任意行切换下方 3D 工作台 · 以最新版「${rows[0]?.massing.name ?? ''}」为 GFA 基准`}
      actions={
        <Button size="sm" variant="secondary" onClick={askAgentCompare}>
          <IconCompare size={12} />
          <span>✦ 让 Agent 对比方案</span>
        </Button>
      }
      bodyClassName="overflow-x-auto p-0"
    >
      <table className="w-full min-w-[620px] border-collapse text-left text-[11.5px]">
        <thead>
          <tr className="border-b border-line bg-surface-2/60 text-[10.5px] font-medium text-muted">
            <th className="px-3.5 py-2">方案版本</th>
            <th className="px-3 py-2 text-right">体块</th>
            <th className="px-3 py-2 text-right">GFA（较基准）</th>
            <th className="px-3 py-2 text-right">容积率</th>
            <th className="px-3 py-2 text-right">最高</th>
            <th className="px-3 py-2 text-right">密度</th>
            <th className="px-3.5 py-2 text-right">红线合规</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line/70">
          {rows.map(({ massing: m, metrics, compliance }, idx) => {
            const isActive = m.id === activeId;
            const isPreferred = Boolean(m.rules.formMeta?.preferred);
            const delta = Math.round((metrics.gfa - baseGfa) * 10) / 10;
            const deltaLabel =
              idx === 0
                ? '基准'
                : delta === 0
                  ? '±0'
                  : `${delta > 0 ? '+' : ''}${delta} ㎡`;
            const statusBadge =
              compliance.redlineCount > 0 ? (
                <span className="rounded bg-danger-soft px-1.5 py-0.5 text-[10.5px] font-medium text-danger">
                  越红线 {compliance.redlineCount}
                </span>
              ) : compliance.setbackCount > 0 ? (
                <span className="rounded bg-warning-soft px-1.5 py-0.5 text-[10.5px] font-medium text-warning">
                  超退线 {compliance.setbackCount}
                </span>
              ) : (
                <span className="rounded bg-success-soft px-1.5 py-0.5 text-[10.5px] font-medium text-success">
                  合规
                </span>
              );
            return (
              <tr
                key={m.id}
                onClick={() => onSelectActive(m.id)}
                className={`cursor-pointer transition-colors ${
                  isActive ? 'bg-accent-soft/30' : 'hover:bg-surface-2/40'
                }`}
              >
                <td className="px-3.5 py-2 font-medium text-ink">
                  <span className="inline-flex items-center gap-1.5">
                    {isActive ? (
                      <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
                    ) : null}
                    <span>{m.name}</span>
                    {isPreferred ? (
                      <span className="rounded bg-accent px-1 py-0.5 text-[9.5px] font-medium text-surface">
                        主推
                      </span>
                    ) : null}
                    <span className="num rounded bg-surface-2 px-1 py-0.5 text-[10px] font-normal text-muted">
                      r{m.revision ?? 1}
                    </span>
                  </span>
                </td>
                <td className="num px-3 py-2 text-right text-muted">{m.blocks.length}</td>
                <td className="num px-3 py-2 text-right text-ink">
                  <span>{metrics.gfa} ㎡</span>
                  <span
                    className={`ml-1.5 text-[10.5px] ${
                      idx === 0
                        ? 'text-faint'
                        : delta > 0
                          ? 'text-success'
                          : delta < 0
                            ? 'text-warning'
                            : 'text-faint'
                    }`}
                  >
                    {deltaLabel}
                  </span>
                </td>
                <td className="num px-3 py-2 text-right text-ink">{metrics.far}</td>
                <td className="num px-3 py-2 text-right text-ink">{metrics.maxHeight} m</td>
                <td className="num px-3 py-2 text-right text-muted">
                  {Math.round(metrics.density * 100)}%
                </td>
                <td className="px-3.5 py-2 text-right">{statusBadge}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Pane>
  );
}

export function MassingStage({ projectId }: { projectId: number }) {
  const { notify } = useWorkspaceUi();
  const massings = useMassings(projectId);
  const zonings = useZonings(projectId);
  const site = useSite(projectId);
  const project = useProject(projectId);
  const overview = useOverview(projectId);
  const create = useCreateMassing(projectId);
  const createZoning = useCreateZoning(projectId);
  const duplicate = useDuplicateMassing(projectId);
  const remove = useDeleteMassing(projectId);
  const [zoningId, setZoningId] = useState<string>('');
  const [activeMassingId, setActiveMassingId] = useState<number | null>(null);
  const [showInfo, setShowInfo] = useState(false);
  const [syncingPipeline, setSyncingPipeline] = useState(false);
  const { askConfirm, dialog } = useConfirmDialog();

  const massingList = massings.data ?? [];
  const activeMassing = useMemo(() => {
    if (!massingList.length) return null;
    if (activeMassingId !== null) {
      const hit = massingList.find((m) => m.id === activeMassingId);
      if (hit) return hit;
    }
    // 默认优先展示标记为「主推」的草模，否则展示最新一版
    return massingList.find((m) => m.rules.formMeta?.preferred) ?? massingList[0] ?? null;
  }, [massingList, activeMassingId]);

  const siteAreaRounded = site.data ? Math.round(site.data.area) : null;
  const massingSiteArea = activeMassing ? Number(activeMassing.rules.site?.area) : Number.NaN;
  const massingAreaRounded = Number.isFinite(massingSiteArea) ? Math.round(massingSiteArea) : null;
  const areaKnown = siteAreaRounded !== null && massingAreaRounded !== null;
  const areaMatch = areaKnown && siteAreaRounded === massingAreaRounded;
  const areaMismatch = areaKnown && siteAreaRounded !== massingAreaRounded;

  const topSiteW =
    Number(activeMassing?.rules.site?.width) || Number(project.data?.site_data?.width) || 80;
  const topSiteD =
    Number(activeMassing?.rules.site?.depth) || Number(project.data?.site_data?.depth) || 60;
  const topSetbacks = useMemo(
    () => resolveMassingSetbacks(project.data ?? null, topSiteW, topSiteD),
    [project.data, topSiteW, topSiteD],
  );

  const staleMassing = overview.data?.stale?.massing;
  const staleZoning = overview.data?.stale?.zoning;

  const blocksOutside = activeMassing
    ? activeMassing.blocks.filter((b) => blockOutsideSite(b, site.data ?? null)).length
    : 0;

  const generate = () => {
    create.mutate(
      { zoning_id: zoningId ? Number(zoningId) : null },
      {
        onSuccess: (created) => {
          setActiveMassingId(created.id);
          notify({ tone: 'ok', title: '已生成一版新体块' });
        },
      },
    );
  };

  const generateFromLatestZoning = () => {
    create.mutate(
      { zoning_id: null },
      {
        onSuccess: (created) => {
          setActiveMassingId(created.id);
          notify({ tone: 'ok', title: '已按最新分区生成体块' });
        },
      },
    );
  };

  const batchLiftZonings = async () => {
    const candidates = (zonings.data ?? []).slice(0, 3);
    if (!candidates.length) return;
    setSyncingPipeline(true);
    let createdCount = 0;
    let lastCreatedId: number | null = null;
    try {
      for (const z of candidates) {
        const res = await create.mutateAsync({ zoning_id: z.id });
        createdCount += 1;
        lastCreatedId = res.id;
      }
      if (lastCreatedId !== null) setActiveMassingId(lastCreatedId);
      notify({ tone: 'ok', title: `已按 ${createdCount} 版分区批量抬起体块，可在对比矩阵一键切换` });
    } catch {
      // 错误由 create.error 展示
    } finally {
      setSyncingPipeline(false);
    }
  };

  const syncZoningAndGenerateMassing = async () => {
    setSyncingPipeline(true);
    try {
      const baseSiteData = { ...(project.data?.site_data ?? {}) } as Record<string, unknown>;
      if (site.data && site.data.boundary.length >= 3) {
        delete baseSiteData.width;
        delete baseSiteData.depth;
        delete baseSiteData.area;
      }
      const nextZoning = await createZoning.mutateAsync({
        brief: project.data?.brief ?? '',
        site: project.data?.site ?? '',
        site_data: baseSiteData,
        name: '',
      });
      const created = await create.mutateAsync({ zoning_id: nextZoning.id });
      setActiveMassingId(created.id);
      notify({ tone: 'ok', title: '已同步最新分区并生成体块' });
    } catch {
      // 错误由 createZoning.error / create.error 原样展示
    } finally {
      setSyncingPipeline(false);
    }
  };

  const jumpToDeepen = () => navigate({ name: 'project', projectId, stage: 'deepen' });

  const busyGenerating = create.isPending || createZoning.isPending || syncingPipeline;

  return (
    <div className="grid w-full min-w-0 gap-2.5 [&>*]:min-w-0">
      <div className="grid gap-1.5 rounded-xl border border-line bg-surface px-3 py-1.5 shadow-card">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="shrink-0 text-[11px] font-medium text-muted">来源分区</span>
            <div className="w-[156px] shrink-0">
              <Select
                aria-label="来源分区"
                value={zoningId}
                onChange={(e) => setZoningId((e.target as HTMLSelectElement).value)}
                options={[
                  { value: '', label: '（最新一版）' },
                  ...(zonings.data ?? []).map((z) => ({ value: String(z.id), label: z.name })),
                ]}
              />
            </div>
            <Button variant="primary" size="sm" onClick={generate} disabled={busyGenerating}>
              {create.isPending ? '生成中…' : '生成体块'}
            </Button>
            {(zonings.data?.length ?? 0) >= 2 ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void batchLiftZonings()}
                disabled={busyGenerating}
              >
                批量抬 {Math.min(3, zonings.data?.length ?? 0)} 版
              </Button>
            ) : null}
          </div>

          {massingList.length >= 2 ? (
            <div className="flex flex-wrap items-center gap-1 border-l border-line pl-2">
              {massingList.map((m) => {
                const selected = activeMassing?.id === m.id;
                const preferred = Boolean(m.rules.formMeta?.preferred);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setActiveMassingId(m.id)}
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                      selected
                        ? 'border-accent bg-accent text-surface shadow-sm'
                        : 'border-line bg-surface-2/60 text-ink hover:border-accent/45 hover:bg-accent-soft/40'
                    }`}
                  >
                    {preferred ? <span>★</span> : null}
                    <span className="max-w-[120px] truncate">{m.name}</span>
                    <span className={`num text-[9.5px] ${selected ? 'text-surface/80' : 'text-muted'}`}>
                      {Math.round(m.total_floor_area)}㎡
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] sm:ml-auto">
            {site.data ? (
              <>
                {blocksOutside ? (
                  <span className="rounded bg-warning-soft px-1.5 py-0.5 text-warning">
                    {blocksOutside} 块越界
                  </span>
                ) : null}
                {areaMismatch ? (
                  <span className="rounded bg-warning-soft px-1.5 py-0.5 text-warning">
                    场地 {siteAreaRounded} ㎡ ≠ 体块 {massingAreaRounded} ㎡
                  </span>
                ) : null}
              </>
            ) : null}
            {topSetbacks ? (
              <span className="rounded bg-surface-2 px-1.5 py-0.5 text-muted">
                退线 N{topSetbacks.north} S{topSetbacks.south} E{topSetbacks.east} W{topSetbacks.west} m
              </span>
            ) : null}
            {activeMassing ? (
              <Button size="sm" variant="secondary" onClick={jumpToDeepen}>
                进入深化 →
              </Button>
            ) : null}
            <button
              type="button"
              onClick={() => setShowInfo((v) => !v)}
              aria-label="说明"
              aria-expanded={showInfo}
              title="查看体块阶段说明"
              className="grid h-6 w-6 place-items-center rounded-full border border-line bg-surface-2 text-[11px] font-semibold text-muted transition-colors hover:border-line-strong hover:text-ink"
            >
              ?
            </button>
          </div>
        </div>

        {showInfo ? (
          <div className="border-t border-line pt-1.5 text-[11px] leading-relaxed text-muted">
            {site.data ? (
              <span className="mr-2 font-medium text-ink">
                场地 {site.data.area} ㎡ · {site.data.boundary.length} 点{areaMatch ? '（面积一致）' : ''}。
              </span>
            ) : null}
            把分区抬成米制体块后，可在右侧「形体草模」面板做切角、L 形凹口、圆角/椭圆异形、错层 +1.8m、首层挑高、底层架空、顶部悬挑、空中连廊与整案原型推敲，并核查前序限高/容积率/第 4 阶段决策单；保存后可直接流转至深化阶段。
          </div>
        ) : null}
        {createZoning.error ? <ErrorNote error={createZoning.error} /> : null}
        {create.error ? <ErrorNote error={create.error} /> : null}
        {duplicate.error ? <ErrorNote error={duplicate.error} /> : null}
      </div>

      {staleMassing && massingList.length > 0 ? (
        <Callout tone="warn" title="上游设计条件已更新，当前体块可能已过期">
          <span>{staleMassing.reasons.join('；')}</span>
          <span className="ml-2 inline-flex flex-wrap items-center gap-2 align-middle">
            {staleZoning ? (
              <Button
                size="sm"
                variant="primary"
                onClick={() => void syncZoningAndGenerateMassing()}
                disabled={busyGenerating}
              >
                {syncingPipeline ? '同步中…' : '先同步分区再生成体块'}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant={staleZoning ? 'secondary' : 'primary'}
              onClick={generateFromLatestZoning}
              disabled={busyGenerating}
            >
              {create.isPending && !syncingPipeline ? '生成中…' : '按最新分区重新生成'}
            </Button>
          </span>
        </Callout>
      ) : null}

      {massingList.length >= 2 ? (
        <MassingSchemeCompareBar
          massings={massingList}
          activeId={activeMassing?.id ?? null}
          onSelectActive={setActiveMassingId}
          site={site.data ?? null}
          project={project.data ?? null}
        />
      ) : null}

      {massings.isPending ? (
        <p className="py-8 text-center text-sm text-faint">读取中…</p>
      ) : massings.error ? (
        <ErrorNote error={massings.error} />
      ) : !activeMassing ? (
        <Pane role="supporting">
          <Empty>
            {(zonings.data?.length ?? 0) === 0 ? (
              <>
                <p>还没有体块，当前也没有功能分区。</p>
                <p className="mt-1 text-[11px] text-muted">
                  可以直接一键按任务书与场地条件生成分区并抬成 3D 体块，生成后即可推拉塑形与导出。
                </p>
                <div className="mt-3 flex justify-center">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => void syncZoningAndGenerateMassing()}
                    disabled={busyGenerating}
                  >
                    {syncingPipeline ? '生成中…' : '一键生成分区并抬体块'}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p>还没有体块。已有 {zonings.data?.length ?? 0} 版分区可直接抬成 3D 体块。</p>
                <p className="mt-1 text-[11px] text-muted">
                  生成后可以直接在 3D 中推拉塑形、核验红线退线，并导出 OBJ / DXF / IFC。
                </p>
                <div className="mt-3 flex justify-center">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={generateFromLatestZoning}
                    disabled={busyGenerating}
                  >
                    {create.isPending ? '生成中…' : '立即由最新分区生成体块'}
                  </Button>
                </div>
              </>
            )}
          </Empty>
        </Pane>
      ) : (
        <MassingWorkbenchCard
          key={activeMassing.id}
          massing={activeMassing}
          projectId={projectId}
          index={0}
          site={site.data ?? null}
          project={project.data ?? null}
          duplicating={duplicate.isPending}
          onDuplicate={() => {
            duplicate.mutate(activeMassing.id, {
              onSuccess: (copy) => {
                setActiveMassingId(copy.id);
                notify({ tone: 'ok', title: `已复制草模分支「${copy.name}」` });
              },
            });
          }}
          onDelete={async () => {
            const ok = await askConfirm({
              title: '删除体块',
              message: `删除体块「${activeMassing.name}」？`,
              confirmLabel: '删除',
            });
            if (ok) {
              remove.mutate(activeMassing.id, {
                onSuccess: () => {
                  setActiveMassingId(null);
                },
              });
            }
          }}
          onJumpToDeepen={jumpToDeepen}
        />
      )}
      {remove.error ? <ErrorNote error={remove.error} /> : null}
      {dialog}
    </div>
  );
}

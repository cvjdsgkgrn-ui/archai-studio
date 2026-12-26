import {
  boundsOfPoints,
  parseSite,
  type SiteContextBuilding,
  type SiteEnvironment,
  type SiteFeature,
  type SiteLocation,
} from '@archai/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MetricStrip, Pane, SinglePaneLayout } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input, Label, Textarea } from '../../components/Field.js';
import { IconSparkles, IconUpload } from '../../components/Icons.js';
import { useWorkspaceUi } from '../../components/Notifications.js';
import { openAgentDrawerWithPrompt } from '../../lib/agent-stage-prompts.js';
import { useCreateZoning, useProject, useSite, useUpdateProject } from '../../lib/queries.js';
import { navigate, projectPath } from '../../lib/router.js';
import {
  BRIEF_FORMATS,
  BRIEF_TEMPLATES,
  FORMAT_BY_ID,
  applyTemplateToSpec,
  computeBriefMetrics,
  createEmptyBriefSpec,
  detectBriefGaps,
  mergeSiteFeaturesToAdaptations,
  nextRoomId,
  normalizeBriefSpec,
  parseRequirementsText,
  syncChecklistFromSpec,
  synthesizeBriefText,
  type BriefConstraints,
  type BriefFormatId,
  type BriefSiteAdaptation,
  type BriefSpec,
  type BriefTemplate,
  type ParsedRequirementsResult,
  type SiteContinuityInput,
} from './brief/brief-spec.js';
import { BriefChecklistPanel } from './brief/BriefChecklistPanel.js';
import { BriefImportModal } from './brief/BriefImportModal.js';
import { BriefInnovationPanel } from './brief/BriefInnovationPanel.js';
import { BriefProgramEditor } from './brief/BriefProgramEditor.js';
import { BriefSiteContinuityPanel } from './brief/BriefSiteContinuityPanel.js';

const STREET_LABELS: Record<string, string> = {
  south: '南侧',
  north: '北侧',
  east: '东侧',
  west: '西侧',
};

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** 从基地描述与任务书中提取显式尺寸与临街方向（未命中时不凭空写入默认 80×60）。 */
function extractExplicitSiteFacts(site: string, brief: string) {
  const text = `${site}\n${brief}`;
  const hasExplicitDims =
    /(\d+(?:\.\d+)?)\s*(?:m|米)?\s*[×xX*]\s*(\d+(?:\.\d+)?)\s*(?:m|米)?/.test(text) ||
    /(\d+(?:\.\d+)?)\s*(?:㎡|m²|m2|平方米|平米)/i.test(text);
  const hasExplicitStreet = /临街|主干道|街道|街角|路口/.test(text);
  const parsed = parseSite({ site, brief });
  return { hasExplicitDims, hasExplicitStreet, parsed };
}

/** 任务书：设计要求总控台（多业态结合 + 常见/城市更新模板 + 文本导入拆解 + 场地保留/改造承接 + 房间清单）。 */
export function BriefStage({ projectId }: { projectId: number }) {
  const { notify } = useWorkspaceUi();
  const project = useProject(projectId);
  const siteQuery = useSite(projectId);
  const update = useUpdateProject();
  const createZoning = useCreateZoning(projectId);

  const [name, setName] = useState('');
  const [brief, setBrief] = useState('');
  const [site, setSite] = useState('');
  const [spec, setSpec] = useState<BriefSpec>(createEmptyBriefSpec);
  const [dirty, setDirty] = useState(false);
  const [generatingZoning, setGeneratingZoning] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [showTemplates, setShowTemplates] = useState(true);

  // 首次加载与切换项目时灌入当前值；用户改过就不覆盖（避免打字被后台刷新冲掉）
  useEffect(() => {
    if (!project.data || dirty) return;
    setName(project.data.name ?? '');
    setBrief(project.data.brief ?? '');
    setSite(project.data.site ?? '');
    const savedSpec = normalizeBriefSpec(
      (project.data.site_data as Record<string, unknown> | undefined)?.briefSpec,
    );
    setSpec(savedSpec);
  }, [project.data, dirty]);

  const siteData = (project.data?.site_data ?? {}) as Record<string, unknown> & {
    width?: number;
    depth?: number;
    street?: string;
    setbacks?: { north?: number; south?: number; east?: number; west?: number };
    location?: SiteLocation;
    features?: SiteFeature[];
    contextBuildings?: SiteContextBuilding[];
    environment?: SiteEnvironment;
  };

  const siteFeatures = useMemo(
    () => (Array.isArray(siteData.features) ? siteData.features : undefined),
    [siteData.features],
  );
  const siteContinuity = useMemo<SiteContinuityInput>(
    () => ({
      area: siteQuery.data?.area,
      location:
        siteData.location && typeof siteData.location === 'object' ? siteData.location : null,
      features: siteFeatures,
      contextBuildings: Array.isArray(siteData.contextBuildings)
        ? siteData.contextBuildings
        : undefined,
      environment:
        siteData.environment && typeof siteData.environment === 'object'
          ? siteData.environment
          : null,
    }),
    [
      siteQuery.data?.area,
      siteData.location,
      siteFeatures,
      siteData.contextBuildings,
      siteData.environment,
    ],
  );

  // 自动承接第 1 阶段场地的保留物/可改造物列表（不覆盖用户已填策略）
  useEffect(() => {
    if (!siteFeatures || siteFeatures.length === 0) return;
    setSpec((prev) => {
      const merged = mergeSiteFeaturesToAdaptations(prev.siteAdaptations, siteFeatures);
      if (
        merged.length === prev.siteAdaptations.length &&
        merged.every(
          (item, idx) =>
            item.featureId === prev.siteAdaptations[idx]?.featureId &&
            item.featureLabel === prev.siteAdaptations[idx]?.featureLabel,
        )
      ) {
        return prev;
      }
      return { ...prev, siteAdaptations: merged };
    });
  }, [siteFeatures]);
  const { hasExplicitDims, hasExplicitStreet, parsed } = extractExplicitSiteFacts(site, brief);
  const displayWidth = hasExplicitDims ? parsed.width : siteData.width;
  const displayDepth = hasExplicitDims ? parsed.depth : siteData.depth;
  const rawStreet = hasExplicitStreet ? parsed.street : (siteData.street ?? '');
  const displayStreet = rawStreet ? (STREET_LABELS[rawStreet] ?? rawStreet) : '';

  const siteBounds = boundsOfPoints(siteQuery.data?.boundary ?? []);
  const siteNetArea = siteQuery.data?.area ?? 0;

  // 估算退线后可建面积（优先用场地外框与已保存的退线）
  const buildableArea = useMemo(() => {
    if (!siteBounds || siteBounds.width <= 0 || siteBounds.height <= 0) return null;
    const sb = siteData.setbacks;
    if (!sb) return siteNetArea > 0 ? siteNetArea : null;
    const w = Math.max(0, siteBounds.width - (Number(sb.west) || 0) - (Number(sb.east) || 0));
    const h = Math.max(0, siteBounds.height - (Number(sb.north) || 0) - (Number(sb.south) || 0));
    return Math.round(w * h * 10) / 10;
  }, [siteBounds, siteData.setbacks, siteNetArea]);

  const metrics = useMemo(
    () => computeBriefMetrics(spec, siteNetArea, buildableArea),
    [spec, siteNetArea, buildableArea],
  );

  const detectedGaps = useMemo(
    () =>
      detectBriefGaps(spec, {
        hasSiteBoundary: Boolean(siteQuery.data && siteQuery.data.boundary.length >= 3),
        hasStreet: Boolean(displayStreet),
      }),
    [spec, siteQuery.data, displayStreet],
  );

  const updateSpec = (updater: (prev: BriefSpec) => BriefSpec, syncText = false) => {
    setSpec((prev) => {
      const next = updater(prev);
      if (syncText) {
        setBrief(synthesizeBriefText(next, name));
      }
      return next;
    });
    setDirty(true);
  };

  const toggleFormat = (id: BriefFormatId) => {
    updateSpec((prev) => {
      const exists = prev.formats.includes(id);
      return {
        ...prev,
        formats: exists ? prev.formats.filter((f) => f !== id) : [...prev.formats, id],
      };
    });
  };

  const handleApplyTemplate = (template: BriefTemplate, mode: 'replace' | 'merge') => {
    updateSpec((prev) => applyTemplateToSpec(prev, template, mode), true);
    notify({
      tone: 'ok',
      title:
        mode === 'merge'
          ? `已叠加「${template.name}」业态并同步到任务书`
          : `已套用「${template.name}」模板并生成初始房间清单`,
    });
  };

  const handleExpandRoughIntent = () => {
    const rough = spec.intentSummary.trim();
    if (!rough) {
      notify({ tone: 'warn', title: '请先写一句大概的设计想法（例如：老厂房改造+书店咖啡+小剧场）' });
      return;
    }
    const res = parseRequirementsText(rough);
    updateSpec((prev) => {
      const mergedRooms =
        prev.rooms.length === 0
          ? res.rooms
          : [
              ...prev.rooms,
              ...res.rooms.filter(
                (nr) => !prev.rooms.some((er) => er.name.trim() === nr.name.trim()),
              ),
            ];
      return {
        ...prev,
        formats: Array.from(new Set([...prev.formats, ...res.formats])),
        rooms: mergedRooms,
        constraints: {
          ...prev.constraints,
          ...(res.constraints.targetGfa ? { targetGfa: res.constraints.targetGfa } : {}),
          ...(res.constraints.maxFar ? { maxFar: res.constraints.maxFar } : {}),
          ...(res.constraints.maxCoverage ? { maxCoverage: res.constraints.maxCoverage } : {}),
          ...(res.constraints.maxHeight ? { maxHeight: res.constraints.maxHeight } : {}),
          ...(res.constraints.basementFloors ? { basementFloors: res.constraints.basementFloors } : {}),
        },
      };
    }, true);
    notify({
      tone: 'ok',
      title:
        res.rooms.length > 0
          ? `已按大概想法拆出 ${res.rooms.length} 项初始空间，可继续在清单里细化`
          : '已记录设计定位，可点击下方业态模板快速补充房间',
    });
  };

  const handleApplyImport = (
    res: ParsedRequirementsResult,
    rawText: string,
    mode: 'replace' | 'merge',
  ) => {
    updateSpec((prev) => {
      const nextRooms =
        mode === 'replace'
          ? res.rooms
          : [
              ...prev.rooms,
              ...res.rooms.filter(
                (nr) => !prev.rooms.some((er) => er.name.trim() === nr.name.trim()),
              ),
            ];
      const nextFormats =
        mode === 'replace'
          ? res.formats
          : Array.from(new Set([...prev.formats, ...res.formats]));
      const next: BriefSpec = {
        ...prev,
        intentSummary:
          mode === 'replace'
            ? res.intentSummary
            : prev.intentSummary.trim()
              ? `${prev.intentSummary.trim()}；${res.intentSummary}`.slice(0, 600)
              : res.intentSummary,
        formats: nextFormats,
        rooms: nextRooms,
        constraints: {
          ...prev.constraints,
          ...(res.constraints.targetGfa ? { targetGfa: res.constraints.targetGfa } : {}),
          ...(res.constraints.maxFar ? { maxFar: res.constraints.maxFar } : {}),
          ...(res.constraints.maxCoverage ? { maxCoverage: res.constraints.maxCoverage } : {}),
          ...(res.constraints.maxHeight ? { maxHeight: res.constraints.maxHeight } : {}),
          ...(res.constraints.basementFloors ? { basementFloors: res.constraints.basementFloors } : {}),
        },
      };
      // 若解析出了房间，则用结构化合成正文；否则直接保留原始粘贴文本
      setBrief(
        next.rooms.length > 0
          ? synthesizeBriefText(next, name)
          : mode === 'replace'
            ? rawText
            : [brief.trim(), rawText.trim()].filter(Boolean).join('\n'),
      );
      return next;
    }, false);
    notify({
      tone: 'ok',
      title: `已导入设计要求（识别 ${res.formats.length} 类业态 / ${res.rooms.length} 项空间）`,
    });
  };

  const handleExtractFromBriefText = () => {
    const res = parseRequirementsText(brief);
    if (res.rooms.length === 0 && res.formats.length === 0) {
      notify({ tone: 'warn', title: '正文中未识别到房间面积或业态关键词' });
      return;
    }
    updateSpec((prev) => ({
      ...prev,
      formats: Array.from(new Set([...prev.formats, ...res.formats])),
      rooms: res.rooms.length > 0 ? res.rooms : prev.rooms,
      constraints: {
        ...prev.constraints,
        ...(res.constraints.targetGfa ? { targetGfa: res.constraints.targetGfa } : {}),
        ...(res.constraints.maxFar ? { maxFar: res.constraints.maxFar } : {}),
        ...(res.constraints.maxCoverage ? { maxCoverage: res.constraints.maxCoverage } : {}),
        ...(res.constraints.maxHeight ? { maxHeight: res.constraints.maxHeight } : {}),
        ...(res.constraints.basementFloors ? { basementFloors: res.constraints.basementFloors } : {}),
      },
    }));
    notify({ tone: 'ok', title: `已从正文提取 ${res.rooms.length} 项房间到结构化清单` });
  };

  const handleSyncSpecToBrief = () => {
    setBrief(synthesizeBriefText(spec, name));
    setDirty(true);
    notify({ tone: 'ok', title: '已将结构化房间清单与存量策略同步到任务书正文' });
  };

  const handleCreateRoomFromAdaptation = (item: BriefSiteAdaptation) => {
    const isPreservedPlaza =
      item.featureKind === 'preserved' &&
      (item.strategy === 'preserve_landmark' || item.strategy === 'courtyard_anchor');
    const roomName = isPreservedPlaza
      ? `${item.featureLabel}记忆广场`
      : `${item.featureLabel}活化空间`;
    updateSpec((prev) => {
      if (prev.rooms.some((r) => r.linkedFeatureId === item.featureId)) {
        return prev;
      }
      return {
        ...prev,
        formats: Array.from(new Set<BriefFormatId>([...prev.formats, item.targetFormat, 'renewal'])),
        rooms: [
          ...prev.rooms,
          {
            id: nextRoomId('adapt'),
            name: roomName.slice(0, 32),
            format: item.targetFormat,
            kind: isPreservedPlaza ? 'plaza' : 'volume',
            count: 1,
            unitArea: isPreservedPlaza ? 220 : 260,
            floors: isPreservedPlaza ? 0 : 1,
            note: item.note || `承接场地${item.featureKind === 'preserved' ? '保留物' : '可改造物'}`,
            linkedFeatureId: item.featureId,
          },
        ],
      };
    }, true);
    notify({ tone: 'ok', title: `已将「${item.featureLabel}」转入功能清单并同步正文` });
  };

  const handleSyncSiteSummary = (summaryText: string) => {
    setSite((prev) => {
      const clean = prev.trim();
      if (clean.includes(summaryText)) return clean;
      return clean ? `${clean}\n${summaryText}` : summaryText;
    });
    setDirty(true);
    notify({ tone: 'ok', title: '已将第 1 阶段场地要点同步至基地描述' });
  };

  const updateConstraint = (key: keyof BriefConstraints, raw: string) => {
    const num = Number(raw);
    const val = raw.trim() && Number.isFinite(num) && num > 0 ? num : null;
    updateSpec((prev) => ({
      ...prev,
      constraints: { ...prev.constraints, [key]: val },
    }));
  };

  const handleToggleEffect = (id: string) => {
    updateSpec((prev) => {
      const exists = prev.desiredEffects.includes(id);
      return {
        ...prev,
        desiredEffects: exists
          ? prev.desiredEffects.filter((e) => e !== id)
          : [...prev.desiredEffects, id],
      };
    });
  };

  const handleSyncChecklist = () => {
    const before = spec.checklist.length;
    const next = syncChecklistFromSpec(spec, metrics.warnings);
    const added = next.length - before;
    updateSpec((prev) => ({ ...prev, checklist: syncChecklistFromSpec(prev, metrics.warnings) }));
    notify({
      tone: added > 0 ? 'ok' : 'info',
      title:
        added > 0
          ? `已从当前任务书新增 ${added} 条可打钩待办`
          : '待办表已与当前任务书保持同步（暂无新增项）',
    });
  };

  const buildSavePatch = () => {
    const patch: {
      name: string;
      brief: string;
      site: string;
      site_data?: Record<string, unknown>;
    } = { name, brief, site };
    const nextSiteData: Record<string, unknown> = {};
    if (hasExplicitDims) {
      nextSiteData.width = parsed.width;
      nextSiteData.depth = parsed.depth;
      nextSiteData.area = parsed.area;
    }
    if (hasExplicitStreet) {
      nextSiteData.street = parsed.street;
    }
    const hasStructuredSpec =
      Boolean(spec.intentSummary.trim()) ||
      spec.formats.length > 0 ||
      spec.rooms.length > 0 ||
      spec.siteAdaptations.length > 0 ||
      Boolean(spec.detailNotes.trim()) ||
      spec.supplements.length > 0 ||
      spec.desiredEffects.length > 0 ||
      spec.customInnovations.length > 0 ||
      spec.checklist.length > 0 ||
      Object.values(spec.constraints).some((v) => v !== null);
    if (hasStructuredSpec) {
      nextSiteData.briefSpec = spec;
    }
    if (Object.keys(nextSiteData).length > 0) {
      patch.site_data = nextSiteData;
    }
    return patch;
  };

  const save = () => {
    const patch = buildSavePatch();
    update.mutate(
      { id: projectId, patch },
      {
        onSuccess: () => {
          setDirty(false);
          notify({ tone: 'ok', title: '任务书已保存' });
        },
      },
    );
  };

  const askAgentBudget = () => {
    const fmtSummary =
      spec.formats.length > 0
        ? `当前业态组合：${spec.formats.map((f) => FORMAT_BY_ID[f]?.label ?? f).join(' + ')}；`
        : '';
    const adaptSummary =
      spec.siteAdaptations.length > 0
        ? `场地含 ${spec.siteAdaptations.length} 处保留/可改造物；`
        : '';
    openAgentDrawerWithPrompt(
      `核对当前项目任务书面积预算与场地指标是否匹配（${siteNetArea > 0 ? `第 1 阶段净用地 ${Math.round(siteNetArea)}㎡，` : ''}${fmtSummary}${adaptSummary}请核对总建面需求、房间数量与多业态功能配比，指出明显缺项并给出分区建议）`,
      { autoRun: true },
    );
  };

  const saveAndGenerateZoning = async () => {
    setGeneratingZoning(true);
    try {
      const patch = buildSavePatch();
      if (dirty) {
        await update.mutateAsync({ id: projectId, patch });
        setDirty(false);
      }
      const baseSiteData = { ...(patch.site_data ?? siteData) } as Record<string, unknown>;
      if (siteQuery.data && siteQuery.data.boundary.length >= 3) {
        delete baseSiteData.width;
        delete baseSiteData.depth;
        delete baseSiteData.area;
      }
      await createZoning.mutateAsync({ brief, site, site_data: baseSiteData, name: '' });
      notify({ tone: 'ok', title: '已按最新任务书生成分区' });
      navigate({ name: 'project', projectId, stage: 'zoning' });
    } catch {
      // 错误由 update.error / createZoning.error 原样展示
    } finally {
      setGeneratingZoning(false);
    }
  };

  const saveRef = useRef({ save, dirty, saving: update.isPending });
  saveRef.current = { save, dirty, saving: update.isPending };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        const cur = saveRef.current;
        if (cur.dirty && !cur.saving) {
          e.preventDefault();
          cur.save();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <SinglePaneLayout>
      {/* 01 · 快速起草、多业态组合与常见/城市更新模板 */}
      <Pane
        role="primary"
        eyebrow="01 · 快速起草与多业态组合"
        title="设计要求导入、先提大概想法与复合业态叠加"
        note="可以先写一句大概想法或粘贴甲方要求生成初始框架，也可以自由叠加多个业态模板（支持城市更新）再逐步细化"
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="primary" onClick={() => setImportOpen(true)}>
              <IconUpload size={13} />
              <span>导入 / 粘贴设计要求</span>
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setShowTemplates((v) => !v)}>
              {showTemplates ? '收起模板库' : '展开模板库'}
            </Button>
          </div>
        }
        bodyClassName="grid gap-3.5 p-4"
      >
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
          <Input
            aria-label="大概设计想法"
            placeholder="先提一个大概要求（后面再完善）：例如「老厂房城市更新，结合书店咖啡、文创办公和 8 间民宿」"
            value={spec.intentSummary}
            maxLength={600}
            onChange={(e) =>
              updateSpec((prev) => ({ ...prev, intentSummary: e.target.value }))
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleExpandRoughIntent();
            }}
          />
          <Button size="sm" variant="secondary" onClick={handleExpandRoughIntent}>
            <IconSparkles size={13} />
            <span>生成初始房间草案</span>
          </Button>
        </div>

        {/* 多业态标签自由勾选 */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-muted">复合业态勾选：</span>
          {BRIEF_FORMATS.map((fmt) => {
            const active = spec.formats.includes(fmt.id);
            return (
              <button
                key={fmt.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleFormat(fmt.id)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 transition-colors ${
                  active
                    ? 'border-accent bg-accent-soft font-medium text-accent-strong'
                    : 'border-line bg-surface-2 text-muted hover:border-line-strong hover:text-ink'
                }`}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: fmt.color }} />
                <span>{fmt.label}</span>
              </button>
            );
          })}
        </div>

        {/* 常见模板 & 城市更新模板库（支持套用或叠加多业态） */}
        {showTemplates ? (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {BRIEF_TEMPLATES.map((tpl) => {
              const fmtColor = FORMAT_BY_ID[tpl.format]?.color ?? '#64748b';
              return (
                <div
                  key={tpl.id}
                  className="flex flex-col justify-between gap-2 rounded-lg border border-line bg-surface-2/50 p-2.5"
                >
                  <div className="grid gap-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-[12px] font-semibold text-ink">
                        {tpl.name}
                      </span>
                      <span
                        className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium text-surface"
                        style={{ backgroundColor: fmtColor }}
                      >
                        {tpl.tag}
                      </span>
                    </div>
                    <p className="line-clamp-2 text-[10.5px] leading-relaxed text-muted">
                      {tpl.summary}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-1.5 border-t border-line/70 pt-2">
                    <span className="num text-[10px] text-faint">{tpl.rooms.length} 项典型空间</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleApplyTemplate(tpl, 'replace')}
                        className="rounded border border-line bg-surface px-2 py-0.5 text-[10.5px] text-ink hover:border-accent"
                      >
                        套用
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyTemplate(tpl, 'merge')}
                        className="rounded border border-accent/40 bg-accent-soft px-2 py-0.5 text-[10.5px] font-medium text-accent-strong hover:bg-accent hover:text-surface"
                      >
                        +叠加业态
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </Pane>

      {/* 02 · 结构化功能房间清单与规划控制指标 */}
      <Pane
        role="primary"
        eyebrow="02 · 房间清单与指标校核"
        title="多业态功能房间表（数量 · 面积 · 层数）"
        note="按房间数量与单间面积清晰拆解需求，实时对照第 1 阶段场地净面积校核容积率与基底，可一键同步回任务书正文"
        bodyClassName="grid gap-4 p-4"
      >
        <BriefProgramEditor
          rooms={spec.rooms}
          activeFormats={spec.formats}
          metrics={metrics}
          onChangeRooms={(rooms) => updateSpec((prev) => ({ ...prev, rooms }))}
          onSyncToText={handleSyncSpecToBrief}
          onExtractFromText={handleExtractFromBriefText}
        />

        {/* 可选规划控制指标 */}
        <div className="grid gap-2 rounded-lg border border-line bg-surface-2/40 p-3">
          <div className="text-[11px] font-medium text-muted">
            规划控制参考指标（选填，留空不限制）
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <div>
              <Label htmlFor="brief-target-gfa">目标总建面(㎡)</Label>
              <Input
                id="brief-target-gfa"
                type="number"
                min={0}
                placeholder="如 2800"
                value={spec.constraints.targetGfa ?? ''}
                onChange={(e) => updateConstraint('targetGfa', e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="brief-max-far">容积率上限</Label>
              <Input
                id="brief-max-far"
                type="number"
                step="0.1"
                min={0}
                placeholder="如 1.5"
                value={spec.constraints.maxFar ?? ''}
                onChange={(e) => updateConstraint('maxFar', e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="brief-max-cov">建筑密度(%)</Label>
              <Input
                id="brief-max-cov"
                type="number"
                min={0}
                max={100}
                placeholder="如 45"
                value={spec.constraints.maxCoverage ?? ''}
                onChange={(e) => updateConstraint('maxCoverage', e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="brief-max-h">建筑限高(m)</Label>
              <Input
                id="brief-max-h"
                type="number"
                min={0}
                placeholder="如 18"
                value={spec.constraints.maxHeight ?? ''}
                onChange={(e) => updateConstraint('maxHeight', e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="brief-basement">地下层数</Label>
              <Input
                id="brief-basement"
                type="number"
                min={0}
                max={5}
                placeholder="如 1"
                value={spec.constraints.basementFloors ?? ''}
                onChange={(e) => updateConstraint('basementFloors', e.target.value)}
              />
            </div>
          </div>
        </div>
      </Pane>

      {/* 03 · 细节描述、待补充事项与自己想要的效果/创新可选项 */}
      <Pane
        role="primary"
        eyebrow="03 · 细节补充与创新效果"
        title="细节描述、待补充缺口与自己想要的效果"
        note="补充氛围、材料、声学、流线等细节与待确认项，勾选或自定义想做的创新亮点，后续一键汇入待办表"
        actions={
          <Button size="sm" variant="ghost" onClick={handleSyncSpecToBrief}>
            同步细节与创新到正文
          </Button>
        }
        bodyClassName="grid gap-4 p-4"
      >
        <BriefInnovationPanel
          detailNotes={spec.detailNotes}
          supplements={spec.supplements}
          detectedGaps={detectedGaps}
          desiredEffects={spec.desiredEffects}
          customInnovations={spec.customInnovations}
          onChangeDetailNotes={(detailNotes) =>
            updateSpec((prev) => ({ ...prev, detailNotes }))
          }
          onChangeSupplements={(supplements) =>
            updateSpec((prev) => ({ ...prev, supplements }))
          }
          onToggleEffect={handleToggleEffect}
          onChangeCustomInnovations={(customInnovations) =>
            updateSpec((prev) => ({ ...prev, customInnovations }))
          }
        />
      </Pane>

      {/* 04 · 逐条可打钩的待办清单（贯通后续阶段逐一落实） */}
      <Pane
        role="primary"
        eyebrow="04 · 设计待办表"
        title="逐条可打钩的落实清单"
        note="把待补充事项、创新想法、场地保留/改造策略与指标预警沉淀为逐行待办，在后续阶段一边推进一边打钩"
        bodyClassName="grid gap-3 p-4"
      >
        <BriefChecklistPanel
          items={spec.checklist}
          onChange={(checklist) => updateSpec((prev) => ({ ...prev, checklist }))}
          onSyncFromSpec={handleSyncChecklist}
        />
      </Pane>

      {/* 05 · 项目身份与任务书正文（下游分区/体块唯一文本出口） */}
      <Pane
        role="primary"
        eyebrow="05 · 任务书正文"
        title="项目身份与设计任务"
        note="写清项目名称、功能构成、面积需求与使用者；可由上方房间清单一键合成，也可直接手改（⌘S 保存）"
        bodyClassName="grid gap-4 p-4"
      >
        <div>
          <Label htmlFor="brief-project-name" hint="不超过 80 字">
            项目名称
          </Label>
          <Input
            id="brief-project-name"
            aria-label="项目名称"
            value={name}
            maxLength={80}
            onChange={(e) => {
              setName(e.target.value);
              setDirty(true);
            }}
          />
        </div>
        <div>
          <Label htmlFor="brief-content" hint="功能、面积与使用者 · ⌘S 快捷保存">
            设计任务
          </Label>
          <Textarea
            id="brief-content"
            rows={8}
            value={brief}
            placeholder="例：街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡、后台 180㎡。"
            onChange={(e) => {
              setBrief(e.target.value);
              setDirty(true);
            }}
          />
        </div>
      </Pane>

      {/* 06 · 基地对照与第 1 阶段场地保留物/可改造物承接 */}
      <Pane
        role="supporting"
        eyebrow="06 · 基地对照与存量承接"
        title="基地条件与场地联动"
        note="优先继承第 1 阶段场地多边形、保留物与可改造物；尺寸与临街方向作为退线和朝向参考"
        bodyClassName="grid gap-3.5 p-4"
      >
        <BriefSiteContinuityPanel
          continuity={siteContinuity}
          adaptations={spec.siteAdaptations}
          onChangeAdaptations={(siteAdaptations) =>
            updateSpec((prev) => ({ ...prev, siteAdaptations }))
          }
          onCreateRoomFromAdaptation={handleCreateRoomFromAdaptation}
          onSyncSiteSummary={handleSyncSiteSummary}
          siteStageHref={projectPath(projectId, 'site')}
        />

        <div>
          <Label htmlFor="brief-site-desc" hint="写清尺寸、朝向、临街与周边">
            基地描述
          </Label>
          <Textarea
            id="brief-site-desc"
            rows={3}
            value={site}
            placeholder="例：基地 60m×40m，南侧临街，西侧有河道"
            onChange={(e) => {
              setSite(e.target.value);
              setDirty(true);
            }}
          />
        </div>

        {siteBounds && siteBounds.width > 0 && siteBounds.height > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3.5 py-2.5 text-xs">
            <div className="text-muted">
              第 1 阶段场地外框{' '}
              <span className="num font-semibold text-ink">
                {round1(siteBounds.width)} × {round1(siteBounds.height)} m
              </span>
              {siteNetArea > 0 ? (
                <span className="num text-muted"> · 净用地 {Math.round(siteNetArea)} ㎡</span>
              ) : null}
            </div>
            <a href={projectPath(projectId, 'site')} className="font-medium text-accent hover:underline">
              调整场地边界 →
            </a>
          </div>
        ) : null}

        <MetricStrip
          columns={3}
          items={[
            {
              label: '描述解析宽度',
              value: displayWidth ? `${displayWidth} m` : '未解析',
              tone: displayWidth ? 'default' : 'muted',
            },
            {
              label: '描述解析进深',
              value: displayDepth ? `${displayDepth} m` : '未解析',
              tone: displayDepth ? 'default' : 'muted',
            },
            {
              label: '临街',
              value: displayStreet || '未解析',
              tone: displayStreet ? 'default' : 'muted',
            },
          ]}
        />

        <p className="text-[11px] leading-relaxed text-faint">
          分区与体块优先读取第 1 阶段「场地」多边形外框与净面积；这里解析出的宽深与临街方向作为退线和朝向参考（无场地多边形时兜底）。
        </p>
      </Pane>

      {update.error ? <ErrorNote error={update.error} /> : null}
      {createZoning.error ? <ErrorNote error={createZoning.error} /> : null}

      <Pane
        role="toolbar"
        bodyClassName="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="primary" onClick={save} disabled={!dirty || update.isPending || generatingZoning}>
            {update.isPending ? '保存中…' : '保存任务书'}
          </Button>
          <Button
            variant="secondary"
            onClick={askAgentBudget}
            disabled={generatingZoning}
          >
            让 Agent 核对预算
          </Button>
          <Button
            variant="secondary"
            onClick={() => void saveAndGenerateZoning()}
            disabled={update.isPending || createZoning.isPending || generatingZoning}
          >
            {generatingZoning ? '生成分区中…' : dirty ? '保存并生成分区 →' : '生成分区 →'}
          </Button>
          {dirty ? <span className="text-xs text-warning">有未保存的改动</span> : null}
          {!dirty && project.data ? <span className="text-xs text-faint">已保存</span> : null}
        </div>
        {!dirty && project.data ? (
          <a
            href={projectPath(projectId, 'cases')}
            className="text-xs font-medium text-ink hover:text-accent-strong"
          >
            下一步：案例 →
          </a>
        ) : null}
      </Pane>

      <BriefImportModal
        projectId={projectId}
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onApply={handleApplyImport}
      />
    </SinglePaneLayout>
  );
}

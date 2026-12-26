import { boundsOfPoints, parseSite } from '@archai/core';
import { useEffect, useRef, useState } from 'react';
import { MetricStrip, Pane, SinglePaneLayout } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input, Label, Textarea } from '../../components/Field.js';
import { useWorkspaceUi } from '../../components/Notifications.js';
import { openAgentDrawerWithPrompt } from '../../lib/agent-stage-prompts.js';
import { useCreateZoning, useProject, useSite, useUpdateProject } from '../../lib/queries.js';
import { navigate, projectPath } from '../../lib/router.js';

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

/** 任务书：项目名称、任务书正文、基地条件。改这三项都会动 updated_at，改正文还会留链记录。 */
export function BriefStage({ projectId }: { projectId: number }) {
  const { notify } = useWorkspaceUi();
  const project = useProject(projectId);
  const siteQuery = useSite(projectId);
  const update = useUpdateProject();
  const createZoning = useCreateZoning(projectId);

  const [name, setName] = useState('');
  const [brief, setBrief] = useState('');
  const [site, setSite] = useState('');
  const [dirty, setDirty] = useState(false);
  const [generatingZoning, setGeneratingZoning] = useState(false);

  // 首次加载与切换项目时灌入当前值；用户改过就不覆盖（避免打字被后台刷新冲掉）
  useEffect(() => {
    if (!project.data || dirty) return;
    setName(project.data.name ?? '');
    setBrief(project.data.brief ?? '');
    setSite(project.data.site ?? '');
  }, [project.data, dirty]);

  const siteData = (project.data?.site_data ?? {}) as Record<string, unknown> & {
    width?: number;
    depth?: number;
    street?: string;
  };
  const { hasExplicitDims, hasExplicitStreet, parsed } = extractExplicitSiteFacts(site, brief);
  const displayWidth = hasExplicitDims ? parsed.width : siteData.width;
  const displayDepth = hasExplicitDims ? parsed.depth : siteData.depth;
  const rawStreet = hasExplicitStreet ? parsed.street : (siteData.street ?? '');
  const displayStreet = rawStreet ? (STREET_LABELS[rawStreet] ?? rawStreet) : '';

  const siteBounds = boundsOfPoints(siteQuery.data?.boundary ?? []);
  const siteNetArea = siteQuery.data?.area ?? 0;

  const buildSavePatch = () => {
    const patch: {
      name: string;
      brief: string;
      site: string;
      site_data?: Record<string, unknown>;
    } = { name, brief, site };
    if (hasExplicitDims || hasExplicitStreet) {
      patch.site_data = {
        ...siteData,
        ...(hasExplicitDims ? { width: parsed.width, depth: parsed.depth, area: parsed.area } : {}),
        ...(hasExplicitStreet ? { street: parsed.street } : {}),
      };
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
    openAgentDrawerWithPrompt(
      `核对当前项目任务书面积预算与场地指标是否匹配（${siteNetArea > 0 ? `第 1 阶段净用地 ${Math.round(siteNetArea)}㎡，` : ''}请核对总建面需求、可建基底与功能配比并给出分区建议）`,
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
      <Pane
        role="primary"
        eyebrow="01 · 主输入区"
        title="项目身份与设计任务"
        note="写清项目名称、功能构成、面积需求与使用者，下游分区与体块都从这里读取关键词"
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
            rows={10}
            value={brief}
            placeholder="例：街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡、后台 180㎡。"
            onChange={(e) => {
              setBrief(e.target.value);
              setDirty(true);
            }}
          />
        </div>
      </Pane>

      <Pane
        role="supporting"
        eyebrow="02 · 基地对照"
        title="基地条件与场地联动"
        note="尺寸与退线会影响分区比例尺和体块位置；优先继承第 1 阶段场地多边形"
        bodyClassName="grid gap-3.5 p-4"
      >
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
    </SinglePaneLayout>
  );
}

import { boundsOfPoints, parseSite } from '@archai/core';
import { useEffect, useState } from 'react';
import { Button } from '../../components/Button.js';
import { Card, CardHead } from '../../components/Card.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input, Label, Textarea } from '../../components/Field.js';
import { useProject, useSite, useUpdateProject } from '../../lib/queries.js';
import { projectPath } from '../../lib/router.js';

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
  const project = useProject(projectId);
  const siteQuery = useSite(projectId);
  const update = useUpdateProject();

  const [name, setName] = useState('');
  const [brief, setBrief] = useState('');
  const [site, setSite] = useState('');
  const [dirty, setDirty] = useState(false);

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

  const save = () => {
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
    update.mutate(
      { id: projectId, patch },
      { onSuccess: () => setDirty(false) },
    );
  };

  return (
    <div className="grid max-w-3xl gap-4">
      <Card>
        <CardHead title="项目名称" note="不超过 80 字" />
        <div className="p-4">
          <Input
            aria-label="项目名称"
            value={name}
            maxLength={80}
            onChange={(e) => {
              setName(e.target.value);
              setDirty(true);
            }}
          />
        </div>
      </Card>

      <Card>
        <CardHead
          title="设计任务"
          note="写清功能、面积、使用者。下游的分区与体块都从这里读关键词"
        />
        <div className="p-4">
          <Textarea
            rows={10}
            value={brief}
            placeholder="例：街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡、后台 180㎡。"
            onChange={(e) => {
              setBrief(e.target.value);
              setDirty(true);
            }}
          />
        </div>
      </Card>

      <Card>
        <CardHead title="基地条件" note="尺寸与退线会影响分区比例尺和体块位置" />
        <div className="grid gap-3 p-4">
          <div>
            <Label hint="写清尺寸、朝向、临街与周边">基地描述</Label>
            <Textarea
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
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-xs">
              <div className="text-ink-2">
                第 1 阶段场地外框{' '}
                <span className="num font-medium text-ink">
                  {round1(siteBounds.width)} × {round1(siteBounds.height)} m
                </span>
                {siteNetArea > 0 ? (
                  <span className="num text-muted"> · 净用地 {Math.round(siteNetArea)} ㎡</span>
                ) : null}
              </div>
              <a href={projectPath(projectId, 'site')} className="text-accent hover:underline">
                调整场地边界 →
              </a>
            </div>
          ) : null}
          <div className="grid grid-cols-3 gap-3 text-xs text-muted">
            <div>
              <Label>描述解析宽度</Label>
              <div className="tabular-nums text-ink-2">
                {displayWidth ? `${displayWidth} m` : '未解析'}
              </div>
            </div>
            <div>
              <Label>描述解析进深</Label>
              <div className="tabular-nums text-ink-2">
                {displayDepth ? `${displayDepth} m` : '未解析'}
              </div>
            </div>
            <div>
              <Label>临街</Label>
              <div className="text-ink-2">{displayStreet || '未解析'}</div>
            </div>
          </div>
          <p className="text-xs text-faint">
            分区与体块优先读取第 1 阶段「场地」多边形外框与净面积；这里解析出的宽深与临街方向作为退线和朝向参考（无场地多边形时兜底）。
          </p>
        </div>
      </Card>

      {update.error ? <ErrorNote error={update.error} /> : null}

      <div className="flex items-center gap-2">
        <Button variant="primary" onClick={save} disabled={!dirty || update.isPending}>
          {update.isPending ? '保存中…' : '保存任务书'}
        </Button>
        {dirty ? <span className="text-xs text-warning">有未保存的改动</span> : null}
        {!dirty && project.data ? <span className="text-xs text-faint">已保存</span> : null}
        {!dirty && project.data ? (
          <a href={projectPath(projectId, 'cases')} className="text-xs text-ink hover:text-accent-strong">
            下一步：案例 →
          </a>
        ) : null}
      </div>
    </div>
  );
}

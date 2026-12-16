import { useEffect, useState } from 'react';
import { Button } from '../../components/Button.js';
import { Card, CardHead } from '../../components/Card.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input, Label, Textarea } from '../../components/Field.js';
import { useProject, useUpdateProject } from '../../lib/queries.js';
import { projectPath } from '../../lib/router.js';

/** 任务书：项目名称、任务书正文、基地条件。改这三项都会动 updated_at，改正文还会留链记录。 */
export function BriefStage({ projectId }: { projectId: number }) {
  const project = useProject(projectId);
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

  const save = () => {
    update.mutate(
      { id: projectId, patch: { name, brief, site } },
      { onSuccess: () => setDirty(false) },
    );
  };

  const siteData = (project.data?.site_data ?? {}) as { width?: number; depth?: number; street?: string };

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
          <div className="grid grid-cols-3 gap-3 text-xs text-neutral-500">
            <div>
              <Label>宽度</Label>
              <div className="tabular-nums">{siteData.width ? `${siteData.width} m` : '未解析'}</div>
            </div>
            <div>
              <Label>进深</Label>
              <div className="tabular-nums">{siteData.depth ? `${siteData.depth} m` : '未解析'}</div>
            </div>
            <div>
              <Label>临街</Label>
              <div>{siteData.street || '未解析'}</div>
            </div>
          </div>
          <p className="text-xs text-neutral-400">
            宽深由「基地描述」自动解析。没解析出来不要紧，分区阶段会按 80×60 起步，那时可以手改。
          </p>
        </div>
      </Card>

      {update.error ? <ErrorNote error={update.error} /> : null}

      <div className="flex items-center gap-2">
        <Button variant="primary" onClick={save} disabled={!dirty || update.isPending}>
          {update.isPending ? '保存中…' : '保存任务书'}
        </Button>
        {dirty ? <span className="text-xs text-amber-700">有未保存的改动</span> : null}
        {!dirty && project.data ? <span className="text-xs text-neutral-400">已保存</span> : null}
        {!dirty && project.data ? (
          <a href={projectPath(projectId, 'cases')} className="text-xs text-ink hover:text-accent-strong">
            下一步：案例 →
          </a>
        ) : null}
      </div>
    </div>
  );
}

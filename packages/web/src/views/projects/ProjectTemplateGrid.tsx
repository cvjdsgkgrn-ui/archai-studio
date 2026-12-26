import { Pane } from '../../components/AdaptiveLayout.js';

export interface ProjectTemplate {
  id: string;
  label: string;
  summary: string;
  name: string;
  brief: string;
  site: string;
  site_data: { width: number; depth: number; street: string };
}

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: 'theater',
    label: '街角小剧场',
    summary: '60×40 m · 演艺与公共前厅',
    name: '街角小剧场（模板）',
    brief: '街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡、后台 180㎡。',
    site: '基地 60m×40m，南侧临街。',
    site_data: { width: 60, depth: 40, street: 'south' },
  },
  {
    id: 'museum',
    label: '滨水美术馆',
    summary: '72×50 m · 展陈与滨水广场',
    name: '滨水美术馆（模板）',
    brief:
      '社区艺术馆。核心展厅 900㎡、临展厅 420㎡、公共门厅 360㎡、学术报告厅 260㎡、咖啡书店 160㎡。',
    site: '基地 72m×50m，南侧临街，西侧有河道。',
    site_data: { width: 72, depth: 50, street: 'south' },
  },
  {
    id: 'library',
    label: '社区图书馆',
    summary: '54×38 m · 阅览与共享中庭',
    name: '社区图书馆（模板）',
    brief: '社区图书馆。开放阅览区 750㎡、少儿馆 280㎡、门厅展廊 220㎡、研讨自习 180㎡。',
    site: '基地 54m×38m，东侧临街，北侧邻社区公园。',
    site_data: { width: 54, depth: 38, street: 'east' },
  },
];

interface ProjectTemplateGridProps {
  disabled: boolean;
  onSelect: (tpl: ProjectTemplate) => void;
}

export function ProjectTemplateGrid({ disabled, onSelect }: ProjectTemplateGridProps) {
  return (
    <Pane
      role="supporting"
      eyebrow="快速建档"
      title="方案模板"
      note="内置基地与任务书初始参数，点击直接建档"
      className="mt-3"
      bodyClassName="grid items-stretch gap-2.5 p-3.5 sm:grid-cols-3"
    >
      {PROJECT_TEMPLATES.map((tpl) => (
        <button
          key={tpl.id}
          type="button"
          disabled={disabled}
          onClick={() => onSelect(tpl)}
          className="group flex h-full flex-col justify-between rounded-xl border border-line bg-surface p-3.5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-accent hover:shadow-card"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-ink">{tpl.label}</span>
              <span className="text-[11px] text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-ink">
                →
              </span>
            </div>
            <div className="mt-1.5 text-[11.5px] leading-relaxed text-muted">{tpl.summary}</div>
          </div>
          <div className="mt-3 flex items-center gap-1.5 text-[10px] font-medium text-faint">
            <span className="rounded bg-surface-2 px-1.5 py-0.5 text-muted">
              {tpl.site_data.width}×{tpl.site_data.depth}m
            </span>
            <span>一键建档</span>
          </div>
        </button>
      ))}
    </Pane>
  );
}

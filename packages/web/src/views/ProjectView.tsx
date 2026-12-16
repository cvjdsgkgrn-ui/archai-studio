import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { STAGES } from '@archai/core';
import { PageHead } from '../components/PageHead.js';
import { StageNav } from '../components/StageNav.js';
import { ErrorNote } from '../components/ErrorNote.js';
import { useOverview, useProject } from '../lib/queries.js';
import { navigate, projectPath, rememberStage } from '../lib/router.js';
import { BriefStage } from './stages/BriefStage.js';
import { CasesStage } from './stages/CasesStage.js';
import { DebateStage } from './stages/DebateStage.js';
import { ZoningStage } from './stages/ZoningStage.js';
import { MassingStage } from './stages/MassingStage.js';
import { StyleStage } from './stages/StyleStage.js';
import { ChainStage } from './stages/ChainStage.js';
import { AssetsStage } from './stages/AssetsStage.js';
import { DeepenStage } from './stages/DeepenStage.js';
import { SiteStage } from './stages/SiteStage.js';

const STAGE_VIEWS: Record<string, (props: { projectId: number }) => ReactNode> = {
  brief: BriefStage,
  cases: CasesStage,
  debate: DebateStage,
  zoning: ZoningStage,
  massing: MassingStage,
  style: StyleStage,
  chain: ChainStage,
  assets: AssetsStage,
  deepen: DeepenStage,
  site: SiteStage,
};

/** 小屏没有侧栏，用一个原生下拉承接阶段切换；大屏不渲染它。 */
function MobileStagePicker({ projectId, stage }: { projectId: number; stage: string }) {
  return (
    <div className="mb-4 lg:hidden">
      <label className="eyebrow mb-1.5 block" htmlFor="mobile-stage">
        设计阶段
      </label>
      <select
        id="mobile-stage"
        value={stage}
        onChange={(e) => navigate({ name: 'project', projectId, stage: e.target.value })}
        className="h-9 w-full rounded-[8px] border border-line-strong bg-surface px-2.5 text-[13px] outline-none focus:border-accent focus:ring-2 focus:ring-accent/10"
      >
        {STAGES.map((s) => (
          <option key={s.key} value={s.key}>
            {s.index}. {s.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function ProjectView({ projectId, stage }: { projectId: number; stage: string }) {
  const project = useProject(projectId);
  const overview = useOverview(projectId);

  // 记住用户停在哪个阶段：切走再回来应该回到原处
  useEffect(() => {
    rememberStage(projectId, stage);
  }, [projectId, stage]);

  const known = STAGES.find((s) => s.key === stage);
  const idx = STAGES.findIndex((s) => s.key === stage);
  const prev = STAGES[idx - 1];
  const next = STAGES[idx + 1];
  const StageBody = STAGE_VIEWS[stage];

  if (project.error) {
    return (
      <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
        <ErrorNote error={project.error} />
        <a href="#/" className="mt-4 inline-block text-[12px] text-accent hover:underline">← 返回项目列表</a>
      </main>
    );
  }

  return (
    <div className="flex min-h-0 flex-1">
      <StageNav
        projectId={projectId}
        projectName={project.data?.name ?? '读取中…'}
        current={stage}
        done={overview.data?.stages}
      />
      <main className="min-w-0 flex-1 px-4 py-5 sm:px-6 sm:py-6">
        <MobileStagePicker projectId={projectId} stage={stage} />

        <PageHead
          eyebrow={
            known
              ? `STAGE ${String(known.index).padStart(2, '0')} · ${known.key.toUpperCase()}`
              : 'UNKNOWN STAGE'
          }
          title={known?.label ?? stage}
          description={known?.description}
        />

        <div className="mt-5">
          {!known ? (
            <ErrorNote
              error={
                new Error(`未知阶段「${stage}」，可用：${STAGES.map((s) => s.key).join('、')}`)
              }
            />
          ) : StageBody ? (
            <StageBody projectId={projectId} />
          ) : (
            <ErrorNote error={new Error(`阶段「${stage}」还没有界面`)} />
          )}
          {known && (
            <nav
              aria-label="阶段导航"
              className="mt-6 flex items-center justify-between gap-4 border-t border-line pt-4 text-[13px]"
            >
              {prev ? (
                <a href={projectPath(projectId, prev.key)} className="text-ink hover:text-accent-strong">
                  ← 上一阶段 · {prev.label}
                </a>
              ) : null}
              {next ? (
                <a
                  href={projectPath(projectId, next.key)}
                  className="ml-auto text-ink hover:text-accent-strong"
                >
                  下一阶段 · {next.label} →
                </a>
              ) : null}
            </nav>
          )}
        </div>
      </main>
    </div>
  );
}

import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { StageNav } from '../components/StageNav.js';
import { ErrorNote } from '../components/ErrorNote.js';
import { STAGES } from '@archai/core';
import { useProject, useOverview } from '../lib/queries.js';
import { rememberStage } from '../lib/router.js';
import { BriefStage } from './stages/BriefStage.js';
import { CasesStage } from './stages/CasesStage.js';
import { DebateStage } from './stages/DebateStage.js';
import { ZoningStage } from './stages/ZoningStage.js';
import { MassingStage } from './stages/MassingStage.js';
import { StyleStage } from './stages/StyleStage.js';
import { ChainStage } from './stages/ChainStage.js';
import { AssetsStage } from './stages/AssetsStage.js';

const STAGE_VIEWS: Record<string, (props: { projectId: number }) => ReactNode> = {
  brief: BriefStage,
  cases: CasesStage,
  debate: DebateStage,
  zoning: ZoningStage,
  massing: MassingStage,
  style: StyleStage,
  chain: ChainStage,
  assets: AssetsStage,
};

export function ProjectView({ projectId, stage }: { projectId: number; stage: string }) {
  const project = useProject(projectId);
  const overview = useOverview(projectId);

  // 记住用户停在哪个阶段：切走再回来应该回到原处
  useEffect(() => {
    rememberStage(projectId, stage);
  }, [projectId, stage]);

  const known = STAGES.find((s) => s.key === stage);
  const StageBody = STAGE_VIEWS[stage];

  if (project.error) {
    return (
      <main className="mx-auto w-full max-w-4xl px-6 py-8">
        <ErrorNote error={project.error} />
      </main>
    );
  }

  return (
    <div className="flex flex-1">
      <StageNav projectId={projectId} current={stage} done={overview.data?.stages} />
      <main className="min-w-0 flex-1 px-6 py-6">
        <div className="mb-5">
          <h2 className="text-lg font-semibold tracking-tight">
            {project.data?.name ?? '读取中…'}
            <span className="ml-2 text-sm font-normal text-neutral-400">{known?.label ?? stage}</span>
          </h2>
          {known ? <p className="mt-1 max-w-2xl text-sm text-neutral-500">{known.description}</p> : null}
        </div>
        {!known ? (
          <ErrorNote error={new Error(`未知阶段「${stage}」，可用：${STAGES.map((s) => s.key).join('、')}`)} />
        ) : StageBody ? (
          <StageBody projectId={projectId} />
        ) : (
          <ErrorNote error={new Error(`阶段「${stage}」还没有界面`)} />
        )}
      </main>
    </div>
  );
}

import type { ReactNode } from 'react';
import { AssetsStage } from './AssetsStage.js';
import { BriefStage } from './BriefStage.js';
import { CasesStage } from './CasesStage.js';
import { ChainStage } from './ChainStage.js';
import { DebateStage } from './DebateStage.js';
import { DeepenStage } from './DeepenStage.js';
import { MassingStage } from './MassingStage.js';
import { SiteStage } from './SiteStage.js';
import { StyleStage } from './StyleStage.js';
import { ZoningStage } from './ZoningStage.js';

export const STAGE_VIEWS: Record<string, (props: { projectId: number }) => ReactNode> = {
  site: SiteStage,
  brief: BriefStage,
  cases: CasesStage,
  debate: DebateStage,
  zoning: ZoningStage,
  massing: MassingStage,
  style: StyleStage,
  chain: ChainStage,
  assets: AssetsStage,
  deepen: DeepenStage,
};

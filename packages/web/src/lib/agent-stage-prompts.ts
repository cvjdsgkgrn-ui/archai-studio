// 10 阶段专业建筑设计 Agent 指令库、斜杠命令与页面交接状态。
// 目标：既能让设计师一句话/一键派活，又保持建筑学指标、红线、日照、退台与规范口径的专业度。

export interface StageAgentAction {
  label: string;
  prompt: string;
  description?: string;
}

export interface SlashCommand {
  command: string;
  label: string;
  description: string;
  prompt: string;
}

export const SLASH_COMMANDS: SlashCommand[] = [
  {
    command: '/推进',
    label: '一键自动推进',
    description: '按场地 → 分区 → 体块 → 风格自动串联推进并落库',
    prompt: '自动推进项目核心流程：核验场地、落库分区、生成体块并做风格评估',
  },
  {
    command: '/诊断',
    label: '全阶段缺口诊断',
    description: '盘点 10 阶段产物完整度、红线/面积冲突与下一步建议',
    prompt: '这个项目现在缺什么？盘点全 10 阶段进度并列出最优先的 3 项补齐建议',
  },
  {
    command: '/分区',
    label: '生成平面分区',
    description: '基于场地红线与任务书面积配比计算确定性分区',
    prompt: '读取当前场地红线与任务书，算一版功能分区并检查越界与重叠',
  },
  {
    command: '/体块',
    label: '生成米制体块',
    description: '由最新分区生成三维体块并核算 GFA 与容积率',
    prompt: '基于最新分区生成一版米制体块，汇报总建筑面积 GFA、建筑密度与近似容积率 FAR',
  },
  {
    command: '/日照',
    label: '冬至日照影长核算',
    description: '结合建筑高度与纬度核算大寒/冬至日照间距参考',
    prompt: '结合当前体块最高高度，核算冬至日照影长与南北向退距参考',
  },
  {
    command: '/合规',
    label: '红线与指标校核',
    description: '检查分区/体块越界、覆盖率与规范风险项',
    prompt: '检查当前分区与体块是否超出场地红线或侵入内洞，并核对容积率、覆盖率与限高约束',
  },
  {
    command: '/风格',
    label: '六维风格评估',
    description: '结合任务书与案例库做确定性六维语义评估',
    prompt: '结合当前任务书与已录案例做一次六维风格评估，并给出立面材质与形体深化建议',
  },
  {
    command: '/深化',
    label: '整理深化与交付清单',
    description: '汇总全流程关键决策并检查交付前遗漏项',
    prompt: '梳理当前项目全流程决策结论，生成深化阶段必查清单与导出前风险核对',
  },
];

const STAGE_AGENT_ACTIONS: Record<string, StageAgentAction[]> = {
  site: [
    {
      label: '核验红线与开发上限',
      prompt: '读取当前第 1 阶段场地红线与内洞，核算净用地面积、外框尺寸与合理覆盖率区间',
    },
    {
      label: '推导退线与主入口方向',
      prompt: '结合场地临街关系与周边条件，给出建筑退线建议与主/次入口组织策略',
    },
  ],
  brief: [
    {
      label: '诊断任务书缺项与配比',
      prompt: '审阅当前任务书正文与面积需求，指出缺失的功能模块、交通辅助占比与面积平衡问题',
    },
    {
      label: '补齐功能表并推导分区',
      prompt: '根据现有任务书梳理各功能面积配比，并直接基于场地条件试算一版平面分区',
    },
  ],
  cases: [
    {
      label: '提炼案例空间原型',
      prompt: '汇总当前项目已录案例的外形结构与功能组织特征，提炼可借鉴的空间组织策略',
    },
    {
      label: '对照任务书给对标维度',
      prompt: '结合当前任务书定位，说明还需要补充哪两类对标建筑案例以及关注要点',
    },
  ],
  debate: [
    {
      label: '提炼核心设计矛盾',
      prompt: '基于当前场地与任务书，列出最值得开展多维辩论的 2 个核心空间策略分歧',
    },
    {
      label: '收敛方案取舍结论',
      prompt: '汇总已有辩论记录，收敛出一条可执行的设计主线并记入思维链',
    },
  ],
  zoning: [
    {
      label: '重算一版贴合红线分区',
      prompt: '读取当前场地红线与任务书，重新生成一版功能分区并检查是否存在越界或重叠',
    },
    {
      label: '评估流线与动静分区',
      prompt: '分析当前分区的公私动静关系、临街展示面与后勤流线，给出优化调整建议',
    },
  ],
  massing: [
    {
      label: '核算 FAR 与日照影长',
      prompt: '检查当前体块的 GFA、容积率 FAR、最高高度与冬至日照影长，标出超限或越界风险',
    },
    {
      label: '给出退台与天际线建议',
      prompt: '结合场地临街面与周边高度关系，为当前体块提出逐层退台与体量削切建议',
    },
  ],
  style: [
    {
      label: '执行六维风格评估',
      prompt: '基于任务书与案例库执行六维风格评估，并把主导风格转译为立面肌理与开窗比例建议',
    },
    {
      label: '生成立面与材质控制项',
      prompt: '结合当前体块比例与主导风格倾向，输出一套立面分格、主材与细部控制要点',
    },
  ],
  chain: [
    {
      label: '整理阶段汇报摘要',
      prompt: '按时间线梳理思维链中的关键设计判断，生成一页可直接用于方案汇报的逻辑摘要',
    },
    {
      label: '检查推导依据缺口',
      prompt: '检查当前思维链记录，指出哪些重要设计决策还缺少量化依据或场地校核',
    },
  ],
  assets: [
    {
      label: '盘点附件并提取要点',
      prompt: '盘点当前项目已登记素材与上传附件，提取关键文本/图纸线索并建议同步到哪个阶段',
    },
    {
      label: '列出交付前缺失素材',
      prompt: '对照当前项目进度，列出方案汇报前还需要补充哪些底图、参考图或模型素材',
    },
  ],
  deepen: [
    {
      label: '执行交付前全项体检',
      prompt: '对全 10 阶段产物做一次交付前全项体检，核对面积口径一致性、红线合规与导出文件完整度',
    },
    {
      label: '生成深化修改指令',
      prompt: '根据当前分区、体块与风格结果，列出 3 条最关键的深化修改优先级指令',
    },
  ],
};

const NEXT_STAGE_MAP: Record<string, StageAgentAction> = {
  site: {
    label: '基于场地试算分区',
    prompt: '读取刚核验的场地红线与任务书，生成一版平面分区并落库',
  },
  brief: {
    label: '按任务书生成分区',
    prompt: '按更新后的任务书与场地条件算一版平面分区',
  },
  cases: {
    label: '做六维风格评估',
    prompt: '结合最新案例库与任务书执行六维风格评估',
  },
  debate: {
    label: '把结论落到分区',
    prompt: '结合辩论结论生成一版体现该策略的平面分区',
  },
  zoning: {
    label: '由分区生成三维体块',
    prompt: '基于最新分区生成一版米制体块并核算 GFA 与 FAR',
  },
  massing: {
    label: '校核红线与日照影长',
    prompt: '校核当前体块的红线越界情况、覆盖率与冬至日照影长',
  },
  style: {
    label: '整理深化与汇报清单',
    prompt: '结合体块与风格评估结果，整理深化修改清单与汇报要点',
  },
  chain: {
    label: '诊断剩余阶段缺口',
    prompt: '盘点全 10 阶段还缺哪些产物，给出下一步推进建议',
  },
};

export function getStageActions(stageKey: string | null | undefined): StageAgentAction[] {
  if (!stageKey) return [];
  return STAGE_AGENT_ACTIONS[stageKey] ?? [];
}

export function getNextStepPrompts(touchedStages: string[]): StageAgentAction[] {
  const seen = new Set<string>();
  const actions: StageAgentAction[] = [];
  for (const key of touchedStages) {
    const candidate = NEXT_STAGE_MAP[key];
    if (candidate && !seen.has(candidate.label)) {
      seen.add(candidate.label);
      actions.push(candidate);
    }
  }
  return actions.slice(0, 3);
}

export interface AgentHandoff {
  projectId: number;
  stage: string;
  prompt?: string;
  autoRun?: boolean;
}

type AgentToggleListener = () => void;

interface AgentDrawerPromptRequest {
  prompt: string;
  autoRun?: boolean;
  /** 显式标明该指令意图写入工作台数据，用于只读隔离模式下给出清晰授权提示。 */
  requiresWrite?: boolean;
}

type AgentOpenListener = (request: AgentDrawerPromptRequest) => void;
type AgentOpenStateListener = (open: boolean) => void;

const toggleListeners = new Set<AgentToggleListener>();
const closeListeners = new Set<AgentToggleListener>();
const openListeners = new Set<AgentOpenListener>();
const openStateListeners = new Set<AgentOpenStateListener>();
let agentDrawerOpen = false;
let pendingHandoff: AgentHandoff | null = null;

export function subscribeAgentToggle(listener: AgentToggleListener): () => void {
  toggleListeners.add(listener);
  return () => {
    toggleListeners.delete(listener);
  };
}

export function subscribeAgentOpen(listener: AgentOpenListener): () => void {
  openListeners.add(listener);
  return () => {
    openListeners.delete(listener);
  };
}

/** 同步 Agent 浮层开关状态，用于隔离工作台快捷键并让侧边导航轨高亮当前状态。 */
export function setAgentDrawerOpenState(open: boolean): void {
  if (agentDrawerOpen === open) return;
  agentDrawerOpen = open;
  for (const listener of openStateListeners) {
    listener(open);
  }
}

export function isAgentDrawerOpen(): boolean {
  return agentDrawerOpen;
}

export function subscribeAgentOpenState(listener: AgentOpenStateListener): () => void {
  openStateListeners.add(listener);
  return () => {
    openStateListeners.delete(listener);
  };
}

/** 切换右侧浮动 Agent 弹窗（不离开当前工作台页面）。 */
export function toggleAgentDrawer(): void {
  for (const listener of toggleListeners) {
    listener();
  }
}

export function closeAgentDrawer(): void {
  for (const listener of closeListeners) {
    listener();
  }
}

export function subscribeAgentClose(listener: AgentToggleListener): () => void {
  closeListeners.add(listener);
  return () => {
    closeListeners.delete(listener);
  };
}

/** 原地展开右侧浮动 Agent 弹窗并预填（或立即执行）一段带上下文的指令。 */
export function openAgentDrawerWithPrompt(
  prompt: string,
  options: { autoRun?: boolean; requiresWrite?: boolean } = {},
): void {
  const payload: AgentDrawerPromptRequest = {
    prompt,
    autoRun: options.autoRun === true,
    requiresWrite: options.requiresWrite === true,
  };
  for (const listener of openListeners) {
    listener(payload);
  }
}

export function setPendingAgentHandoff(handoff: AgentHandoff): void {
  pendingHandoff = handoff;
}

export function consumePendingAgentHandoff(projectId: number | null): AgentHandoff | null {
  if (!pendingHandoff) return null;
  if (projectId !== null && pendingHandoff.projectId !== projectId) return null;
  const hit = pendingHandoff;
  pendingHandoff = null;
  return hit;
}

// 十阶段定义：全应用唯一来源。
// 前端导航、后端 /meta、进度判定都从这里读，不允许在别处再写一份序号。
import type { StageStatus } from './stage/status.js';

export interface StageDef {
  key: string;
  index: number;
  label: string;
  description: string;
  action: string;
  done: string;
  status?: StageStatus;
}

export const STAGES: readonly StageDef[] = [
  {
    key: 'site',
    index: 1,
    label: '场地',
    description: '项目级场地：不规则边界、内洞、出图范围与指北针。分区、体块、结构共用这一份场地。',
    action: '编辑场地',
    done: '场地边界存在',
  },
  {
    key: 'brief',
    index: 2,
    label: '任务书',
    description: '先把项目名称、设计任务、基地条件和红线写清楚。后面每一步都以这里为依据。',
    action: '保存任务书',
    done: '任务书正文非空',
  },
  {
    key: 'cases',
    index: 3,
    label: '案例',
    description: '收集参考案例。网页抓取会自动提取正文与图片，并按场地图/体块图/平面图归档。',
    action: '添加案例',
    done: '至少 1 个案例',
  },
  {
    key: 'debate',
    index: 4,
    label: '辩论',
    description: '把一个想推进的方向放上来，让四个维度同时给出支持与反对，再决定要不要往下走。',
    action: '发起辩论',
    done: '至少 1 轮辩论，且有收敛结论',
  },
  {
    key: 'zoning',
    index: 5,
    label: '分区',
    description: '根据地基地形与临街条件生成功能分区。分区可拖动、可改尺寸，导出 SVG 继续在 CAD 里画。',
    action: '生成分区',
    done: '至少 1 个分区，且分区块非空',
  },
  {
    key: 'massing',
    index: 6,
    label: '体块',
    description: '把分区抬成体块，改层数与层高，导出 OBJ 到 SketchUp / Rhino 继续深化。',
    action: '生成体块',
    done: '至少 1 个体块，且体块数据非空',
  },
  {
    key: 'style',
    index: 7,
    label: '风格',
    description: '评估项目的风格倾向。分数只是提示，用来确认主调，不是给你贴标签。',
    action: '评估风格',
    done: '至少 1 次评估，且有维度分数',
  },
  {
    key: 'chain',
    index: 8,
    label: '思维链',
    description: '回看整条推导：哪一步有依据，哪一步是拍脑袋。可以补充笔记并导出 Markdown。',
    action: '查看记录',
    done: '至少 1 条思维链记录',
  },
  {
    key: 'assets',
    index: 9,
    label: '素材',
    description: '登记建模与出图要复用的模型、图纸和参考，避免下次再找一遍。',
    action: '登记素材',
    done: '至少 1 个素材',
  },
  {
    key: 'deepen',
    index: 10,
    label: '深化',
    description: '把体块变成可交付的深化指令与作业单：构件类型、标高、属性集齐全，可直接按图建模，也可读回模型做回校。',
    action: '生成深化指令',
    done: '已生成 deepen.json 与 deepen.md',
  },
];

export type StageKey = (typeof STAGES)[number]['key'];

export const STAGE_KEYS: readonly string[] = STAGES.map((s) => s.key);

export function stageByKey(key: string): StageDef | undefined {
  return STAGES.find((s) => s.key === key);
}

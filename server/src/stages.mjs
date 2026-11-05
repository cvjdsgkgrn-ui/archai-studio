// 工作流的阶段定义（服务端与前端共用同一份，避免序号错位）。
export const STAGES = [
  {
    key: 'brief',
    index: 1,
    label: '任务书',
    description: '先把项目名称、设计任务、基地条件和红线写清楚。后面每一步都以这里为依据。',
    action: '保存任务书',
  },
  {
    key: 'cases',
    index: 2,
    label: '案例',
    description: '收集参考案例。网页抓取会自动提取正文与图片，并按场地图/体块图/平面图归档。',
    action: '添加案例',
  },
  {
    key: 'debate',
    index: 3,
    label: '辩论',
    description: '把一个想推进的方向放上来，让四个维度同时给出支持与反对，再决定要不要往下走。',
    action: '发起辩论',
  },
  {
    key: 'zoning',
    index: 4,
    label: '分区',
    description: '根据地基地形与临街条件生成功能分区。分区可拖动、可改尺寸，导出 SVG 继续在 CAD 里画。',
    action: '生成分区',
  },
  {
    key: 'massing',
    index: 5,
    label: '体块',
    description: '把分区抬成体块，改层数与层高，导出 OBJ 到 SketchUp / Rhino 继续深化。',
    action: '生成体块',
  },
  {
    key: 'style',
    index: 6,
    label: '风格',
    description: '评估项目的风格倾向。分数只是提示，用来确认主调，不是给你贴标签。',
    action: '评估风格',
  },
  {
    key: 'chain',
    index: 7,
    label: '思维链',
    description: '回看整条推导：哪一步有依据，哪一步是拍脑袋。可以补充笔记并导出 Markdown。',
    action: '查看记录',
  },
  {
    key: 'assets',
    index: 8,
    label: '素材',
    description: '登记建模与出图要复用的模型、图纸和参考，避免下次再找一遍。',
    action: '登记素材',
  },
];

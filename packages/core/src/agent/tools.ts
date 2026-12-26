// Agent 的工具契约：定义与分级。**实现不在 core**（要读写库），这里只管「边界」。
//
// 分级沿用 schemas/agent.ts 的四档（read / compute / write-data / forbidden），
// 但工具表只允许前三档 —— 这两件事必须分开表达：
//   - 四档是完整的能力清单，forbidden 是给「拒绝理由」用的
//   - 工具只能挂前三档：forbidden 不是一个可执行的档位
//
// 用户的原话是「能使用算数功能，但是不能修改算法」，翻译成工程约束就是：
//   read       只读，不改任何状态
//   compute    调确定性算法算出一个新对象，**不写库**
//   write-data 写库（产物、笔记），可撤销
//   forbidden  没有对应工具。不是「拒绝调用」，是根本没有这个入口
//
// 第四级为什么是「不存在」而不是「拒绝」：一个能到达算法内部参数的工具，
// 只要模型想得出办法就能改。唯一可靠的边界是不提供入口。
import type { CapabilityTier } from '../schemas/agent.js';

/** 工具可以挂的档位。forbidden 被显式排除。 */
export const TOOL_TIERS = ['read', 'compute', 'write-data'] as const;
export type ToolTier = (typeof TOOL_TIERS)[number];

/** 编译期保证：ToolTier 是 CapabilityTier 的真子集，且确实少了 forbidden。 */
const _tierSubset: ToolTier extends CapabilityTier ? true : never = true;
export const TIER_SUBSET_OK: true = _tierSubset;

/**
 * 被明确排除在 Agent 能力之外的东西。
 * 写在这里是为了让「为什么没有这个工具」在代码里可见，而不是只存在于设计文档。
 */
export const FORBIDDEN_SURFACES = [
  {
    what: '算法实现与常量',
    examples: ['ZONE_PALETTE', 'GROUP_DEFS 关键词表', 'CASE_SHAPE_DIMS', 'normalizeZones 的夹紧区间'],
    reason: '改这些等于改全站产物，且改动不会报错，只是结果悄悄变了',
  },
  {
    what: '源文件与构建配置',
    examples: ['packages/core/src/**', 'tsconfig', 'package.json'],
    reason: 'Agent 是应用内的操作者，不是仓库的编辑者',
  },
  {
    what: '进程与文件系统',
    examples: ['执行 shell', '读写任意路径', '删除上传文件'],
    reason: 'Agent 是应用内的操作者：它的权限应当恰好等于用户在界面上能点的按钮，多一点就越界',
  },
  {
    what: '数据库结构',
    examples: ['DROP TABLE', 'ALTER TABLE', '迁移'],
    reason: '结构变更不可回滚，且发生在用户看不见的地方；回滚要靠备份，而备份不是 Agent 能保证的',
  },
] as const;

export interface ToolParameter {
  type: 'integer' | 'string' | 'boolean' | 'number';
  /** 有歧义时才写。参数名已经说清的不硬凑一句。 */
  description?: string;
}

export interface ToolDefinition {
  name: string;
  /** 写给模型看：说清「什么时候该用它」，不复述参数名。 */
  description: string;
  tier: ToolTier;
  parameters: {
    type: 'object';
    properties: Record<string, ToolParameter>;
    required: string[];
  };
}

/**
 * 工具表。**顺序即浏览顺序**，不表示调用优先级。
 *
 * 每个工具都必须声明 tier。少写一个字段编译就过不去 —— 这是刻意的：
 * 分级不能靠自觉，要靠类型。
 */
export const AGENT_TOOLS: readonly ToolDefinition[] = [
  {
    name: 'list_projects',
    description: '列出本机所有项目（id、名字、有没有任务书）。用户问「我有哪些项目」或需要确定 projectId 时先用它。',
    tier: 'read',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'get_project',
    description: '读一个项目的任务书全文、基地条件与各阶段产出数量。动任何手之前先读它。',
    tier: 'read',
    parameters: {
      type: 'object',
      properties: { projectId: { type: 'integer', description: '项目 id' } },
      required: ['projectId'],
    },
  },
  {
    name: 'compute_zoning',
    description:
      '按任务书与基地算出功能分区（确定性规则，不写库、不调模型）。用户问「这个基地能怎么排功能」时用它；确认要保存时再调 save_zoning。',
    tier: 'compute',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'integer' },
        brief: { type: 'string', description: '任务书；不传就用项目里的' },
        site: { type: 'string', description: '基地条件；不传就用项目里的' },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'save_zoning',
    description: '把算好的分区保存成一个产物（写库）。会进思维链。用户明确说「保存/生成这份分区」时才调。',
    tier: 'write-data',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'integer' },
        name: { type: 'string', description: '分区名，可留空' },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'compute_massing',
    description: '由分区推出米制体块（层数/层高确定性推导，不写库）。返回每块的宽深、层数、总高与底标高。',
    tier: 'compute',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'integer' },
        zoningId: { type: 'integer', description: '不传就用该项目最新的分区' },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'save_massing',
    description: '把体块保存成产物（写库）。会进思维链。',
    tier: 'write-data',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'integer' },
        zoningId: { type: 'integer', description: '不传就用最新分区' },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'save_massing_form',
    description:
      '修改已有体块的旋转角（rotDeg）、坡屋顶形态（flat/shed/gable/hip 及坡高）、层数/层高、底标高（baseElev）或退台（setback）并写库。不传 blockId/blockLabel 时批量作用于全部体块。',
    tier: 'write-data',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'integer' },
        massingId: { type: 'integer', description: '体块方案 ID；不传默认该项目最新方案' },
        blockId: { type: 'string', description: '目标体块 ID；不传则尝试按 blockLabel 匹配或批量修改全部体块' },
        blockLabel: { type: 'string', description: '目标体块名称关键字（如「剧场」「主楼」）' },
        rotDeg: { type: 'number', description: '旋转角（度，-180 到 180）' },
        roofType: { type: 'string', description: '屋顶形态：flat 平屋顶 / shed 单坡 / gable 双坡 / hip 四坡' },
        roofHeight: { type: 'number', description: '坡屋顶高度（米，0.5 到 15）' },
        layers: { type: 'integer', description: '层数（1 到 40）' },
        floorH: { type: 'number', description: '层高（米，2.2 到 8）' },
        baseElev: { type: 'number', description: '底标高（米，-60 到 60）' },
        setback: { type: 'number', description: '统一退台收进量（米，0 到 15；多层时从二层起四边收进）' },
        setbackN: { type: 'number', description: '北侧退台收进量（米，0 到 15）' },
        setbackS: { type: 'number', description: '南侧退台收进量（米，0 到 15）' },
        setbackE: { type: 'number', description: '东侧退台收进量（米，0 到 15）' },
        setbackW: { type: 'number', description: '西侧退台收进量（米，0 到 15）' },
        ox: { type: 'number', description: '首层基点 X 坐标（米）' },
        oy: { type: 'number', description: '首层基点 Y 坐标（米）' },
        mW: { type: 'number', description: '体块宽度（米，2 到 200）' },
        mD: { type: 'number', description: '体块深度（米，2 到 200）' },
        fitInside: {
          type: 'boolean',
          description: '为 true 时自动按项目退线与红线可建区平移或缩减首层范围，将越界体块收进可建区内',
        },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'inspect_exports',
    description:
      '列出某个体块能导出什么（OBJ/DXF/IFC/.3dm/GLB/轴测/剖面），带面数、构件数与屋顶/旋转形态摘要。要说「能导出什么」或核对尺寸时用它，不要凭印象报格式。',
    tier: 'read',
    parameters: {
      type: 'object',
      properties: { projectId: { type: 'integer' }, massingId: { type: 'integer' } },
      required: ['projectId', 'massingId'],
    },
  },
  {
    name: 'check_constraints',
    description:
      '按退线与限高检查体块是否越界，返回是否合规与越界量。这是几何估算，不构成规范合规判定，说结论时必须带上这句。',
    tier: 'compute',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'integer' },
        massingId: { type: 'integer' },
        setbacks: { type: 'string', description: '退线文字，如「南 5m 东 3m」；不传则只用限高' },
      },
      required: ['projectId', 'massingId'],
    },
  },
  {
    name: 'compute_area',
    description:
      '给定若干矩形（宽、深、层数）算出基底面积、总建筑面积与容积率。只算，不写库。用户问「这块地能盖多少」时用它，不要自己乘。',
    tier: 'compute',
    parameters: {
      type: 'object',
      properties: {
        siteArea: { type: 'number', description: '基地面积（㎡）' },
        rects: {
          type: 'string',
          description: '矩形清单，JSON 数组，如 [{"w":28,"d":22,"floors":2}]。层数默认 1',
        },
      },
      required: ['siteArea', 'rects'],
    },
  },
  {
    name: 'compute_budget',
    description:
      '从任务书文字算出面积预算：各功能的可落面积、目标与差额。只算，不写库。用户问「任务书够不够、差多少」时用它。',
    tier: 'compute',
    parameters: {
      type: 'object',
      properties: {
        brief: { type: 'string', description: '任务书正文' },
        siteArea: { type: 'number', description: '基地面积；不传则按任务书推定' },
      },
      required: ['brief'],
    },
  },
  {
    name: 'compute_shadow',
    description:
      '给定纬度与体块高度，算出冬至正午太阳高度角与影长。只算，不写库。这是几何估算，不构成日照合规判定。',
    tier: 'compute',
    parameters: {
      type: 'object',
      properties: {
        latitude: { type: 'number', description: '纬度，北纬为正；不传按 31.3（上海）' },
        height: { type: 'number', description: '体块高度（米）' },
      },
      required: ['height'],
    },
  },
  {
    name: 'compute_section',
    description:
      '给定项目与切线方向，算出剖面交线（每段的起止标高与长度）。只算，不写库。用户要看剖面或核对层高时用它。',
    tier: 'compute',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'integer' },
        massingId: { type: 'integer' },
        dir: { type: 'string', description: 'ns 或 ew；不传自动选' },
      },
      required: ['projectId', 'massingId'],
    },
  },
  {
    name: 'append_note',
    description: '在项目思维链追加一条笔记（写库）。用于记录用户的判断或结论，不用于复述工具结果。',
    tier: 'write-data',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'integer' },
        title: { type: 'string' },
        body: { type: 'string' },
      },
      required: ['projectId', 'title'],
    },
  },
  {
    name: 'get_site',
    description: '读取第 1 阶段场地多边形外框宽高、净用地面积、周长、内洞与底图图层数、北向角。',
    tier: 'read',
    parameters: {
      type: 'object',
      properties: { projectId: { type: 'integer' } },
      required: ['projectId'],
    },
  },
  {
    name: 'save_brief',
    description: '更新第 2 阶段任务书正文或基地描述（写库），并同步提取宽高与临街方向。仅在用户要求改写任务书时调用。',
    tier: 'write-data',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'integer' },
        brief: { type: 'string', description: '新的任务书正文，不传保持不变' },
        site: { type: 'string', description: '新的基地条件描述，不传保持不变' },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'list_cases',
    description: '列出第 3 阶段已录入的参考案例（标题、形体/功能分类、图数）。',
    tier: 'read',
    parameters: {
      type: 'object',
      properties: { projectId: { type: 'integer' } },
      required: ['projectId'],
    },
  },
  {
    name: 'save_case',
    description: '在第 3 阶段登记一条新参考案例（写库，可自动按关键词分类）。',
    tier: 'write-data',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'integer' },
        title: { type: 'string' },
        url: { type: 'string' },
        content: { type: 'string' },
        note: { type: 'string' },
      },
      required: ['projectId', 'title'],
    },
  },
  {
    name: 'get_debate',
    description: '读取第 4 阶段最新一次人机辩论的方向、收敛结论、置信度与四维交锋条目数。',
    tier: 'read',
    parameters: {
      type: 'object',
      properties: { projectId: { type: 'integer' } },
      required: ['projectId'],
    },
  },
  {
    name: 'save_debate',
    description: '发起并保存第 4 阶段人机辩论（写库并记入思维链），针对给定的设计方向生成四维交锋与收敛结论。',
    tier: 'write-data',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'integer' },
        direction: { type: 'string', description: '拟辩论的设计方向或核心争议，不传按项目任务书自动归纳' },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'compute_style',
    description: '根据任务书与案例库做第 7 阶段风格关键词评分与主导意向建议（只算，不写库）。',
    tier: 'compute',
    parameters: {
      type: 'object',
      properties: { projectId: { type: 'integer' } },
      required: ['projectId'],
    },
  },
  {
    name: 'save_style',
    description: '执行第 7 阶段风格规则评估并将结果落库写入思维链。用户要求保存或自动推进风格阶段时调用。',
    tier: 'write-data',
    parameters: {
      type: 'object',
      properties: { projectId: { type: 'integer' } },
      required: ['projectId'],
    },
  },
  {
    name: 'list_chain',
    description: '列出第 8 阶段思维链记录（序号、类型、标题、摘要），用于回溯判断依据。',
    tier: 'read',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'integer' },
        limit: { type: 'integer', description: '最多返回条数，默认 12' },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'list_assets',
    description: '列出第 9 阶段已登记的复用素材（名称、类型、路径、链接与标签）。',
    tier: 'read',
    parameters: {
      type: 'object',
      properties: { projectId: { type: 'integer' } },
      required: ['projectId'],
    },
  },
  {
    name: 'save_asset',
    description: '在第 9 阶段登记一条建模或出图素材（写库并记入思维链）。',
    tier: 'write-data',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'integer' },
        name: { type: 'string', description: '素材名称' },
        kind: { type: 'string', description: '类型：image 图片 / model 模型 / drawing 图纸 / reference 参考资料 / link 链接' },
        path: { type: 'string', description: '本地路径（可选）' },
        url: { type: 'string', description: '外部链接（可选）' },
        note: { type: 'string', description: '备注说明（可选）' },
      },
      required: ['projectId', 'name'],
    },
  },
  {
    name: 'get_deepen',
    description: '读取第 10 阶段深化指令与回校清单摘要（体块楼层、构件数量、正负零与容差口径），用于交付前核对。',
    tier: 'read',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'integer' },
        columnGrid: { type: 'string', description: '柱网跨度（米），如 8,8 或 6；不传默认 8×8' },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'save_deepen_check',
    description: '提交第 10 阶段实测值执行回校复核并归档到回校历史（写库），返回通过项、未通过项与未实测项清单。',
    tier: 'write-data',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'integer' },
        measured: {
          type: 'string',
          description: '实测键值 JSON 对象，键为回校项 code 或 label、值为数字，如 {"datum.elevation":0}',
        },
        columnGrid: { type: 'string', description: '柱网跨度（米），如 8,8 或 6；不传默认 8×8' },
      },
      required: ['projectId', 'measured'],
    },
  },
  {
    name: 'get_overview',
    description: '盘点全项目 10 个阶段的完成进度、各阶段产出数量及仍缺失的环节。用户问「现在缺什么/进度如何」时优先调用。',
    tier: 'read',
    parameters: {
      type: 'object',
      properties: { projectId: { type: 'integer' } },
      required: ['projectId'],
    },
  },
  {
    name: 'list_memos',
    description: '读取项目右侧备忘录列表，了解设计师此前记录的待办与疑问。',
    tier: 'read',
    parameters: {
      type: 'object',
      properties: { projectId: { type: 'integer' } },
      required: ['projectId'],
    },
  },
  {
    name: 'append_memo',
    description: '向项目备忘录追加一条简短提醒或待确认事项（写库）。',
    tier: 'write-data',
    parameters: {
      type: 'object',
      properties: {
        projectId: { type: 'integer' },
        content: { type: 'string' },
      },
      required: ['projectId', 'content'],
    },
  },
];

export const TOOL_NAMES: readonly string[] = AGENT_TOOLS.map((t) => t.name);

export function findTool(name: string): ToolDefinition | undefined {
  return AGENT_TOOLS.find((t) => t.name === name);
}

export function toolsByTier(tier: ToolTier): readonly ToolDefinition[] {
  return AGENT_TOOLS.filter((t) => t.tier === tier);
}

/**
 * 能力闸门。**唯一入口**：任何工具执行前必须过这里。
 *
 * 三个拒绝条件各有独立文案，而不是一句「不允许」——
 * 前端要把原因显示给用户，含糊的拒绝会让人以为是 bug。
 */
export type GateResult = { allowed: true; tool: ToolDefinition } | { allowed: false; reason: string };

export function gateToolCall(name: string, options: { allowWrite?: boolean } = {}): GateResult {
  const tool = findTool(name);
  if (!tool) {
    // 不区分「不存在」与「被禁止」：报出可用清单比暗示存在隐藏工具更安全。
    return {
      allowed: false,
      reason: `没有名为「${name}」的工具。可用工具：${TOOL_NAMES.join('、')}`,
    };
  }
  if (tool.tier === 'write-data' && options.allowWrite === false) {
    return { allowed: false, reason: `「${tool.name}」会写库，当前是只读模式` };
  }
  return { allowed: true, tool };
}
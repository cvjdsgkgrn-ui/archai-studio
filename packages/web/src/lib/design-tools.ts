export interface DesignTool {
  key: string;
  label: string;
  description: string;
}

/** 设计工具不是阶段：不参与八阶段完成度，只提供项目级画布。 */
// 场地已是 STAGES 第 1 阶段（stages.ts），这里不再重复注册。
export const DESIGN_TOOLS: readonly DesignTool[] = [];

export function designToolByKey(key: string): DesignTool | undefined {
  return DESIGN_TOOLS.find((tool) => tool.key === key);
}

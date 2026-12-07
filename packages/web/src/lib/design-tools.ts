export interface DesignTool {
  key: string;
  label: string;
  description: string;
}

/** 设计工具不是阶段：不参与八阶段完成度，只提供项目级画布。 */
export const DESIGN_TOOLS: readonly DesignTool[] = [
  {
    key: 'site',
    label: '场地',
    description:
      '项目级无限画布：不规则边界、内洞、出图范围与指北针。分区、体块、结构共用这一份场地。',
  },
];

export function designToolByKey(key: string): DesignTool | undefined {
  return DESIGN_TOOLS.find((tool) => tool.key === key);
}

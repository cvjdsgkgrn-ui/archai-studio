// 辩论的 AI 端口：未接入时服务用明确标注 offline 的模板。
export interface DebateAiPort {
  isOffline(): boolean;
  modelName(): string;
  debate(input: {
    direction: string;
    caseText: string;
    dimensions: string[];
  }): Promise<Record<string, unknown> | null>;
}

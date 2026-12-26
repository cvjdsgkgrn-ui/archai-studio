import type { DebateRoleSpec } from './debate-dims.js';

export interface DebateChatMessageInput {
  id: string;
  channel: 'group' | 'private';
  sender: 'user' | 'role' | 'generalist';
  roleId?: string;
  roleName: string;
  content: string;
  stance?: 'support' | 'oppose' | 'neutral';
  offline?: boolean;
  createdAt: string;
}

// 辩论的 AI 端口：未接入时服务用明确标注 offline 的模板。
export interface DebateAiPort {
  isOffline(): boolean;
  modelName(): string;
  debate(input: {
    direction: string;
    mode?: 'single' | 'ab';
    optionA?: string;
    optionB?: string;
    projectContext?: string;
    caseText: string;
    dimensions: string[];
    roles?: DebateRoleSpec[];
  }): Promise<Record<string, unknown> | null>;
  chat?(input: {
    channel: 'group' | 'private';
    direction: string;
    mode: 'single' | 'ab';
    optionA?: string;
    optionB?: string;
    projectContext: string;
    caseText: string;
    roles: DebateRoleSpec[];
    history: DebateChatMessageInput[];
    userMessage: string;
    targetRoleId?: string;
    currentResolution: string;
  }): Promise<
    | {
        replies: {
          roleId?: string;
          roleName: string;
          content: string;
          stance?: 'support' | 'oppose' | 'neutral';
        }[];
        updatedResolution?: string;
      }
    | null
  >;
}

// Agent 域：能力档位是结构性约束，不是提示词约定。
import { z } from 'zod';

/**
 * 四档能力。
 * - read：读数据，不改任何东西
 * - compute：只读算数，跑 core 的纯函数，不写库
 * - write-data：改用户数据（分区、体块参数、思维链）
 * - forbidden：永不开放——改算法、改代码、改模型地址、执行 shell、任意路径写盘
 */
export const CAPABILITY_TIERS = ['read', 'compute', 'write-data', 'forbidden'] as const;
export type CapabilityTier = (typeof CAPABILITY_TIERS)[number];

export const ToolSpecSchema = z.object({
  name: z.string().min(1).max(60),
  description: z.string().min(1).max(600),
  tier: z.enum(CAPABILITY_TIERS),
  parameters: z.record(z.string(), z.unknown()),
});

export type ToolSpec = z.infer<typeof ToolSpecSchema>;

/** 一步执行轨迹：前端要画「第几轮、调了什么、成没成」。 */
export const AgentStepSchema = z.object({
  round: z.number().int().positive(),
  tool: z.string(),
  args: z.record(z.string(), z.unknown()),
  ok: z.boolean(),
  result: z.unknown(),
});

export type AgentStep = z.infer<typeof AgentStepSchema>;

export const AgentRunSchema = z.object({
  projectId: z.number().int().positive().nullable(),
  question: z.string().trim().min(1).max(4000),
  history: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(4000) }))
    .max(10)
    .default([]),
});

export type AgentRunInput = z.infer<typeof AgentRunSchema>;

export const AgentResultSchema = z.object({
  reply: z.string(),
  steps: z.array(AgentStepSchema),
  rounds: z.number().int().nonnegative(),
  offline: z.boolean(),
  model: z.string(),
});

export type AgentResult = z.infer<typeof AgentResultSchema>;

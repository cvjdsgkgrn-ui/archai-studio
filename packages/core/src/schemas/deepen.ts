// 深化指令域：交给外部建模软件（SketchUp / Rhino / Revit）的执行契约。
// ADR-0010：深化 schema 是语义模型的派生视图，不是第二套模型。
// 本文件只声明「哪个体块、哪一层、要几个什么构件」，几何尺寸仍由 massing 算。
//
// 版本号与 bridge/archai_bridge/deepen.py 的产物同名（archai-deepen/1），但字段形状不同：
// 那边是 schema / levels / components，这边是 version / blocks / floors。
// 两边要对接前必须先统一，否则读端会少读字段而不报错。
import { z } from 'zod';

/** 正负零：level 固定写这个符号，elevation 是该层标高数值。 */
const DeepenDatumSchema = z
  .object({
    level: z.literal('±0.000'),
    elevation: z.number().finite(),
  })
  .refine((d) => d.elevation >= -100000 && d.elevation <= 100000, {
    message: '标高 elevation 超出允许范围：必须在 -100000 到 100000 之间',
    path: ['elevation'],
  });

/** 校核容差：四个字面量锁死，模型无权放宽自己的容差。 */
const DeepenToleranceSchema = z.object({
  areaPct: z.literal(5),
  heightPct: z.literal(5),
  coveragePct: z.literal(5),
  elevationMm: z.literal(50),
});

/** 构件：只报 id / 类型 / 数量，不做几何。 */
const DeepenComponentSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.string().min(1).max(40),
  qty: z.number().int().nonnegative(),
});

/** 一层：level 与 datum.level 同写法（±0.000 / +3.600），高度恒按毫米。 */
const DeepenFloorSchema = z.object({
  level: z.string().min(1).max(20),
  heightMm: z.number().finite(),
  components: z.array(DeepenComponentSchema),
});

/** 一个体块：floors 按建造顺序排列。 */
const DeepenBlockSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().min(1).max(80),
  floors: z.array(DeepenFloorSchema),
});

/**
 * 一条深化指令：声明终态，重跑幂等。
 * heightMm 与 tolerance.elevationMm 自带毫米后缀，不随 units 变。
 */
export const DeepenInstructionSchema = z.object({
  version: z.literal('archai-deepen/1'),
  projectId: z.string().min(1).max(40),
  units: z.enum(['mm', 'm']),
  datum: DeepenDatumSchema,
  tolerance: DeepenToleranceSchema,
  blocks: z.array(DeepenBlockSchema),
});

export type DeepenInstruction = z.infer<typeof DeepenInstructionSchema>;

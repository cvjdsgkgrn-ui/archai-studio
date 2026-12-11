// 阶段状态字面值的唯一来源。
// 别的模块判定进度时只引用这里，不要再写一份 'done' / 'pending' / 'needs-human'。
export const STAGE_STATUSES = ['done', 'pending', 'needs-human'] as const;

export type StageStatus = (typeof STAGE_STATUSES)[number];

const [COMPLETED] = STAGE_STATUSES;

/** 只有 done 算完成。 */
export function isComplete(status: StageStatus): boolean {
  return status === COMPLETED;
}

/** 只数 done，其余状态不计入。 */
export function countCompleted(list: readonly StageStatus[]): number {
  return list.filter(isComplete).length;
}

// 夹紧提示：core 归一化时把越界值改小/改大，必须把「你要什么、实际给了什么」带回去，
// 否则前端只看到数字悄悄变了，用户以为是自己算错。
//
// 这里只定义数据形状与记录方法；具体夹紧仍由各几何模块负责。

export interface ClampAdjustment {
  /** 分区 id 或体块 id；无法归属到单项时为空字符串。 */
  target: string;
  /** 字段名，如 mW / ox / insets。 */
  field: string;
  /** 用户提交的原值。 */
  requested: unknown;
  /** 后端实际采用的值。 */
  applied: unknown;
  /** 给用户看的一句中文理由。 */
  reason: string;
}

export function nearlyEqual(a: number, b: number, epsilon = 1e-6): boolean {
  return Math.abs(a - b) <= epsilon;
}

export function recordAdjustment(list: ClampAdjustment[], adjustment: ClampAdjustment): void {
  list.push(adjustment);
}

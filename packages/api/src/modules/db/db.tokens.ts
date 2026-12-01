// 打开结果（含 raw 句柄与路径）的令牌：迁移报告、备份、关闭钩子都要用它。
export const DB_OPEN_RESULT = 'DB_OPEN_RESULT';
// 运行配置与路径：由 DbModule 统一提供，避免各模块各自读环境变量。
export const CONFIG = 'CONFIG';
export const PATHS = 'PATHS';

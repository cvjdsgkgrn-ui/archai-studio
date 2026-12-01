// DI 令牌：仓储是「按请求拿 db 构造」的，用字符串令牌 + factory 注入，
// 避免把 BetterSQLite3Database 类型泄漏到模块装配层。
export const PROJECT_REPO = 'PROJECT_REPO';
export const DB_HANDLE = 'DB_HANDLE';

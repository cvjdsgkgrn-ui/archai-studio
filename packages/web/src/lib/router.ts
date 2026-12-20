// 路由：hash 路由 + 阶段记忆。
//
// 为什么用 hash 而不是 history API：静态托管时服务器对未知路径回退 index.html，
// 但 <a href> 与刷新要保证在任何部署形态下都对。hash 不需要服务端配合。
//
// 阶段记忆存 localStorage：用户从「体块」切到别的项目再切回来，应该回到体块。

import { STAGES } from '@archai/core';

export type SettingsSection = 'ai' | 'appearance' | 'data' | 'system';

export const SETTINGS_SECTION_META: Record<SettingsSection, { label: string; shortDesc: string }> = {
  ai: { label: 'AI 与模型', shortDesc: '出口、参数与本机网关' },
  appearance: { label: '外观与界面', shortDesc: '主题、密度与画布网格' },
  data: { label: '数据与备份', shortDesc: '整库导出、校验与还原' },
  system: { label: '系统与关于', shortDesc: '运行状态、诊断与更新' },
};

function parseSettingsSection(raw: string | undefined): SettingsSection {
  if (raw === 'ai' || raw === 'appearance' || raw === 'data' || raw === 'system') return raw;
  return 'ai';
}

export type Route =
  | { name: 'projects' }
  | { name: 'settings'; section?: SettingsSection }
  | { name: 'agent'; projectId: number | null }
  | { name: 'project'; projectId: number; stage: string };

const STAGE_PREFIX = 'archai:stage:';

const DEFAULT_STAGE = STAGES[0]?.key ?? 'site';

export function lastStage(projectId: number): string {
  try {
    return localStorage.getItem(STAGE_PREFIX + String(projectId)) || DEFAULT_STAGE;
  } catch {
    // 隐私模式下 localStorage 会抛；回落到默认阶段而不是崩。
    return DEFAULT_STAGE;
  }
}

export function rememberStage(projectId: number, stage: string): void {
  try {
    localStorage.setItem(STAGE_PREFIX + String(projectId), stage);
  } catch {
    /* 存不下就算了，不影响当前操作 */
  }
}

/**
 * 解析 hash。**未知输入一律回落到项目列表**，而不是抛错或白屏。
 *
 * 空 hash / 只有 #/ 都算项目列表；#/p/abc 这种非数字 id 也回落 ——
 * 用户手改地址栏时看到的应该是能操作的界面，不是错误页。
 */
export function parseRoute(hash: string = ''): Route {
  const raw = String(hash ?? '').replace(/^#\/?/, '').trim();
  if (!raw) return { name: 'projects' };
  const parts = raw.split('/').filter(Boolean);

  if (parts[0] === 'settings') {
    return { name: 'settings', section: parseSettingsSection(parts[1]) };
  }
  if (parts[0] === 'agent') {
    const id = parts[1] ? Number(parts[1]) : null;
    return { name: 'agent', projectId: id && Number.isInteger(id) ? id : null };
  }
  if (parts[0] === 'p' && parts[1]) {
    const projectId = Number(parts[1]);
    if (!Number.isInteger(projectId) || projectId <= 0) return { name: 'projects' };
    return { name: 'project', projectId, stage: parts[2] || lastStage(projectId) };
  }
  return { name: 'projects' };
}

function routeToHash(route: Route): string {
  switch (route.name) {
    case 'projects':
      return '#/';
    case 'settings':
      return route.section && route.section !== 'ai' ? `#/settings/${route.section}` : '#/settings';
    case 'agent':
      return route.projectId ? `#/agent/${route.projectId}` : '#/agent';
    case 'project':
      return `#/p/${route.projectId}/${route.stage}`;
  }
}

/** 导航。相同 hash 时手动派发事件，让订阅方仍能收到（否则点了没反应）。 */
export function navigate(route: Route): void {
  const target = routeToHash(route);
  if (location.hash === target) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return;
  }
  location.hash = target;
}

export const projectPath = (id: number, stage: string): string => `#/p/${id}/${stage}`;
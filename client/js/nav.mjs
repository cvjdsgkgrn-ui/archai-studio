// 路由与项目阶段记忆。
export function parseRoute(hash = location.hash) {
  const raw = String(hash || '').replace(/^#\/?/, '');
  if (!raw) return { name: 'projects' };
  const parts = raw.split('/').filter(Boolean);
  if (parts[0] === 'settings') return { name: 'settings' };
  if (parts[0] === 'p' && parts[1]) {
    const projectId = Number(parts[1]);
    if (!Number.isInteger(projectId)) return { name: 'projects' };
    return { name: 'project', projectId, stage: parts[2] || lastStage(projectId) };
  }
  return { name: 'projects' };
}

export function navigate(path) {
  const target = path.startsWith('#') ? path : `#${path}`;
  if (location.hash === target) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return;
  }
  location.hash = target;
}

export function projectPath(id, stage) {
  return `#/p/${id}/${stage}`;
}

export function lastStage(projectId) {
  try {
    return localStorage.getItem(`archai:stage:${projectId}`) || 'brief';
  } catch {
    return 'brief';
  }
}

export function rememberStage(projectId, stage) {
  try { localStorage.setItem(`archai:stage:${projectId}`, stage); } catch { /* ignore */ }
}

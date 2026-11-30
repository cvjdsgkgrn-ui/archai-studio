// 应用外壳：路由、顶栏、阶段导航、主题与视图装配。
import { api } from './api.mjs';
import { $, $$, esc, relTime, toast, emptyState } from './ui.mjs';
import { parseRoute, navigate, rememberStage } from './nav.mjs';
import { initMemo, setMemoProject, setMemoCount } from './views/memo.mjs';
import { renderProjects } from './views/projects.mjs';
import { renderBrief } from './views/brief.mjs';
import { renderCases } from './views/cases.mjs';
import { renderDebate } from './views/debate.mjs';
import { renderZoning } from './views/zoning.mjs';
import { renderMassing } from './views/massing.mjs';
import { renderStyle } from './views/style.mjs';
import { renderChain } from './views/chain.mjs';
import { renderAssets } from './views/assets.mjs';
import { renderSettings, applyTheme } from './views/settings.mjs';
import { renderAgent } from './views/agent.mjs';
import { isDesktop, offlineHint, offlineTitle } from './env.mjs';

const state = {
  meta: null,
  settings: null,
  project: null,
  overview: null,
};

const VIEWS = {
  brief: renderBrief,
  cases: renderCases,
  debate: renderDebate,
  zoning: renderZoning,
  massing: renderMassing,
  style: renderStyle,
  chain: renderChain,
  assets: renderAssets,
  agent: renderAgent,
};

let renderToken = 0;

function setChrome({ project = null, subtitle = '' } = {}) {
  const ctx = $('#top-context');
  const rail = $('#rail');
  const shell = $('.shell');
  document.querySelectorAll('.stage-item').forEach((el) => el.classList.remove('is-active'));

  if (project) {
    ctx.innerHTML = `<span class="project-name">${esc(project.name)}</span><span class="project-meta">${esc(subtitle)}</span>`;
    document.title = `${project.name} · ArchAI Studio`;
  } else {
    ctx.innerHTML = `<span class="project-name">${esc(subtitle || '本地设计工作台')}</span>`;
    rail.innerHTML = '';
    shell.classList.add('no-rail');
    document.title = 'ArchAI Studio';
    return;
  }

  shell.classList.remove('no-rail');
  const stages = state.meta?.stages || [];
  const done = state.overview?.stages || {};
  const current = parseRoute().stage;
  const doneCount = stages.filter((s) => done[s.key]).length;
  rail.innerHTML = `
    <p class="rail-title">Workflow</p>
    ${stages.map((s) => `<a class="stage-item ${s.key === current ? 'is-active' : ''} ${done[s.key] ? 'is-done' : ''}"
        href="#/p/${project.id}/${s.key}" data-stage="${s.key}">
      <span class="idx">${String(s.index).padStart(2, '0')}</span>
      <span class="label">${esc(s.label)}</span>
      <span class="done" aria-label="${done[s.key] ? '已完成' : ''}"></span>
    </a>`).join('')}
    <div class="rail-sep"></div>
    <div class="rail-foot">
      <strong>${doneCount} / ${stages.length}</strong> 步已有产物<br>
      项目 #${project.id} · 数据存在本机
    </div>`;
}

async function route() {
  const token = ++renderToken;
  const parsed = parseRoute();
  const view = $('#view');

  if (parsed.name === 'projects') {
    state.project = null;
    state.overview = null;
    setMemoProject(null);
    setMemoCount(0);
    setChrome({ subtitle: '项目索引 · 本地工作台' });
    await renderProjects(view);
    return;
  }

  if (parsed.name === 'agent') {
    // 带项目就载入项目上下文，不带也能用（只是少一份任务书在提示里）
    if (parsed.projectId) {
      try {
        const overview = await api.get(`/projects/${parsed.projectId}/overview`);
        state.project = overview.project;
        state.overview = overview;
        setMemoProject(state.project.id);
      } catch { state.project = null; state.overview = null; }
    } else {
      state.project = null;
      state.overview = null;
    }
    setChrome(state.project ? { project: state.project, subtitle: 'Agent' } : { subtitle: 'Agent · 一句话派活' });
    await renderAgent(view, state);
    return;
  }

  if (parsed.name === 'settings') {
    state.project = null;
    state.overview = null;
    setMemoProject(null);
    setChrome({ subtitle: '设置' });
    await renderSettings(view, state);
    return;
  }

  view.innerHTML = '<div class="empty"><span class="spinner"></span><p style="margin-top:10px">打开项目…</p></div>';
  let project;
  let overview;
  try {
    [project, overview] = await Promise.all([
      api.get(`/projects/${parsed.projectId}`),
      api.get(`/projects/${parsed.projectId}/overview`),
    ]);
  } catch (err) {
    if (token !== renderToken) return;
    toast(err.message, 'error');
    navigate('/');
    return;
  }
  if (token !== renderToken) return;

  state.project = overview.project || project;
  state.overview = overview;
  const subtitle = `${overview.counts.cases} 案例 · ${overview.counts.zonings} 分区 · ${relTime(state.project.updated_at || state.project.created_at)}`;
  setChrome({ project: state.project, subtitle });
  setMemoProject(state.project.id);
  setMemoCount(overview.counts.memos || 0);

  const stage = VIEWS[parsed.stage] ? parsed.stage : 'brief';
  rememberStage(state.project.id, stage);
  if (stage !== parsed.stage) {
    navigate(`/p/${state.project.id}/${stage}`);
    return;
  }

  view.innerHTML = '';
  try {
    await VIEWS[stage](view, state);
  } catch (err) {
    console.error(err);
    view.innerHTML = emptyState({
      title: '这一页没能渲染',
      body: err.message || '未知错误',
      action: '<button class="btn" id="reload">重新加载</button>',
    });
    $('#reload')?.addEventListener('click', route);
  }
  window.scrollTo(0, 0);
}

function cycleTheme() {
  const order = ['auto', 'light', 'dark'];
  const current = document.documentElement.dataset.theme || 'auto';
  const next = order[(order.indexOf(current) + 1) % order.length];
  applyTheme(next);
  const labels = { auto: '跟随系统', light: '浅色图纸', dark: '深色' };
  toast(`主题：${labels[next]}`);
}

async function boot() {
  initMemo();
  $('#btn-theme').addEventListener('click', cycleTheme);
  window.addEventListener('hashchange', route);

  try {
    const [meta, settings] = await Promise.all([api.get('/meta'), api.get('/settings')]);
    state.meta = meta;
    state.settings = settings;
  } catch (err) {
    $('#view').innerHTML = emptyState({
      title: offlineTitle,
      body: err.code === 'offline' ? offlineHint : err.message,
      action: isDesktop ? '' : '<button class="btn" id="retry-boot">重试连接</button>',
    });
    if (isDesktop) return;
    $('#retry-boot')?.addEventListener('click', () => boot());
    return;
  }

  const stored = (() => { try { return localStorage.getItem('archai:theme'); } catch { return null; } })();
  applyTheme(stored || state.settings?.ui?.theme || 'auto');

  // 顶栏在项目外的说明
  if (!location.hash) location.hash = '#/';
  await route();
}

boot();
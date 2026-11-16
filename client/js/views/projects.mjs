// 项目索引页：新建、打开、删除。
import { api, fileUrl } from '../api.mjs';
import { $, $$, esc, fmtDate, relTime, toast, confirmDialog, busy, emptyState } from '../ui.mjs';
import { navigate } from '../nav.mjs';

function projectCard(p, i) {
  return `<article class="project-card" data-id="${p.id}">
    <a href="#/p/${p.id}/${'brief'}" class="stretched" aria-label="打开项目 ${esc(p.name)}"></a>
    <span class="idx">P-${String(i + 1).padStart(2, '0')}</span>
    <h3>${esc(p.name)}</h3>
    <p class="excerpt">${esc(p.brief || '还没有填写任务书。')}</p>
    <div class="foot">
      <span>${p.case_count || 0} 案例</span>
      <span>·</span>
      <span>${p.zoning_count || 0} 分区</span>
      <span class="spacer"></span>
      <span>${relTime(p.updated_at || p.created_at)}</span>
      <a class="btn ghost icon sm" href="${fileUrl.package(p.id)}" title="导出成果包" aria-label="导出成果包" data-pack="${p.id}">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v9m0 0l-3-3m3 3l3-3M4 15h12" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>
      </a>
      <button class="btn ghost icon sm del" type="button" data-del="${p.id}" title="删除项目" aria-label="删除项目">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 6h10M8 6V4h4v2M7 6l.6 10h4.8L13 6" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>
      </button>
    </div>
  </article>`;
}

function newProjectDialog() {
  const dialog = document.getElementById('dialog');
  dialog.innerHTML = `
    <form method="dialog">
      <div class="dialog-head">
        <h3>新建项目</h3>
        <p>项目是全部产物的根：任务书、案例、分区、体块都会归到它下面。</p>
      </div>
      <div class="dialog-body">
        <label class="field">
          <span class="field-label">项目名称</span>
          <input class="input" name="name" placeholder="例如：街角小剧场" required autocomplete="off">
        </label>
        <label class="field">
          <span class="field-label">设计任务 <span class="field-hint">可稍后补</span></span>
          <textarea class="textarea" name="brief" rows="3" placeholder="功能、面积、层数要求…"></textarea>
        </label>
        <label class="field">
          <span class="field-label">基地条件 <span class="field-hint">尺寸写进来，分区会自动按比例算</span></span>
          <textarea class="textarea" name="site" rows="2" placeholder="例如：城市街角，南侧临街，基地 40×25m"></textarea>
        </label>
      </div>
      <div class="dialog-foot">
        <button class="btn" type="button" data-close>取消</button>
        <button class="btn primary" type="submit">创建并打开</button>
      </div>
    </form>`;
  const form = dialog.querySelector('form');
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { dialog.innerHTML = ''; }, { once: true });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type="submit"]');
    const data = new FormData(form);
    const name = String(data.get('name') || '').trim();
    if (!name) return;
    const restore = busy(btn, '创建中…');
    try {
      const project = await api.post('/projects', {
        name,
        brief: String(data.get('brief') || ''),
        site: String(data.get('site') || ''),
      });
      dialog.close();
      navigate(`/p/${project.id}/brief`);
    } catch (err) {
      toast(err.message, 'error');
      restore();
    }
  });
  dialog.showModal();
  dialog.querySelector('input[name="name"]').focus();
}

export async function renderProjects(root) {
  root.innerHTML = `
    <div class="page-head">
      <p class="eyebrow">Project index</p>
      <h1>项目</h1>
      <p class="lede">每个项目是一条完整的设计推导链：任务书 → 案例 → 辩论 → 分区 → 体块 → 风格 → 思维链。数据都存在本机。</p>
    </div>
    <div id="project-list">${`<div class="project-grid">${'<div class="skeleton" style="height:186px"></div>'.repeat(3)}</div>`}</div>`;

  let projects = [];
  try {
    projects = await api.get('/projects');
  } catch (err) {
    $('#project-list').innerHTML = emptyState({ title: '读取失败', body: err.message });
    return;
  }

  const host = $('#project-list');
  if (!projects.length) {
    host.innerHTML = `<div class="empty" style="padding:56px 24px">
      <h3>还没有项目</h3>
      <p>从一个具体的任务开始，比先搭框架更有用。填上名称和基地条件就能开始。</p>
      <button class="btn primary" id="new-project">新建第一个项目</button>
    </div>`;
    $('#new-project').addEventListener('click', newProjectDialog);
    return;
  }

  host.innerHTML = `
    <div class="project-grid">
      ${projects.map(projectCard).join('')}
      <button class="project-card add" id="new-project" type="button">
        <span class="plus" aria-hidden="true">＋</span>
        <span>新建项目</span>
      </button>
    </div>
    <p class="faint small" style="margin-top:18px">共 ${projects.length} 个项目 · 最近更新 ${fmtDate(projects[0].updated_at || projects[0].created_at, true)}</p>`;

  $('#new-project').addEventListener('click', newProjectDialog);

  $$('[data-del]', host).forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const card = btn.closest('.project-card');
      const name = card.querySelector('h3').textContent;
      const ok = await confirmDialog({
        title: `删除「${name}」？`,
        body: '项目下的案例、分区、体块、思维链和附件会一并删除，无法撤销。',
        confirmText: '删除项目',
        danger: true,
      });
      if (!ok) return;
      try {
        await api.del(`/projects/${btn.dataset.del}`);
        toast('项目已删除');
        renderProjects(root);
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });
}

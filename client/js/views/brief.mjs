// 第 1 步：任务书与基地。附件可直接上传，文本类可插入正文。
import { api, fileUrl } from '../api.mjs';
import {
  $, $$, esc, toast, busy, confirmDialog, fmtBytes, fmtDate, emptyState,
} from '../ui.mjs';
import { navigate } from '../nav.mjs';

const STREETS = [
  ['south', '南侧临街'], ['north', '北侧临街'], ['east', '东侧临街'], ['west', '西侧临街'], ['', '不临街 / 未知'],
];

function attachmentRow(a) {
  const ext = (a.name.split('.').pop() || '').slice(0, 4).toLowerCase();
  const canInsert = ['text', 'txt', 'pdf', 'docx'].includes(a.kind) || /\.(txt|md|csv|pdf|docx)$/i.test(a.name);
  const insertLabel = ['pdf', 'docx'].includes(a.kind) || /\.(pdf|docx)$/i.test(a.name) ? '抽取正文' : '插入正文';
  return `<div class="att-item" data-att="${a.id}">
    <span class="att-icon">${esc(ext || 'file')}</span>
    <div class="main">
      <div class="name"><a href="${fileUrl.attachment(a.id)}" target="_blank" rel="noopener">${esc(a.name)}</a></div>
      <div class="meta">${esc(a.kind)} · ${fmtBytes(a.size)} · ${fmtDate(a.created_at)}${a.kind === 'image' ? ' · 图片文字需 OCR' : ''}</div>
    </div>
    <div class="btn-row">
      ${canInsert ? `<button class="btn sm" type="button" data-insert="${a.id}">${insertLabel}</button>` : ''}
      <a class="btn ghost sm" href="${fileUrl.attachment(a.id, true)}">下载</a>
      <button class="btn ghost icon sm danger" type="button" data-remove="${a.id}" title="删除附件" aria-label="删除附件">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" stroke="currentColor" stroke-width="1.3"/></svg>
      </button>
    </div>
  </div>`;
}

export async function renderBrief(root, state) {
  const p = state.project;
  const site = p.site_data || {};
  const stages = state.overview?.stages || {};

  root.innerHTML = `
    <div class="page-head">
      <p class="eyebrow">Stage 01 · Brief</p>
      <h1>任务书</h1>
      <p class="lede">把要求写成能判断的句子：要什么功能、多大面积、基地什么条件。后面所有生成都以此为上下文。</p>
    </div>

    <div class="panel-grid">
      <div>
        <form id="brief-form" class="card">
          <div class="card-head">
            <div>
              <h3>基本信息</h3>
              <div class="sub" id="save-state">所有修改需保存后才会进入后续步骤</div>
            </div>
          </div>

          <label class="field">
            <span class="field-label">项目名称</span>
            <input class="input" name="name" value="${esc(p.name)}" maxlength="80" required>
          </label>

          <label class="field">
            <span class="field-label">设计任务 <span class="field-hint">功能、面积、层数、使用人群</span></span>
            <textarea class="textarea" name="brief" rows="8" placeholder="例如：300 座小剧场 + 100 座黑匣子 + 排练厅 + 咖啡厅；总建筑面积约 1800 m²…">${esc(p.brief)}</textarea>
          </label>

          <label class="field">
            <span class="field-label">基地条件 <span class="field-hint">方位、周边、红线、高差</span></span>
            <textarea class="textarea" name="site" rows="4" placeholder="例如：城市主干道街角地块，南侧临街，北侧住宅，西侧公园，基地 40×25m…">${esc(p.site)}</textarea>
          </label>

          <div class="form-grid">
            <label class="field">
              <span class="field-label">用地宽度 <span class="field-hint">m</span></span>
              <input class="input mono" type="number" min="1" step="0.1" name="width" value="${site.width ?? ''}" placeholder="40">
            </label>
            <label class="field">
              <span class="field-label">用地进深 <span class="field-hint">m</span></span>
              <input class="input mono" type="number" min="1" step="0.1" name="depth" value="${site.depth ?? ''}" placeholder="25">
            </label>
            <label class="field">
              <span class="field-label">用地面积 <span class="field-hint">m²，留空自动算</span></span>
              <input class="input mono" type="number" min="1" step="1" name="area" value="${site.area ?? ''}" placeholder="1000">
            </label>
            <label class="field">
              <span class="field-label">主要临街面</span>
              <select class="select" name="street">
                ${STREETS.map(([v, label]) => `<option value="${v}" ${String(site.street || '') === v ? 'selected' : ''}>${label}</option>`).join('')}
              </select>
            </label>
          </div>

          <div class="btn-row" style="margin-top:6px">
            <button class="btn primary" type="submit">保存任务书</button>
            <button class="btn" type="button" id="go-next">下一步：案例 →</button>
            <span class="spacer"></span>
            <span class="faint small" id="saved-hint">${p.updated_at ? `上次保存 ${fmtDate(p.updated_at, true)}` : ''}</span>
          </div>
        </form>

        <section class="card" style="margin-top:14px">
          <div class="card-head">
            <div>
              <h3>任务书附件</h3>
              <div class="sub">图片、PDF、Word、文本都可以；文本附件、文字型 PDF 与 .docx 可一键抽正文（扫描件与 .doc 会明确提示做不到）。</div>
            </div>
            <span class="spacer"></span>
            <label class="btn sm">
              选择文件
              <input id="att-input" type="file" multiple hidden accept=".pdf,.doc,.docx,.txt,.md,.csv,.png,.jpg,.jpeg,.webp">
            </label>
          </div>
          <div class="dropzone" id="dropzone">把文件拖到这里，或点右上角「选择文件」</div>
          <div id="att-list" style="margin-top:8px"></div>
        </section>
      </div>

      <aside class="stack">
        <div class="card">
          <h3 style="font-size:13px;margin-bottom:10px">这一步的判断标准</h3>
          <ul style="margin:0;padding-left:18px;color:var(--muted);font-size:12.5px;line-height:1.8">
            <li>任务书里有没有可量化的面积或座位数</li>
            <li>基地尺寸是否明确（分区和体块都靠它）</li>
            <li>临街面写清楚，主入口才有依据</li>
          </ul>
        </div>

        <div class="stats cols-2">
          <div class="stat"><div class="k">案例</div><div class="v">${state.overview?.counts?.cases ?? 0}</div></div>
          <div class="stat"><div class="k">分区</div><div class="v">${state.overview?.counts?.zonings ?? 0}</div></div>
          <div class="stat"><div class="k">体块</div><div class="v">${state.overview?.counts?.massings ?? 0}</div></div>
          <div class="stat"><div class="k">记录</div><div class="v">${state.overview?.counts?.chain ?? 0}</div></div>
        </div>

        <div class="card">
          <h3 style="font-size:13px;margin-bottom:10px">阶段进度</h3>
          ${(state.meta?.stages || []).map((s) => `
            <div class="list-item" style="padding:7px 0;border:0;cursor:default" title="${esc(s.done || '')}">
              <span class="mono faint" style="width:18px">${String(s.index).padStart(2, '0')}</span>
              <span class="main title" style="font-weight:400">${esc(s.label)}</span>
              ${stages[s.key] ? '<span class="tag green">有</span>' : '<span class="tag">—</span>'}
            </div>`).join('')}
        </div>
      </aside>
    </div>`;

  const form = $('#brief-form');
  const saveState = $('#save-state');
  let dirty = false;
  const markDirty = () => {
    dirty = true;
    saveState.textContent = '有未保存的修改';
    saveState.style.color = 'var(--amber)';
  };
  form.addEventListener('input', markDirty);

  const payload = () => {
    const data = new FormData(form);
    const val = (k) => String(data.get(k) ?? '').trim();
    const width = Number(val('width'));
    const depth = Number(val('depth'));
    const area = Number(val('area'));
    return {
      name: val('name'),
      brief: String(data.get('brief') || ''),
      site: String(data.get('site') || ''),
      site_data: {
        width: width || 0,
        depth: depth || 0,
        area: area || (width && depth ? width * depth : 0),
        street: val('street'),
      },
    };
  };

  const save = async (silent = false) => {
    const body = payload();
    if (!body.name) { toast('项目名称不能为空', 'error'); return false; }
    try {
      const updated = await api.patch(`/projects/${p.id}`, body);
      state.project = updated;
      dirty = false;
      saveState.textContent = '已保存';
      saveState.style.color = 'var(--green)';
      $('#saved-hint').textContent = `上次保存 ${fmtDate(updated.updated_at, true)}`;
      if (!silent) toast('任务书已保存');
      return true;
    } catch (err) {
      toast(err.message, 'error');
      return false;
    }
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type="submit"]');
    const restore = busy(btn, '保存中…');
    await save();
    restore();
  });

  document.addEventListener('keydown', function onKey(e) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      save();
    }
    if (!document.contains(form)) document.removeEventListener('keydown', onKey);
  });

  $('#go-next').addEventListener('click', async () => {
    if (dirty) {
      const ok = await save(true);
      if (!ok) return;
    }
    navigate(`/p/${p.id}/cases`);
  });

  // ---------- 附件 ----------
  const listHost = $('#att-list');
  let attachments = [];
  const paint = () => {
    listHost.innerHTML = attachments.length
      ? attachments.map(attachmentRow).join('')
      : '<p class="faint small" style="padding:8px 0">还没有附件。</p>';
    $$('[data-remove]', listHost).forEach((btn) => btn.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: '删除这个附件？', body: '文件会从本地数据目录移除。', confirmText: '删除', danger: true });
      if (!ok) return;
      try {
        await api.del(`/attachments/${btn.dataset.remove}`);
        attachments = attachments.filter((a) => String(a.id) !== btn.dataset.remove);
        paint();
        toast('附件已删除');
      } catch (err) { toast(err.message, 'error'); }
    }));
    $$('[data-insert]', listHost).forEach((btn) => btn.addEventListener('click', async () => {
      const id = btn.dataset.insert;
      try {
        const res = await fetch(fileUrl.attachmentText(id));
        const payload = await res.text();
        if (!res.ok) {
          let message = payload;
          try { message = JSON.parse(payload).error || payload; } catch { /* 保持原文 */ }
          throw new Error(message);
        }
        const brief = form.querySelector('[name="brief"]');
        brief.value = `${brief.value.trim()}\n\n${payload}`.trim();
        markDirty();
        toast('已插入正文，记得保存');
      } catch (err) { toast(err.message, 'error'); }
    }));
  };

  try {
    attachments = await api.get(`/projects/${p.id}/attachments`);
  } catch { attachments = []; }
  paint();

  const upload = async (files) => {
    const list = [...files];
    if (!list.length) return;
    const zone = $('#dropzone');
    for (const file of list) {
      zone.textContent = `上传中：${file.name}`;
      try {
        const saved = await api.upload(`/projects/${p.id}/attachments`, file);
        attachments.unshift(saved);
        paint();
      } catch (err) {
        toast(`${file.name}：${err.message}`, 'error');
      }
    }
    zone.textContent = '把文件拖到这里，或点右上角「选择文件」';
  };

  $('#att-input').addEventListener('change', (e) => { upload(e.target.files); e.target.value = ''; });
  const zone = $('#dropzone');
  ['dragenter', 'dragover'].forEach((ev) => zone.addEventListener(ev, (e) => {
    e.preventDefault(); zone.classList.add('is-over');
  }));
  ['dragleave', 'drop'].forEach((ev) => zone.addEventListener(ev, (e) => {
    e.preventDefault(); zone.classList.remove('is-over');
  }));
  zone.addEventListener('drop', (e) => { if (e.dataTransfer?.files) upload(e.dataTransfer.files); });
}

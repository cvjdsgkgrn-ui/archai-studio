// 第 2 步：案例。网页抓取 → 正文与图片 → 自动分类 → 故事板。
import { api, fileUrl } from '../api.mjs';
import {
  $, $$, esc, toast, busy, confirmDialog, fmtDate, emptyState, loading,
} from '../ui.mjs';

let selectedId = null;

function caseRow(c) {
  return `<div class="list-item ${String(c.id) === String(selectedId) ? 'is-active' : ''}" data-case="${c.id}">
    <div class="main">
      <div class="title">${esc(c.title)}</div>
      <div class="meta">
        <span>${esc(c.source || '手动录入')}</span>
        <span>·</span>
        <span>${c.image_count || 0} 图</span>
        <span>·</span>
        <span>${fmtDate(c.created_at)}</span>
      </div>
    </div>
    <div class="tag-row" style="flex:none">
      ${c.category_shape ? `<span class="tag mono">${esc(c.category_shape)}</span>` : ''}
    </div>
  </div>`;
}

function imageCard(img) {
  const source = img.group_source === 'person' ? '人工' : '自动';
  const clue = img.group_source === 'person'
    ? (img.group_history?.slice(-1)[0]
      ? `${img.group_history.slice(-1)[0].from} → ${img.group_history.slice(-1)[0].to}`
      : '已人工确认')
    : (img.group_reason || '无关键词线索');
  const title = `${source}判定 · ${clue}`;
  return `<figure class="thumb" data-img="${img.id}">
    <img src="${fileUrl.image(img.id)}" alt="${esc(img.alt || '案例图片')}" loading="lazy">
    <div class="thumb-tools">
      <select data-group="${img.id}" aria-label="图片分组" title="${esc(title)}">
        ${['场地图', '体块图', '平面图', '空间图', '细部图', '未归类'].map((g) => `<option ${g === img.group_type ? 'selected' : ''}>${g}</option>`).join('')}
      </select>
      <span class="tag" style="font-size:10px" title="${esc(title)}">${img.group_source === 'person' ? '人' : '机'}</span>
      <a href="${fileUrl.image(img.id)}" target="_blank" rel="noopener" title="查看原图">看</a>
      <button type="button" data-img-del="${img.id}" title="移除">×</button>
    </div>
  </figure>`;
}

function storyboardHtml(sb) {
  if (!sb?.groups?.length) return '<p class="faint small">这篇案例没有提取到图片。</p>';
  const judging = sb.judging || {};
  const head = `<div class="tag-row" style="margin-bottom:10px">
    <span class="tag">共 ${sb.total} 张</span>
    <span class="tag ${sb.ungrouped ? '' : 'green'}">未归类 ${sb.ungrouped ?? 0}</span>
    <span class="tag">人工改判 ${judging.corrected ?? 0}</span>
    <span class="tag">待复核 ${judging.pending ?? 0}</span>
  </div>
  ${sb.ungrouped
    ? '<p class="faint small" style="margin:0 0 10px">未归类的图：下拉里选一个组，改过的会标「人」，下次复看能看出当初错在哪。</p>'
    : ''}`;
  return head + sb.groups.map((g) => `
    <div class="storyboard-group">
      <h4>${esc(g.label)} <span class="count">${g.images.length}</span></h4>
      <div class="thumbs">${g.images.map(imageCard).join('')}</div>
    </div>`).join('');
}

function manualDialog(projectId, onCreated) {
  const dialog = document.getElementById('dialog');
  dialog.innerHTML = `
    <form method="dialog">
      <div class="dialog-head">
        <h3>手动添加案例</h3>
        <p>适合书里的案例或还没上线的项目：填标题和一段描述即可。</p>
      </div>
      <div class="dialog-body">
        <label class="field"><span class="field-label">标题</span><input class="input" name="title" required placeholder="项目名 / 建筑师"></label>
        <label class="field"><span class="field-label">链接 <span class="field-hint">可选</span></span><input class="input" name="url" placeholder="https://"></label>
        <label class="field"><span class="field-label">描述 <span class="field-hint">体量、功能组织、材料</span></span><textarea class="textarea" name="content" rows="5" placeholder="这个案例最值得借鉴的是什么？"></textarea></label>
      </div>
      <div class="dialog-foot">
        <button class="btn" type="button" data-close>取消</button>
        <button class="btn primary" type="submit">添加并分类</button>
      </div>
    </form>`;
  const form = dialog.querySelector('form');
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { dialog.innerHTML = ''; }, { once: true });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type="submit"]');
    const data = new FormData(form);
    const restore = busy(btn, '添加中…');
    try {
      const cas = await api.post(`/projects/${projectId}/cases`, {
        title: String(data.get('title') || ''),
        url: String(data.get('url') || ''),
        content: String(data.get('content') || ''),
      });
      selectedId = cas.id;
      dialog.close();
      toast('案例已添加');
      onCreated?.();
    } catch (err) {
      toast(err.message, 'error');
      restore();
    }
  });
  dialog.showModal();
  dialog.querySelector('input[name="title"]').focus();
}

async function renderDetail(host, state, caseId, onChanged) {
  host.innerHTML = loading('读取案例…');
  let detail;
  try {
    detail = await api.get(`/cases/${caseId}`);
  } catch (err) {
    host.innerHTML = emptyState({ title: '读取失败', body: err.message });
    return;
  }
  const dims = state.meta;
  host.innerHTML = `
    <div class="card">
      <div class="card-head">
        <div style="min-width:0">
          <h3>${esc(detail.title)}</h3>
          <div class="sub">
            ${detail.url ? `<a href="${esc(detail.url)}" target="_blank" rel="noopener noreferrer">${esc(detail.source || detail.url)}</a>` : '手动录入'}
            · ${fmtDate(detail.created_at, true)}
          </div>
        </div>
        <span class="spacer"></span>
        <div class="btn-row">
          <button class="btn sm" id="reclassify">重新分类</button>
          <button class="btn ghost sm danger" id="case-del">删除</button>
        </div>
      </div>

      <div class="form-grid" style="margin-bottom:10px">
        <label class="field" style="margin:0">
          <span class="field-label">外形结构</span>
          <select class="select" id="shape-sel">
            <option value="">待定</option>
            ${dims.shapeDims.map((d) => `<option ${d === detail.category_shape ? 'selected' : ''}>${esc(d)}</option>`).join('')}
          </select>
        </label>
        <label class="field" style="margin:0">
          <span class="field-label">功能组织</span>
          <select class="select" id="fn-sel">
            <option value="">待定</option>
            ${dims.functionDims.map((d) => `<option ${d === detail.category_function ? 'selected' : ''}>${esc(d)}</option>`).join('')}
          </select>
        </label>
      </div>

      <div id="case-content">
        <p class="small muted" style="white-space:pre-wrap;line-height:1.75">${esc((detail.content || '（无正文）').slice(0, 700))}${(detail.content || '').length > 700 ? '…' : ''}</p>
        ${(detail.content || '').length > 700 ? '<button class="btn ghost sm" id="expand-content" style="margin-top:6px">展开全文</button>' : ''}
      </div>

      <div class="section-title" style="margin:22px 0 6px">
        <h2 style="font-size:13px">图片故事板</h2>
        <span class="count">${detail.images.length}</span>
      </div>
      <div id="storyboard">${storyboardHtml(detail.storyboard)}</div>
    </div>`;

  $('#reclassify').addEventListener('click', async (e) => {
    const restore = busy(e.currentTarget, '分类中…');
    try {
      await api.post(`/cases/${caseId}/classify`, {});
      toast('已重新分类');
      onChanged?.();
    } catch (err) { toast(err.message, 'error'); restore(); }
  });

  $('#case-del').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: '删除这篇案例？',
      body: '案例正文与图片记录会一起删除，已缓存的图片文件也由服务端清理。',
      confirmText: '删除', danger: true,
    });
    if (!ok) return;
    try {
      await api.del(`/cases/${caseId}`);
      selectedId = null;
      toast('案例已删除');
      onChanged?.();
    } catch (err) { toast(err.message, 'error'); }
  });

  const syncCategory = async () => {
    try {
      await api.patch(`/cases/${caseId}`, {
        category_shape: $('#shape-sel').value,
        category_function: $('#fn-sel').value,
      });
      toast('分类已更新');
      onChanged?.();
    } catch (err) { toast(err.message, 'error'); }
  };
  $('#shape-sel').addEventListener('change', syncCategory);
  $('#fn-sel').addEventListener('change', syncCategory);

  const expand = $('#expand-content');
  if (expand) expand.addEventListener('click', () => {
    $('#case-content').innerHTML = `<p class="small muted" style="white-space:pre-wrap;line-height:1.75">${esc(detail.content)}</p>`;
  });

  // 图片：换组 / 删除 / 加载失败提示
  $$('.thumb img', host).forEach((img) => {
    img.addEventListener('error', () => {
      const fig = img.closest('.thumb');
      img.remove();
      const fb = document.createElement('div');
      fb.className = 'fallback';
      fb.textContent = '图片加载失败，可点开原图查看';
      fig.prepend(fb);
    });
  });
  $$('[data-group]', host).forEach((sel) => sel.addEventListener('change', async () => {
    try {
      await api.patch(`/images/${sel.dataset.group}`, { group_type: sel.value });
      toast('已移动到「' + sel.value + '」');
      renderDetail(host, state, caseId, onChanged);
    } catch (err) { toast(err.message, 'error'); }
  }));
  $$('[data-img-del]', host).forEach((btn) => btn.addEventListener('click', async () => {
    try {
      await api.del(`/images/${btn.dataset.imgDel}`);
      toast('图片已移除');
      renderDetail(host, state, caseId, onChanged);
    } catch (err) { toast(err.message, 'error'); }
  }));
}

export async function renderCases(root, state) {
  const p = state.project;
  root.innerHTML = `
    <div class="page-head">
      <p class="eyebrow">Stage 02 · References</p>
      <h1>案例</h1>
      <p class="lede">收集能支撑判断的参考。抓取会自动提取正文和图片，并按图组归档，方便做故事板。</p>
    </div>

    <div class="card" style="margin-bottom:16px">
      <form id="fetch-form" class="btn-row" style="align-items:flex-end">
        <label class="field" style="flex:1;margin:0;min-width:240px">
          <span class="field-label">网页链接 <span class="field-hint">ArchDaily / gooood / 事务所官网</span></span>
          <input class="input" name="url" type="url" placeholder="https://www.gooood.cn/…" required>
        </label>
        <button class="btn primary" type="submit">抓取</button>
        <button class="btn" type="button" id="manual-add">手动添加</button>
      </form>
      <p class="faint small" style="margin-top:8px">只抓取公开网页；本机与内网地址会被拦截。图片在浏览时自动缓存到本地。</p>
    </div>

    <div class="panel-grid">
      <div class="list" id="case-list">${loading('读取案例…')}</div>
      <div id="case-detail">${emptyState({ title: '选择一篇案例', body: '左边点开任意一篇，查看正文、分类和图片故事板。' })}</div>
    </div>`;

  const listHost = $('#case-list');
  const detailHost = $('#case-detail');

  const loadList = async () => {
    let cases;
    try {
      cases = await api.get(`/projects/${p.id}/cases`);
    } catch (err) {
      listHost.innerHTML = emptyState({ title: '读取失败', body: err.message });
      return;
    }
    if (!cases.length) {
      listHost.innerHTML = emptyState({ title: '还没有案例', body: '贴一个链接，或手动录入一个你熟悉的项目。' });
      detailHost.innerHTML = emptyState({ title: '先添加一篇案例', body: '案例会出现在这里，并自动生成图片故事板。' });
      return;
    }
    if (!selectedId || !cases.some((c) => c.id === selectedId)) selectedId = cases[0].id;
    listHost.innerHTML = cases.map(caseRow).join('');
    $$('[data-case]', listHost).forEach((row) => row.addEventListener('click', () => {
      selectedId = Number(row.dataset.case);
      $$('[data-case]', listHost).forEach((r) => r.classList.toggle('is-active', r === row));
      renderDetail(detailHost, state, selectedId, loadList);
    }));
    renderDetail(detailHost, state, selectedId, loadList);
  };

  $('#fetch-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const btn = form.querySelector('[type="submit"]');
    const url = form.url.value.trim();
    if (!url) return;
    const restore = busy(btn, '抓取中…');
    try {
      const result = await api.post(`/projects/${p.id}/cases/fetch`, { url });
      selectedId = result.case.id;
      toast(`已抓取：${result.case.title}（${result.images} 张图）`);
      form.reset();
      await loadList();
      document.dispatchEvent(new CustomEvent('archai:overview-stale'));
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      restore();
    }
  });

  $('#manual-add').addEventListener('click', () => manualDialog(p.id, loadList));
  await loadList();
}

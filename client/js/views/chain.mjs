// 第 7 步：思维链。把每一步的依据摊开，能补笔记、能导出。
import { api, fileUrl } from '../api.mjs';
import { $, $$, esc, toast, busy, confirmDialog, fmtDate, emptyState } from '../ui.mjs';

export async function renderChain(root, state) {
  const p = state.project;
  const kinds = state.meta.chainKinds;
  const labelOf = Object.fromEntries(kinds.map((k) => [k.key, k.label]));

  root.innerHTML = `
    <div class="page-head">
      <p class="eyebrow">Stage 07 · Trace</p>
      <h1>思维链</h1>
      <p class="lede">所有生成与修改都会留痕。回看时重点看两件事：这一步有没有依据，下一步是不是从它推出来的。</p>
    </div>
    <div class="panel-grid">
      <div>
        <div class="card" style="margin-bottom:16px">
          <form id="note-form">
            <div class="card-head"><div><h3>补一条笔记</h3><div class="sub">记判断、记放弃的理由，比记结论更有用。</div></div></div>
            <div class="form-grid">
              <label class="field" style="grid-column:1/-1">
                <span class="field-label">内容</span>
                <textarea class="textarea" name="body" rows="3" placeholder="例如：放弃把剧场抬高三层，因为南侧街道尺度太窄，压迫感过强。"></textarea>
              </label>
              <label class="field" style="margin:0">
                <span class="field-label">类型</span>
                <select class="select" name="kind">
                  ${kinds.map((k) => `<option value="${k.key}" ${k.key === 'note' ? 'selected' : ''}>${esc(k.label)}</option>`).join('')}
                </select>
              </label>
              <label class="field" style="margin:0">
                <span class="field-label">标题 <span class="field-hint">可选</span></span>
                <input class="input" name="title" maxlength="60" placeholder="一句话概括">
              </label>
            </div>
            <div class="btn-row" style="margin-top:12px">
              <button class="btn primary" type="submit">记录</button>
              <span class="spacer"></span>
              <a class="btn" href="${fileUrl.chainExport(p.id)}">导出 Markdown</a>
              <button class="btn" type="button" id="print">打印 / PDF</button>
            </div>
          </form>
        </div>

        <div class="btn-row" id="filters" style="margin-bottom:14px">
          <button class="btn sm primary" data-filter="all">全部</button>
          ${kinds.map((k) => `<button class="btn sm" data-filter="${k.key}">${esc(k.label)}</button>`).join('')}
        </div>

        <div id="chain-list"></div>
      </div>

      <aside class="stack">
        <div class="stats cols-2">
          <div class="stat"><div class="k">记录数</div><div class="v" id="chain-count">0</div></div>
          <div class="stat"><div class="k">最近</div><div class="v" id="chain-last" style="font-size:13px">—</div></div>
        </div>
        <div class="card">
          <h3 style="font-size:13px;margin-bottom:8px">导出说明</h3>
          <p class="small muted" style="line-height:1.75">Markdown 按时间顺序展开，标题带序号与类型，可以直接放进 Obsidian 或作为方案说明的底稿。</p>
        </div>
      </aside>
    </div>`;

  const listHost = $('#chain-list');
  let entries = [];
  let filter = 'all';

  const paint = () => {
    const shown = filter === 'all' ? entries : entries.filter((e) => e.kind === filter);
    $('#chain-count').textContent = entries.length;
    $('#chain-last').textContent = entries.length ? fmtDate(entries[entries.length - 1].created_at) : '—';
    if (!shown.length) {
      listHost.innerHTML = emptyState({
        title: filter === 'all' ? '还没有记录' : '这一类还没有记录',
        body: filter === 'all' ? '生成一次分区或体块，记录会自动出现。' : '换一个类型看看。',
      });
      return;
    }
    // 旧记录没有标题，早先直接回退成类型名，结果出现「分区 · 分区」这种重复。
    // 没有标题时从正文首句取一段当标题，标题和类型相同时就不再重复打标签。
    const heading = (e) => {
      const kindLabel = labelOf[e.kind] || e.kind;
      const title = String(e.title || '').trim();
      if (title && title !== kindLabel) return title;
      const firstLine = String(e.body || '').split(/[\n。；]/)[0].trim();
      return firstLine ? firstLine.slice(0, 34) : kindLabel;
    };

    listHost.innerHTML = `<div class="timeline">${[...shown].reverse().map((e) => {
      const head = heading(e);
      const kindLabel = labelOf[e.kind] || e.kind;
      return `
      <div class="tl-item ${['debate', 'zoning', 'model'].includes(e.kind) ? 'is-key' : ''}">
        <div class="tl-head">
          <span class="seq">${String(e.seq).padStart(2, '0')}</span>
          <h4>${esc(head)}</h4>
          ${head === kindLabel ? '' : `<span class="tag">${esc(kindLabel)}</span>`}
          <time>${fmtDate(e.created_at, true)}</time>
        </div>
        <div class="tl-body">${esc(e.body)}</div>
        <div class="tl-tools"><button class="btn ghost sm danger" type="button" data-del="${e.id}">删除</button></div>
      </div>`;
    }).join('')}</div>`;

    $$('[data-del]', listHost).forEach((btn) => btn.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: '删除这条记录？', body: '只影响思维链，不会删除对应的分区或体块。', confirmText: '删除', danger: true });
      if (!ok) return;
      try {
        await api.del(`/chain/${btn.dataset.del}`);
        toast('已删除');
        await load();
      } catch (err) { toast(err.message, 'error'); }
    }));
  };

  const load = async () => {
    try {
      const data = await api.get(`/projects/${p.id}/chain`);
      entries = data.entries;
      paint();
    } catch (err) {
      listHost.innerHTML = emptyState({ title: '读取失败', body: err.message });
    }
  };

  $$('[data-filter]').forEach((btn) => btn.addEventListener('click', () => {
    filter = btn.dataset.filter;
    $$('[data-filter]').forEach((b) => b.classList.toggle('primary', b === btn));
    paint();
  }));

  $('#note-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const body = form.body.value.trim();
    if (!body) { toast('内容不能为空', 'error'); return; }
    const restore = busy(form.querySelector('[type="submit"]'), '记录中…');
    try {
      await api.post(`/projects/${p.id}/chain`, {
        kind: form.kind.value,
        title: form.title.value.trim(),
        body,
      });
      form.reset();
      toast('已记录');
      await load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      restore();
    }
  });

  $('#print').addEventListener('click', () => window.print());

  await load();
}

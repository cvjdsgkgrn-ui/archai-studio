// 第 8 步：素材。登记模型、图纸、参考与链接，附搜索。
import { api } from '../api.mjs';
import { $, esc, toast, busy, confirmDialog, fmtDate, emptyState, promptDialog } from '../ui.mjs';

const KIND_LABEL = { image: '图片', model: '模型', drawing: '图纸', reference: '参考资料', link: '链接' };

function assetDialog(projectId, onDone) {
  const dialog = document.getElementById('dialog');
  dialog.innerHTML = `
    <form method="dialog">
      <div class="dialog-head"><h3>登记素材</h3><p>路径可以填本机位置，也可以填网址；只记索引，不上传文件。</p></div>
      <div class="dialog-body">
        <label class="field"><span class="field-label">名称</span><input class="input" name="name" required placeholder="例如：主入口透视底模"></label>
        <div class="form-grid">
          <label class="field"><span class="field-label">类型</span>
            <select class="select" name="kind">${Object.entries(KIND_LABEL).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
          </label>
          <label class="field"><span class="field-label">标签 <span class="field-hint">逗号分隔</span></span><input class="input" name="tags" placeholder="入口, 灰盒"></label>
        </div>
        <label class="field"><span class="field-label">路径 / 链接</span><input class="input" name="path" placeholder="/Users/… 或 https://"></label>
        <label class="field"><span class="field-label">备注</span><textarea class="textarea" name="note" rows="2"></textarea></label>
      </div>
      <div class="dialog-foot">
        <button class="btn" type="button" data-close>取消</button>
        <button class="btn primary" type="submit">登记</button>
      </div>
    </form>`;
  const form = dialog.querySelector('form');
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { dialog.innerHTML = ''; }, { once: true });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const restore = busy(form.querySelector('[type="submit"]'), '保存中…');
    const data = new FormData(form);
    try {
      await api.post(`/projects/${projectId}/assets`, {
        name: String(data.get('name') || ''),
        kind: String(data.get('kind') || 'reference'),
        path: String(data.get('path') || ''),
        tags: String(data.get('tags') || '').split(/[,，\s]+/).filter(Boolean),
        note: String(data.get('note') || ''),
      });
      dialog.close();
      toast('素材已登记');
      onDone?.();
    } catch (err) {
      toast(err.message, 'error');
      restore();
    }
  });
  dialog.showModal();
  dialog.querySelector('input[name="name"]').focus();
}

export async function renderAssets(root, state) {
  const p = state.project;
  root.innerHTML = `
    <div class="page-head">
      <p class="eyebrow">Stage 08 · Library</p>
      <h1>素材</h1>
      <p class="lede">把要复用的模型、图纸和参考登记下来。下一次做方案时，先在这里找，而不是重新翻文件夹。</p>
    </div>
    <div class="card">
      <div class="btn-row" style="margin-bottom:14px">
        <input class="input" id="search" placeholder="搜索名称、标签或备注…" style="max-width:320px">
        <span class="spacer"></span>
        <button class="btn primary" id="add-asset">登记素材</button>
      </div>
      <div id="asset-table"></div>
    </div>`;

  let assets = [];
  const host = $('#asset-table');

  const paint = () => {
    const q = $('#search').value.trim().toLowerCase();
    const shown = assets.filter((a) => !q
      || a.name.toLowerCase().includes(q)
      || (a.note || '').toLowerCase().includes(q)
      || (a.tags || []).join(' ').toLowerCase().includes(q));
    if (!shown.length) {
      host.innerHTML = emptyState({
        title: assets.length ? '没有匹配的素材' : '还没有素材',
        body: assets.length ? '换个关键词试试。' : '登记第一个模型或图纸，慢慢会攒成自己的资料库。',
      });
      return;
    }
    host.innerHTML = `<div class="table-wrap"><table class="table">
      <thead><tr><th>名称</th><th>类型</th><th>标签</th><th>位置</th><th>登记时间</th><th></th></tr></thead>
      <tbody>${shown.map((a) => `<tr data-asset="${a.id}">
        <td><div style="font-weight:500">${esc(a.name)}</div>${a.note ? `<div class="faint small">${esc(a.note)}</div>` : ''}</td>
        <td><span class="tag">${esc(KIND_LABEL[a.kind] || a.kind)}</span></td>
        <td>${(a.tags || []).map((t) => `<span class="tag mono">${esc(t)}</span>`).join(' ') || '<span class="faint">—</span>'}</td>
        <td class="small">${a.path || a.url ? `<span class="mono" style="word-break:break-all">${esc(a.path || a.url)}</span>` : '<span class="faint">—</span>'}</td>
        <td class="small faint nowrap">${fmtDate(a.created_at)}</td>
        <td class="actions">
          <button class="btn ghost sm" data-edit="${a.id}">备注</button>
          <button class="btn ghost sm danger" data-del="${a.id}">删除</button>
        </td>
      </tr>`).join('')}</tbody></table></div>`;

    host.querySelectorAll('[data-del]').forEach((btn) => btn.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: '删除这条素材记录？', body: '只删除索引，不会删除本机文件。', confirmText: '删除', danger: true });
      if (!ok) return;
      try {
        await api.del(`/assets/${btn.dataset.del}`);
        toast('已删除');
        await load();
      } catch (err) { toast(err.message, 'error'); }
    }));

    host.querySelectorAll('[data-edit]').forEach((btn) => btn.addEventListener('click', async () => {
      const asset = assets.find((a) => String(a.id) === btn.dataset.edit);
      const note = await promptDialog({ title: '修改备注', label: '备注', value: asset.note || '', multiline: true });
      if (note === null) return;
      try {
        await api.patch(`/assets/${asset.id}`, { note });
        toast('备注已更新');
        await load();
      } catch (err) { toast(err.message, 'error'); }
    }));
  };

  const load = async () => {
    try {
      assets = await api.get(`/projects/${p.id}/assets`);
      paint();
    } catch (err) {
      host.innerHTML = emptyState({ title: '读取失败', body: err.message });
    }
  };

  $('#search').addEventListener('input', paint);
  $('#add-asset').addEventListener('click', () => assetDialog(p.id, load));
  await load();
}

// 第 3 步：辩论。围绕一个方向做多维正反对峙，再收敛成一句可执行的结论。
import { api } from '../api.mjs';
import { $, $$, esc, toast, busy, confirmDialog, fmtDate, emptyState, loading } from '../ui.mjs';
import { navigate } from '../nav.mjs';

function debateCard(round) {
  return `<div class="debate-card">
    <h4>${esc(round.dimension)} ${round.weight ? `<span class="tag mono" style="margin-left:auto">权重 ${round.weight}</span>` : ''}</h4>
    <div class="side pro"><b>支持</b><br>${esc(round.pro)}</div>
    <div class="side con"><b>反对</b><br>${esc(round.con)}</div>
  </div>`;
}

export async function renderDebate(root, state) {
  const p = state.project;
  root.innerHTML = `
    <div class="page-head">
      <p class="eyebrow">Stage 03 · Debate</p>
      <h1>辩论</h1>
      <p class="lede">把一个想推进的方向放上来，让它先被反对一次。四个维度同时给出支持与反对，比单方面论证更能暴露问题。</p>
    </div>
    <div class="panel-grid">
      <div class="stack">
        <form class="card" id="debate-form">
          <div class="card-head">
            <div><h3>发起一轮</h3><div class="sub">方向写得越具体，论点越有针对性。</div></div>
          </div>
          <label class="field">
            <span class="field-label">拟推进的方向</span>
            <textarea class="textarea" name="direction" rows="3" placeholder="例如：把剧场抬到三层，底层全部打开做城市通廊…">${esc(state.overview?.latest?.debate?.direction || '')}</textarea>
          </label>
          <div class="field">
            <span class="field-label">参考案例 <span class="field-hint">不选则用最近 8 篇</span></span>
            <div class="tag-row" id="case-picks"><span class="faint small">读取案例…</span></div>
          </div>
          <div class="btn-row">
            <button class="btn primary" type="submit">开始辩论</button>
            <span class="spacer"></span>
            <span class="faint small">四个维度 · 一次生成</span>
          </div>
        </form>
        <div id="debate-result"></div>
      </div>
      <aside>
        <div class="section-title" style="margin-top:0"><h2>历史</h2><span class="count" id="debate-count"></span></div>
        <div class="list" id="debate-list">${loading()}</div>
      </aside>
    </div>`;

  const picks = $('#case-picks');
  let cases = [];
  try { cases = await api.get(`/projects/${p.id}/cases`); } catch { cases = []; }
  picks.innerHTML = cases.length
    ? cases.slice(0, 12).map((c) => `<label class="check" style="border:1px solid var(--line);border-radius:4px;padding:4px 8px">
        <input type="checkbox" value="${c.id}"><span>${esc(c.title.slice(0, 28))}</span>
      </label>`).join('')
    : '<span class="faint small">还没有案例，辩论将只依据任务书与基地。</span>';

  let debates = [];
  const listHost = $('#debate-list');
  const resultHost = $('#debate-result');

  const show = (d) => {
    const isMock = (d.model || '') === 'offline';
    resultHost.innerHTML = `
      <div class="card">
        <div class="card-head">
          <div>
            <h3>${esc(d.direction || '未命名方向')}</h3>
            <div class="sub">${fmtDate(d.created_at, true)} · ${isMock ? '离线示例' : esc(d.model || 'AI')} ${d.confidence ? `· 把握度 ${Math.round(d.confidence * 100)}%` : ''}</div>
          </div>
          <span class="spacer"></span>
          <button class="btn ghost sm danger" id="debate-del">删除</button>
        </div>
        ${isMock ? '<p class="tag amber" style="margin-bottom:12px">离线模式：论点为本地示例，接上模型后会按任务书具体生成。</p>' : ''}
        <div class="debate-grid">${d.rounds.map(debateCard).join('')}</div>
        <div class="resolution"><b>收敛：</b>${esc(d.resolution)}</div>
        <div class="btn-row" style="margin-top:16px">
          <button class="btn" id="to-zoning">带着这个方向去做分区 →</button>
        </div>
      </div>`;
    $('#debate-del').addEventListener('click', async () => {
      const ok = await confirmDialog({ title: '删除这条辩论记录？', confirmText: '删除', danger: true });
      if (!ok) return;
      try {
        await api.del(`/debates/${d.id}`);
        toast('已删除');
        await loadList();
      } catch (err) { toast(err.message, 'error'); }
    });
    $('#to-zoning').addEventListener('click', () => navigate(`/p/${p.id}/zoning`));
    resultHost.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const loadList = async () => {
    try {
      debates = await api.get(`/projects/${p.id}/debates`);
    } catch (err) {
      listHost.innerHTML = emptyState({ title: '读取失败', body: err.message });
      return;
    }
    $('#debate-count').textContent = debates.length;
    if (!debates.length) {
      listHost.innerHTML = emptyState({ title: '还没有记录', body: '从左边发起第一轮。' });
      resultHost.innerHTML = emptyState({ title: '先发起一轮辩论', body: '写下你想推进的方向，再看它在四个维度上是否站得住。' });
      return;
    }
    listHost.innerHTML = debates.map((d) => `<div class="list-item" data-debate="${d.id}">
      <div class="main">
        <div class="title">${esc(d.direction || '未命名方向')}</div>
        <div class="meta"><span>${fmtDate(d.created_at)}</span><span>·</span><span>${d.rounds.length} 个维度</span></div>
      </div>
    </div>`).join('');
    $$('[data-debate]', listHost).forEach((row) => row.addEventListener('click', () => {
      const d = debates.find((x) => String(x.id) === row.dataset.debate);
      $$('[data-debate]', listHost).forEach((r) => r.classList.toggle('is-active', r === row));
      show(d);
    }));
    const first = debates[0];
    listHost.querySelector('[data-debate]')?.classList.add('is-active');
    show(first);
  };

  $('#debate-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const direction = form.direction.value.trim();
    if (!direction) { toast('先写一个想推进的方向', 'error'); return; }
    const caseIds = $$('#case-picks input:checked').map((i) => Number(i.value));
    const btn = form.querySelector('[type="submit"]');
    const restore = busy(btn, '推演中…');
    try {
      const d = await api.post(`/projects/${p.id}/debates`, { direction, case_ids: caseIds });
      toast('辩论完成');
      await loadList();
      show(d);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      restore();
    }
  });

  await loadList();
}

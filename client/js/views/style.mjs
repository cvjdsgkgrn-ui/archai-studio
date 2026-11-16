// 第 6 步：风格。雷达图 + 分项依据，明确说明这是提示而不是标签。
import { api } from '../api.mjs';
import { $, esc, toast, busy, fmtDate, emptyState } from '../ui.mjs';

function radar(dims, size = 320) {
  const cx = size / 2;
  const cy = size / 2;
  const r = size / 2 - 54;
  const n = Math.max(3, dims.length);
  const angle = (i) => (Math.PI * 2 * i) / n - Math.PI / 2;
  const point = (i, value) => {
    const ratio = Math.max(0, Math.min(10, value)) / 10;
    return { x: cx + Math.cos(angle(i)) * r * ratio, y: cy + Math.sin(angle(i)) * r * ratio };
  };
  const rings = [2.5, 5, 7.5, 10].map((level) => {
    const pts = dims.map((_, i) => point(i, level));
    return `<polygon points="${pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}" fill="none" stroke="#d9d3c4" stroke-width="${level === 10 ? 1.1 : 0.6}"/>`;
  }).join('');
  const axes = dims.map((d, i) => {
    const p = point(i, 10);
    const labelP = { x: cx + Math.cos(angle(i)) * (r + 22), y: cy + Math.sin(angle(i)) * (r + 22) };
    const anchor = Math.abs(labelP.x - cx) < 8 ? 'middle' : labelP.x > cx ? 'start' : 'end';
    return `<line x1="${cx}" y1="${cy}" x2="${p.x.toFixed(1)}" y2="${p.y.toFixed(1)}" stroke="#d9d3c4" stroke-width="0.6"/>
      <text x="${labelP.x.toFixed(1)}" y="${labelP.y.toFixed(1)}" text-anchor="${anchor}" dominant-baseline="middle" font-size="11" fill="#6f6d61" font-family="PingFang SC, sans-serif">${esc(d.label)}</text>`;
  }).join('');
  const shape = dims.map((d, i) => point(i, d.score));
  const poly = shape.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const dots = shape.map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.6" fill="#a8402f"/>`).join('');
  return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="风格维度雷达图">
    <rect width="${size}" height="${size}" fill="none"/>
    ${rings}${axes}
    <polygon points="${poly}" fill="rgba(168,64,47,.14)" stroke="#a8402f" stroke-width="1.6" stroke-linejoin="round"/>
    ${dots}
  </svg>`;
}

export async function renderStyle(root, state) {
  const p = state.project;
  root.innerHTML = `
    <div class="page-head">
      <p class="eyebrow">Stage 06 · Direction</p>
      <h1>风格</h1>
      <p class="lede">用分数确认主调，而不是给项目贴标签。分数来自任务书、基地与案例的文本线索；接上模型后按语义评分。</p>
    </div>
    <div class="panel-grid">
      <div id="style-body"></div>
      <aside class="stack">
        <div class="card">
          <div class="card-head"><div><h3>评估</h3><div class="sub">可随时重跑，每次结果都会留档。</div></div></div>
          <div class="btn-row">
            <button class="btn primary" id="run-style">重新评估</button>
            <select class="select" id="style-history" style="width:auto;max-width:150px"></select>
          </div>
          <p class="faint small" style="margin-top:10px">只评估任务书里勾选的维度，可在设置页调整。</p>
        </div>
        <div class="card">
          <h3 style="font-size:13px;margin-bottom:8px">怎么用这个结果</h3>
          <ul style="margin:0;padding-left:18px;color:var(--muted);font-size:12.5px;line-height:1.8">
            <li>领先维度只代表文本倾向，不代表最终造型。</li>
            <li>如果两个维度接近，先做两组对照体量再决定。</li>
            <li>把结论写进思维链，方便回头检验。</li>
          </ul>
        </div>
      </aside>
    </div>`;

  const body = $('#style-body');
  const history = $('#style-history');
  let styles = [];
  let current = null;

  const show = (s) => {
    current = s;
    const leading = s.leading || [];
    body.innerHTML = `
      <div class="card">
        <div class="card-head">
          <div>
            <h3>${leading.length ? `倾向：${esc(leading.join('、'))}` : '暂无明显倾向'}</h3>
            <div class="sub">${fmtDate(s.created_at, true)} · ${s.mode === 'ai' ? 'AI 语义评分' : '文本线索评分'}</div>
          </div>
        </div>
        <div class="style-grid">
          <div>${radar(s.dims)}</div>
          <div class="bars">
            ${s.dims.map((d) => `<div class="bar-row ${leading.includes(d.label) ? 'is-lead' : ''}">
              <span class="bar-label">${esc(d.label)}</span>
              <span class="bar-track"><span class="bar-fill" style="width:${Math.max(2, d.score * 10)}%"></span></span>
              <span class="bar-value">${d.score.toFixed(1)}</span>
            </div>`).join('')}
          </div>
        </div>
        <div class="resolution" style="margin-top:22px">${esc(s.suggestion || '')}</div>
        <div style="margin-top:16px">
          ${s.dims.map((d) => {
            const evidence = Array.isArray(d.evidence) ? d.evidence : [];
            if (evidence.length) {
              return `<details style="margin:6px 0;border-top:1px solid var(--line);padding-top:6px">
                <summary style="cursor:pointer;font-size:13px">${esc(d.label)} 的依据（${evidence.length}）</summary>
                <ul style="margin:6px 0 0;padding-left:18px;font-size:12.5px;color:var(--muted)">
                  ${evidence.map((item) => `<li><span class="tag" style="margin-right:6px">${esc(item.source || '文本')}</span>${esc(item.text || '')}</li>`).join('')}
                </ul>
              </details>`;
            }
            if (d.basis === 'semantic') {
              return `<div class="faint small" style="margin:6px 0;border-top:1px solid var(--line);padding-top:6px">${esc(d.label)}：由模型按语义判断，没有可核对的原文依据</div>`;
            }
            if (d.hits?.length) {
              return `<div class="tag-row" style="margin-top:6px"><span class="tag">${esc(d.label)} · ${esc(d.hits.slice(0, 4).join(' / '))}</span></div>`;
            }
            return '';
          }).join('')}
        </div>
        <p class="faint small" style="margin-top:14px">分数为 0–10 的相对倾向，不是评价；依据可点开核对。</p>
      </div>`;
  };

  const load = async (id = null) => {
    try {
      styles = await api.get(`/projects/${p.id}/styles`);
    } catch (err) {
      body.innerHTML = emptyState({ title: '读取失败', body: err.message });
      return;
    }
    history.innerHTML = styles.length
      ? styles.map((s) => `<option value="${s.id}">${fmtDate(s.created_at)} · ${s.leading?.[0] || '中性'}</option>`).join('')
      : '<option>暂无记录</option>';
    if (!styles.length) {
      body.innerHTML = emptyState({
        title: '还没有评估',
        body: '点右上角「重新评估」，会读取任务书、基地与案例文本，给出各维度倾向。',
      });
      return;
    }
    const target = styles.find((s) => String(s.id) === String(id)) || styles[0];
    history.value = target.id;
    show(target);
  };

  history.addEventListener('change', () => {
    const s = styles.find((x) => String(x.id) === history.value);
    if (s) show(s);
  });

  $('#run-style').addEventListener('click', async (e) => {
    const restore = busy(e.currentTarget, '评估中…');
    try {
      const created = await api.post(`/projects/${p.id}/styles`, {});
      toast('评估完成');
      await load(created.id);
    } catch (err) {
      toast(err.message, 'error');
      restore();
    }
  });

  await load();
}

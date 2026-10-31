// ArchAI Studio 前端逻辑（零依赖原生 JS）— 向导式阶段工作台
const API = '';
// 7 阶段向导：label=标题, describe=给用户的一句话“这一步做什么”, done=是否已完成(拿不准不设)
const STAGES = [
  { key: 'brief',  label: '任务书',  icon: '📋', describe: '写下项目名称、设计任务和基地情况，这是后面所有步骤的依据。保存后再进入下一步。' },
  { key: 'crawl',  label: '案例',    icon: '🕸', describe: '收集参考案例（网页抓取或手动录入），AI 自动打标。有越多参考，越有说服力。', done: (s) => s.cases.length > 0 },
  { key: 'debate', label: '辩论',    icon: '⚖️', describe: '让 AI 就设计方向来回辩论，帮你把“该往哪走”想清楚。', done: (s) => !!s.debate },
  { key: 'zoning', label: '分区',    icon: '🗺', describe: '基于基地生成功能分区草图：哪里入口、哪里主要功能、哪里景观。', done: (s) => s.zonings.length > 0 },
  { key: 'style',  label: '风格',    icon: '🎨', describe: '评估整体风格倾向（现代简约/乡土在地/参数化…），给设计定一个调。' },
  { key: 'chain',  label: '思维链',  icon: '🧩', describe: '回看整条推导链，检验每一步有没有站不稳的地方。', done: (s) => !!s.chain },
  { key: 'assets', label: '素材',    icon: '🖼', describe: '把建模、出图要用的素材登记进积累库，后续可复用。', done: (s) => s.assets.length > 0 },
];
let state = {
  projects: [],
  current: null,
  cases: [],
  debate: null,
  zonings: [],
  chain: null,
  assets: [],
  attachments: [],
  memos: [],
  stage: 'brief',
  fgSelected: false, // 设置页：是否已从本机免费网关选用模型
};

// ---------- 工具 ----------
async function api(path, opts = {}) {
  const res = await fetch(API + path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `请求失败 ${res.status}`);
  return data;
}
function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
let toastTimer;
function toast(msg, isErr = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.toggle('error', isErr);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}
function $(id) { return document.getElementById(id); }

// 下载文本/文件
function downloadText(filename, text, mime = 'text/plain') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}
function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}
// 用 canvas 把内联 SVG（无外部引用的矢量图）渲染成 PNG 下载
function exportSvgPng(filename, svg) {
  try {
    const m = svg.match(/viewBox="([\d\s.-]+)"/);
    const vb = m ? m[1].split(/\s+/).map(Number) : [0, 0, 220, 160];
    const w = Math.round(vb[2] - vb[0]), h = Math.round(vb[3] - vb[1]);
    const canvas = document.createElement('canvas'); canvas.width = w * 2; canvas.height = h * 2;
    const ctx = canvas.getContext('2d'); ctx.scale(2, 2);
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    img.onload = () => {
      ctx.drawImage(img, 0, 0, w, h);
      canvas.toBlob((blob) => {
        if (blob) downloadBlob(filename.replace(/\.svg$/, '.png'), blob);
        else toast('PNG 导出失败', true);
      }, 'image/png');
      URL.revokeObjectURL(url);
    };
    img.onerror = () => toast('PNG 导出失败（SVG 含无法绘制内容）', true);
    img.src = url;
  } catch (e) { toast('PNG 导出失败：' + e.message, true); }
}

// ---------- 标签切换（项目 / 工作台） ----------
document.querySelectorAll('.tab').forEach((t) => {
  t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.remove('active'));
    document.querySelectorAll('.panel').forEach((x) => x.classList.remove('active'));
    t.classList.add('active');
    const panel = $('tab-' + t.dataset.tab);
    panel.classList.add('active');
    if (t.dataset.tab === 'project') renderProject();
    if (t.dataset.tab === 'stage') renderStageBar();
    if (t.dataset.tab === 'settings') renderSettings();
  });
});

// ---------- 阶段步进渲染 ----------
// 左侧阶段条：每步序号/✓/当前高亮 + 顶部引导句 + 底部“上一步·下一步”
function renderStageBar() {
  const bar = $('stages');
  const cur = STAGES.find((s) => s.key === state.stage);
  const curI = STAGES.findIndex((s) => s.key === state.stage);
  bar.innerHTML = `
    <div class="stage-guide">${cur ? `${cur.icon} <strong>${cur.label}</strong><p>${cur.describe}</p>` : ''}</div>
    ${STAGES.map((s, i) => {
      const on = s.key === state.stage;
      const done = s.done && s.done(state);
      return `<button class="stage-item ${on ? 'on' : ''} ${done ? 'done' : ''}" data-stage="${s.key}">
        <span class="stage-idx">${done && !on ? '✓' : i + 1}</span>
        <span>${s.icon} ${s.label}</span>
      </button>`;
    }).join('')}
    <div class="stage-nav">
      <button class="btn sm stage-prev" ${curI <= 0 ? 'disabled' : ''}>← 上一步</button>
      <button class="btn sm primary stage-next" ${curI >= STAGES.length - 1 ? 'disabled' : ''}>下一步 →</button>
    </div>`;
  bar.querySelectorAll('.stage-item').forEach((b) => {
    b.onclick = () => { state.stage = b.dataset.stage; renderStageBar(); };
  });
  const prev = bar.querySelector('.stage-prev');
  if (prev) prev.onclick = () => stepStage(-1);
  const next = bar.querySelector('.stage-next');
  if (next) next.onclick = () => stepStage(1);
  renderStage();
}

// 按向导顺序前后移动阶段
function stepStage(dir) {
  const i = STAGES.findIndex((s) => s.key === state.stage);
  const ni = Math.max(0, Math.min(STAGES.length - 1, i + dir));
  if (ni === i) return;
  state.stage = STAGES[ni].key;
  renderStageBar();
}

function renderStage() {
  const map = {
    brief: renderBrief,
    crawl: renderCrawl,
    debate: renderDebate,
    zoning: renderZoning,
    style: renderStyle,
    chain: renderChain,
    assets: renderAssets,
  };
  // 只显示当前阶段，其余隐藏
  STAGES.forEach((s) => {
    const el = $('s-' + s.key);
    if (!el) return;
    const on = s.key === state.stage;
    el.classList.toggle('on', on);
    el.style.display = on ? 'block' : 'none';
  });
  (map[state.stage] || (() => {}))();
}

// 所有会话阶段共用状态刷新
async function loadProjectData() {
  if (!state.current) return;
  state.cases = await api(`/api/projects/${state.current.id}/cases`);
  state.zonings = await api(`/api/projects/${state.current.id}/zonings`);
  state.assets = await api(`/api/projects/${state.current.id}/assets`);
  state.chain = await api(`/api/projects/${state.current.id}/chain`);
}

// ---------- 项目 ----------
async function loadProjects() {
  state.projects = await api('/api/projects');
  if (!state.current && state.projects.length) {
    state.current = state.projects[0];
    await loadProjectData();
  }
  const activeTab = $('tab-project');
  if (activeTab.classList.contains('active') || !state.projects.length) renderProject();
}

async function renderProject() {
  const p = $('tab-project');
  if (!state.projects.length) {
    p.innerHTML = `
      <div class="card">
        <h3>建立新项目</h3>
        <label>项目名称</label><input id="p-name" placeholder="例：邻里中心竞赛">
        <label>任务书 / 设计要求</label><textarea id="p-brief" placeholder="粘贴任务书或简写设计目标"></textarea>
        <label>基地 / 红线描述</label><textarea id="p-site" placeholder="例:城市地块,临河,有绿地,约8000m²,简单描述即可"></textarea>
        <div class="btn-row"><button class="btn primary" id="p-create">创建并进入工作台</button></div>
      </div>`;
    $('p-create').onclick = async () => {
      try {
        const pr = await api('/api/projects', {
          method: 'POST',
          body: JSON.stringify({ name: $('p-name').value, brief: $('p-brief').value, site: $('p-site').value }),
        });
        toast('项目已创建');
        state.current = pr;
        await loadProjectData();
        goStage('brief');
      } catch (e) { toast(e.message, true); }
    };
    return;
  }
  p.innerHTML = `
    <div class="card">
      <h3>选择项目</h3>
      ${state.projects.map((pr) => `
        <div class="project-row" data-open="${pr.id}">
          <div>
            <div class="proj-name">${esc(pr.name)}</div>
            <div class="muted mono">${esc(pr.brief || '') || '（无任务书）'}</div>
          </div>
          <button class="btn sm primary">打开工作台</button>
        </div>`).join('')}
      ${state.projects.length ? '' : ''}
    </div>
    <div class="card">
      <label>新建项目</label>
      <div class="row"><input id="p-name2" placeholder="新项目名称" style="flex:1"><button class="btn" id="p-create2">创建</button></div>
    </div>
  `;
  p.querySelectorAll('[data-open]').forEach((row) => {
    row.onclick = async () => {
      const id = Number(row.dataset.open);
      state.current = state.projects.find((x) => x.id === id);
      await loadProjectData();
      goStage('brief');
    };
  });
  $('p-create2').onclick = async () => {
    if (!$('p-name2').value.trim()) return toast('请填名称', true);
    try {
      const pr = await api('/api/projects', { method: 'POST', body: JSON.stringify({ name: $('p-name2').value }) });
      state.current = pr;
      await loadProjectData();
      goStage('brief');
    } catch (e) { toast(e.message, true); }
  };
}

// 进入工作台指定阶段
function goStage(stage) {
  state.stage = stage;
  document.querySelectorAll('.tab').forEach((x) => x.classList.remove('active'));
  document.querySelectorAll('.panel').forEach((x) => x.classList.remove('active'));
  const st = document.querySelector('.tab[data-tab="stage"]');
  st.classList.add('active');
  $('tab-stage').classList.add('active');
  renderStageBar();
}

// ---------- 任务书 ----------
async function renderBrief() {
  const p = $('s-brief');
  if (guardProject(p)) return;
  state.attachments = await api(`/api/projects/${state.current.id}/attachments`).catch(() => []);
  p.innerHTML = `
    <div class="card">
      <h3>任务书与基地 <span class="hint">第 1 步 · 明确设计起点，支持多格式导入</span></h3>
      <label>项目名称</label><input id="b-name" value="${esc(state.current.name)}">
      <label>任务书 / 设计要求（文本）</label><textarea id="b-brief" placeholder="粘贴任务书全文或简写设计目标">${esc(state.current.brief || '')}</textarea>
      <label>基地 / 红线描述</label><textarea id="b-site" placeholder="例：城市地块，临河，有绿地，约8000m²">${esc(state.current.site || '')}</textarea>
      <div class="btn-row">
        <button class="btn primary" id="b-save">保存任务书</button>
        <button class="btn" id="b-next">下一步 → 案例</button>
      </div>
    </div>
    <div class="card">
      <h3>任务书附件 <span class="hint">图片可直接预览:PDF/文档记录留档（文字提取待接入）</span></h3>
      <div class="row" style="gap:8px;align-items:end">
        <div style="flex:1">
          <label>选择附件（图片 / PDF / 文档）</label>
          <input type="file" id="b-file" accept="image/*,.pdf,.docx,.txt,.md" multiple>
        </div>
        <button class="btn primary" id="b-upload">上传</button>
      </div>
      <div id="b-attach-list" style="margin-top:12px">${renderAttachList()}</div>
    </div>
  `;
  $('b-save').onclick = async () => {
    try {
      const pr = await api(`/api/projects/${state.current.id}`, {
        method: 'POST',
        body: JSON.stringify({ name: $('b-name').value, brief: $('b-brief').value, site: $('b-site').value }),
      });
      if (pr.name) state.current.name = pr.name;
      state.current.brief = $('b-brief').value;
      state.current.site = $('b-site').value;
      toast('已保存');
    } catch (e) { toast(e.message, true); }
  };
  $('b-next').onclick = () => { $('b-save').click(); goStage('crawl'); };
  $('b-upload').onclick = uploadBriefFiles;
}
function renderAttachList() {
  if (!state.attachments || !state.attachments.length) return '<div class="empty">还没有附件</div>';
  return `<div class="attach-grid">${state.attachments.map((a) => `
    <div class="attach-cell">
      ${a.kind === 'image'
        ? `<a href="${esc(a.url)}" target="_blank"><div class="thumb-box"><img loading="lazy" src="${esc(a.url)}" alt="${esc(a.name)}"></div></a>`
        : `<div class="attach-file">📄 ${esc(a.name)} <span class="muted">(${esc(a.kind)})</span></div>`}
      <div class="row" style="padding:6px 8px">
        <span class="small muted">${esc(a.name)}</span>
        <button class="btn sm" data-delatt="${a.id}">✕</button>
      </div>
    </div>`).join('')}</div>`;
}
async function uploadBriefFiles() {
  const input = $('b-file');
  if (!input.files || !input.files.length) return toast('先选择文件', true);
  const btn = $('b-upload'); btn.disabled = true; btn.textContent = '上传中…';
  let ok = 0;
  for (const file of Array.from(input.files)) {
    try {
      const b64 = await new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(r.result);
        r.onerror = () => rej(new Error('读取失败'));
        r.readAsDataURL(file);
      });
      const kind = file.type.startsWith('image/') ? 'image' : file.name.toLowerCase().endsWith('.pdf') ? 'pdf'
        : file.name.toLowerCase().endsWith('.docx') ? 'docx' : /\.(txt|md)$/.test(file.name.toLowerCase()) ? 'text' : 'file';
      await api(`/api/projects/${state.current.id}/attachments`, { method: 'POST', body: JSON.stringify({ name: file.name, kind, data: b64 }) });
      ok++;
    } catch (e) { toast(`上传 ${file.name} 失败：${e.message}`, true); }
  }
  toast(`上传完成 ${ok}/${input.files.length}`);
  input.value = '';
  btn.disabled = false; btn.textContent = '上传';
  await renderBrief();
}

// ---------- 案例采集 ----------
async function renderCrawl() {
  const p = $('s-crawl');
  if (guardProject(p)) return;
  p.innerHTML = `
    <div class="card">
      <h3>🕸 案例采集 <span class="hint">第 2 步 · 找参考：抓取网页 / 手动录入，自动打标 + 抓图</span></h3>
      <label>网页 URL(抓取 + 自动分类 + 抓正文图）</label>
      <div class="row"><input id="crawl-url" placeholder="https://archdaily.com/... 或 archdaily.cn / 有方等" style="flex:1;margin:0">
        <button class="btn primary" id="crawl-btn">抓取</button></div>
      <div class="muted" style="margin-top:6px">支持建站预设:ArchDaily · 谷德 gooood(SPA 仅正文）· 有方等;ArchDaily 可顺带抓正文图片</div>
      <label style="margin-top:12px">或手动录入案例</label>
      <div class="row" style="gap:6px">
        <input id="craw-title" placeholder="案例标题" style="flex:1;margin:0">
        <input id="craw-url2" placeholder="来源URL(可选)" style="flex:1;margin:0">
      </div>
      <textarea id="craw-content" placeholder="案例介绍 / 设计说明文本" style="margin-top:8px"></textarea>
      <div class="btn-row"><button class="btn" id="craw-add">手动入库</button></div>
    </div>
    <div class="card">
      <h3>参考案例 <span class="hint">点案例查看其抓取图片与故事板</span></h3>
      <div id="case-list">${state.cases.length ? renderCaseList() : '<div class="empty">暂无案例，先抓取或录入</div>'}</div>
    </div>
  `;
  $('crawl-btn').onclick = async () => {
    const url = $('crawl-url').value.trim();
    if (!url) return toast('请输入 URL', true);
    try {
      const btn = $('crawl-btn'); btn.disabled = true; btn.textContent = '抓取中…';
      const r = await api(`/api/projects/${state.current.id}/cases/fetch`, { method: 'POST', body: JSON.stringify({ url }) });
      toast(`抓取完成：案例已分类，抓取 ${r.images || 0} 张图`);
      await loadProjectData();
      renderCrawl();
    } catch (e) { toast(e.message, true); $('crawl-btn').disabled = false; $('crawl-btn').textContent = '抓取'; }
  };
  $('craw-add').onclick = async () => {
    const title = $('craw-title').value.trim();
    if (!title) return toast('请填写案例标题', true);
    try {
      await api(`/api/projects/${state.current.id}/cases`, {
        method: 'POST',
        body: JSON.stringify({ title, url: $('craw-url2').value.trim(), content: $('craw-content').value }),
      });
      toast('案例已入库');
      $('craw-title').value = ''; $('craw-url2').value = ''; $('craw-content').value = '';
      await loadProjectData();
      renderCrawl();
    } catch (e) { toast(e.message, true); }
  };
}
function renderCaseList() {
  return `<div class="grid grid-2">${state.cases.map((c) => `
    <div class="case-item clickable" data-case="${c.id}">
      <div class="row"><strong>${esc(c.title)}</strong><span class="muted">${esc(c.source || '手动')}</span></div>
      ${c.url ? `<div class="mono">${esc(c.url)}</div>` : ''}
      <div style="margin-top:8px">
        <span class="pill shape">外形：${esc(c.category_shape || '待定')}</span>
        <span class="pill fn">功能：${esc(c.category_function || '待定')}</span>
      </div>
      ${c.content ? `<div class="muted" style="margin-top:6px">${esc(c.content.slice(0, 80))}${c.content.length > 80 ? '…' : ''}</div>` : ''}
    </div>`).join('')}</div>`;
}
// 查看案例故事板（图片）— 在案例阶段的覆盖层
async function openStoryboard(caseId) {
  const sb = await api(`/api/cases/${caseId}/storyboard`);
  const wrap = document.createElement('div');
  wrap.className = 'modal-mask';
  wrap.innerHTML = `
    <div class="modal">
      <div class="modal-head"><h3>故事板</h3><button class="btn sm" id="sb-close">✕ 关闭</button></div>
      ${sb.total ? sb.groups.map((g) => `
        <h4 style="margin:14px 0 8px">${esc(g.label)}(${g.images.length})</h4>
        <div class="imgrow">
          ${g.images.map((im) => `
            <div class="imgcell">
              <div class="thumb-box"><img loading="lazy" src="${esc(im.url)}" alt="${esc(im.alt)}" onerror="this.style.display='none'"></div>
              ${im.auto_tags && im.auto_tags.length ? `<div class="muted small">${im.auto_tags.map((t) => `<span class="pill shape">${esc(t)}</span>`).join(' ')}</div>` : ''}
            </div>`).join('')}
        </div>`).join('')
      : '<div class="empty">该案例未抓到图（可能来源为 SPA 或纯文本录入）</div>'}
    </div>`;
  document.body.appendChild(wrap);
  $('sb-close').onclick = () => wrap.remove();
  wrap.addEventListener('click', (e) => { if (e.target === wrap) wrap.remove(); });
}

// ---------- 辩论 ----------
async function renderDebate() {
  const p = $('s-debate');
  if (guardProject(p)) return;
  if (!state.cases.length) {
    p.innerHTML = `<div class="card"><div class="empty">先到「案例」阶段添加参考案例，再从案例出发辩论收敛方向。</div></div>`;
    return;
  }
  p.innerHTML = `
    <div class="card">
      <h3>⚖️ 人机辩论 <span class="hint">第 3 步 · 基于任务书 + 案例，收敛发展方向</span></h3>
      <label>拟探索的发展方向</label>
      <input id="deb-direction" placeholder="例：以公共性为主 / 虚实结合 / 向河开放">
      <div class="btn-row">
        <button class="btn primary" id="deb-go">发起辩论</button>
        <button class="btn" id="deb-copy">复制结论</button>
      </div>
    </div>
    <div id="debate-result"></div>
  `;
  $('deb-go').onclick = async () => {
    const direction = $('deb-direction').value.trim();
    if (!direction) return toast('请填写方向', true);
    try {
      const deb = await api(`/api/projects/${state.current.id}/debate`, { method: 'POST', body: JSON.stringify({ direction }) });
      state.debate = deb;
      renderDebateResult();
    } catch (e) { toast(e.message, true); }
  };
  $('deb-copy').onclick = () => {
    const text = state.debate ? `${state.debate.direction} → ${state.debate.resolution}\n${state.debate.draft.map((d) => `· ${d.point}: 正[${d.pro}]\n  反[${d.con}]`).join('\n')}` : '暂无';
    navigator.clipboard?.writeText(text).then(() => toast('已复制')).catch(() => toast('复制失败', true));
  };
}
function renderDebateResult() {
  if (!state.debate) return;
  const d = state.debate;
  $('debate-result').innerHTML = `
    <div class="card debate-card">
      <h3>方向：${esc(d.direction)}</h3>
      <p style="background:#f3efe5;padding:10px 14px;border-radius:8px"><strong>收敛</strong>：${esc(d.resolution)}</p>
      <div class="grid grid-2" style="margin-top:12px">
        ${d.draft.map((x) => `
          <div class="card" style="margin:0">
            <div class="point">${esc(x.point)}</div>
            <div class="prow pro"><strong>正方</strong> ${esc(x.pro)}</div>
            <div class="crow"><strong>反方</strong> ${esc(x.con)}</div>
          </div>`).join('')}
      </div>
    </div>
    <div class="btn-row"><button class="btn" id="deb-next">下一步 → 分区</button></div>
  `;
  $('deb-next').onclick = () => goStage('zoning');
}

// ---------- 分区草图 ----------
async function renderZoning() {
  const p = $('s-zoning');
  if (guardProject(p)) return;
  p.innerHTML = `
    <div class="card">
      <h3>🗺 区位 / 红线分析 → 功能分区草图 <span class="hint">第 4 步 · 基于基地生成分区</span></h3>
      <p class="muted">当前基地描述：${esc(state.current.site || '（未填写，将用默认布局）')}</p>
      <div class="btn-row">
        <button class="btn primary" id="zone-gen">生成功能分区草图</button>
      </div>
    </div>
    <div id="zone-result"></div>
    <div class="card"><h3>历史分区</h3><div id="zone-history">${state.zonings.length ? '' : '<div class="empty">暂无</div>'}</div></div>
  `;
  $('zone-gen').onclick = async () => {
    try {
      const z = await api(`/api/projects/${state.current.id}/zoning`, { method: 'POST' });
      state.zonings.unshift(z);
      renderZoneResult(z);
    } catch (e) { toast(e.message, true); }
  };
  const hist = $('zone-history');
  if (state.zonings.length) {
    hist.innerHTML = state.zonings.map((z) => `
      <div class="row" style="padding:6px 0">
        <span class="muted">${esc(z.name)} · ${esc(z.created_at)}</span>
        <button class="btn sm" data-zone="${z.id}">查看</button>
      </div>`).join('');
    hist.querySelectorAll('[data-zone]').forEach((b) => b.onclick = () => {
      const z = state.zonings.find((x) => String(x.id) === b.dataset.zone);
      renderZoneResult(z);
    });
  }
}
function renderZoneResult(z) {
  $('zone-result').innerHTML = `
    <div class="card">
      <h3>📐 功能分区草图</h3>
      <p>${esc(z.analysis)}</p>
      <div class="svg-holder">${z.svg}</div>
    </div>
    <div class="btn-row">
      <button class="btn" id="zone-svg">⬇ 导出 SVG</button>
      <button class="btn" id="zone-png">⬇ 导出 PNG</button>
      <button class="btn primary" id="zone-model">🔨 建造灰盒模型</button>
      <button class="btn" id="zone-add-chain">采纳并写入思维链</button>
      <button class="btn" id="zone-next">下一步 → 思维链</button>
    </div>
    <div id="model-result"></div>
  `;
  $('zone-svg').onclick = () => downloadText(`${state.current.name}-分区草图.svg`, z.svg, 'image/svg+xml');
  $('zone-png').onclick = () => exportSvgPng(`${state.current.name}-分区草图.svg`, z.svg);
  $('zone-model').onclick = async () => {
    try {
      $('zone-model').disabled = true;
      const mk = await api(`/api/projects/${state.current.id}/model`, { method: 'POST' });
      renderModel(mk);
    } catch (e) { toast(e.message, true); } finally { $('zone-model').disabled = false; }
  };
  $('zone-add-chain').onclick = async () => {
    try {
      await api(`/api/projects/${state.current.id}/chain`, { method: 'POST', body: JSON.stringify({ type: 'sketch', content: `采纳分区：${z.zones.map((x) => x.label).join('、')}（${z.analysis}）` }) });
      toast('已写入思维链');
      await loadProjectData();
    } catch (e) { toast(e.message, true); }
  };
  $('zone-next').onclick = () => stepStage(1);
}

// 渲染「建造灰盒模型」结果：交互式等距 3D 预览 + 可编辑体块 + 下载 OBJ / 规则
function renderModel(mk, editable = true) {
  const r = $('model-result');
  const blocks = mk.blocks || [];
  const rows = blocks.map((b, i) => `
    <tr data-i="${i}">
      <td>${esc(b.label)}<div class="dim">${editable ? `${b.mW}×${b.mD}m` : ''}</div></td>
      <td class="num">${editable ?
        `<input type="number" min="1" max="20" class="mk-l" value="${b.layers}" title="层数"> F` : `${b.layers}F`}</td>
      <td class="num">${editable ?
        `<input type="number" min="2" max="10" step="0.1" class="mk-h" value="${b.floorH}" title="层高m"> m` : `${b.floorH}m`}</td>
      <td class="dim">${esc(b.note || '')}</td>
    </tr>`).join('');
  r.innerHTML = `
    <div class="card">
      <h3>🔨 建造灰盒模型 <span class="hint">在 archai 内概念预览与初调，深化到 SU/Rhino/GH/Revit</span></h3>
      <div class="mk-help">
        ${editable
          ? '<p><b>图上怎么看/怎么改：</b>每根柱子是一个体块。<b>拖中间的角点</b>改它的占地面积；右侧表格直接改「层数」「层高」。改完点下面的 <b>「↻ 重算并更新」</b>，模型和下载包一起刷新。</p><p><b>蓝色那块是主体楼</b>、黄/绿/橙是配楼，颜色只是区分功能，不是定稿。满意后点 <b>「下载 OBJ」</b> 导进 SketchUp / Rhino 继续深化。</p>'
          : `<p>这是根据分区自动生成的概算体块（${blocks.length} 个），占位示意最终建筑高度体量，可直接下载 OBJ 到 SU/Rhino 深化。</p>`}
      </div>
      <div class="mk-wrap">
        <div class="mk-iso">${editable ? isoMassing(blocks) : mk.axo}</div>
        <div class="mk-panel">
          <table class="blk"><thead><tr><th>体块</th><th>层数</th><th>层高</th><th>空间策略</th></tr></thead><tbody>${rows}</tbody></table>
          <p class="dim">${editable ? '改动后点击「↻ 重算并更新」刷新 3D 与下载包。' : ''}</p>
          <p class="dim">${esc(mk.rules.stackingTip)} 总足迹约 ${Math.round(mk.rules.totalFootprint)}m²。</p>
          <div class="btn-row">
            ${editable ? '<button class="btn primary" id="mk-recalc">↻ 重算并更新</button>' : ''}
            <button class="btn" id="mk-obj">⬇ 下载 OBJ（导入 SU/Rhino）</button>
            <button class="btn" id="mk-axo">⬇ 轴测 SVG</button>
            <button class="btn" id="mk-rules">⬇ 参数规则 JSON</button>
          </div>
        </div>
      </div>
    </div>`;
  $('mk-obj').onclick = () => downloadText(`${state.current.name}-灰盒.obj`, mk.obj, 'text/plain');
  $('mk-axo').onclick = () => downloadText(`${state.current.name}-建造轴测.svg`, mk.axo, 'image/svg+xml');
  $('mk-rules').onclick = () => downloadText(`${state.current.name}-模型规则.json`, JSON.stringify(mk.rules, null, 2), 'application/json');
  if (editable) wireIsoDrag(blocks); // 挂载灰盒拖拽手柄（改占地）
  const recalc = $('mk-recalc');
  if (editable && recalc) recalc.onclick = async () => {
    try {
      const body = reifyBlocks(blocks);
      const mk2 = await api(`/api/projects/${state.current.id}/model`, {
        method: 'POST', body: JSON.stringify(body),
      });
      renderModel(mk2, true); toast('已重算灰盒与 OBJ');
    } catch (e) { toast(e.message, true); }
  };
  r.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// 从编辑面板收集每个体块最新 层数/层高（就地取 input 值）
function reifyBlocks(blocks) {
  return (blocks || []).map((b, i) => {
    const tr = document.querySelector(`#model-result tr[data-i="${i}"]`);
    const l = tr ? tr.querySelector('.mk-l') : null;
    const h = tr ? tr.querySelector('.mk-h') : null;
    return {
      label: b.label, mW: b.mW, mD: b.mD, w: b.w, h: b.h,
      ox: b.ox || 0, oy: b.oy || 0,
      layers: l ? Math.max(1, Math.round(l.value) || 1) : b.layers,
      floorH: h ? Math.max(2, parseFloat(h.value) || b.floorH) : b.floorH,
      color: b.color,
    };
  });
}

// 等距灰盒：Canvas 2D 渲染（比 SVG 在此容器更稳，必显示）。返回 <canvas> 元素 HTML。
function isoMassing(blocks) {
  if (!blocks || !blocks.length) return '<canvas class="iso-canvas" width="360" height="280"></canvas>';
  // 等距投影（每米坐标），W/H 用 canvas 属性像素
  const W = 360, H = 280;
  const E = (gx, gy) => [0.866 * (gx - gy), 0.5 * (gx + gy)];
  let gminX = 1e9, gmaxX = -1e9, gminY = 1e9, gmaxY = -1e9;
  for (const b of blocks) for (const [lx, ly] of [[0,0],[1,0],[1,1],[0,1]]) {
    const [sx, sy] = E(b.ox + lx * b.mW, b.oy + ly * b.mD);
    gminX = Math.min(gminX, sx); gmaxX = Math.max(gmaxX, sx); gminY = Math.min(gminY, sy); gmaxY = Math.max(gmaxY, sy);
  }
  const maxH = Math.max(1, ...blocks.map((b) => b.mH || 1));
  const k = Math.min((W - 60) / Math.max(1, gmaxX - gminX), (H - 90) / Math.max(1, gmaxY - gminY));
  const hPix = (mH) => 8 + (mH / maxH) * (H * 0.55);
  const ux = (gx, gy) => (gx - gy) * k * 0.866;
  const uy = (gx, gy, gz) => (gx + gy) * k * 0.5 - gz;
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const b of blocks) {
    const gz = hPix(b.mH);
    for (const [lx, ly, top] of [[0,0,0],[1,0,0],[1,1,0],[0,1,0],[1,1,1]]) {
      const sx = ux(b.ox + lx * b.mW, b.oy + ly * b.mD);
      const sy = uy(b.ox + lx * b.mW, b.oy + ly * b.mD, top ? gz : 0);
      minX = Math.min(minX, sx); maxX = Math.max(maxX, sx); minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
    }
  }
  const cx = (W - (maxX - minX)) / 2 - minX, cy = (H - (maxY - minY)) / 2 - minY;
  // 返回 canvas + 绘制参数（含几何，供 wireIsoDrag 重绘/换算）
  return `<canvas class="iso-canvas" width="${W}" height="${H}" role="img" aria-label="建造灰盒等距预览"
    data-k="${k.toFixed(4)}" data-geom='${JSON.stringify({ cx, cy, k, maxH, hPix: hPix(maxH), W, H })}'></canvas>`;
}

// 拖拽灰盒顶面角点改体块占地（w=开间沿 +x，d=进深沿 +y）。Canvas 事件 + 重绘。
function wireIsoDrag(blocks) {
  const cv = document.querySelector('#model-result .iso-canvas');
  if (!cv) return;
  drawIso(cv, blocks);
  let drag = null;
  const pt = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const geom = () => { try { return JSON.parse(cv.dataset.geom); } catch { return null; } };
  const hitHdl = (p, blocks, geom) => {
    if (!geom) return null;
    const { cx, cy, k } = geom;
    const ux = (gx, gy) => (gx - gy) * k * 0.866, uy = (gx, gy, gz) => (gx + gy) * k * 0.5 - gz;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i], gz = 8 + ((b.mH || 1) / geom.maxH) * (geom.H * 0.55);
      const P = (lx, ly) => ({ x: cx + ux(b.ox + lx * b.mW, b.oy + ly * b.mD), y: cy + uy(b.ox + lx * b.mW, b.oy + ly * b.mD, gz) });
      const t1 = P(1, 0), t2 = P(1, 1);
      if (Math.hypot(p.x - t1.x, p.y - t1.y) < 9) return { i, axis: 'w' };
      if (Math.hypot(p.x - t2.x, p.y - t2.y) < 9) return { i, axis: 'd' };
    }
    return null;
  };
  cv.addEventListener('pointerdown', (e) => {
    const g = geom(); if (!g) return;
    const h = hitHdl(pt(e), blocks, g);
    if (!h) return;
    drag = { i: h.i, axis: h.axis, ax: e.clientX, ay: e.clientY, w0: blocks[h.i].mW, d0: blocks[h.i].mD };
    try { cv.setPointerCapture(e.pointerId); } catch {}
    e.preventDefault();
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const g = geom(); if (!g) return;
    const b = blocks[drag.i];
    const perM = g.k * 0.866; // 每米 = canvas 内部像素（1:1 DPR）
    const dm = (e.clientX - drag.ax) / perM;
    if (drag.axis === 'w') b.mW = Math.max(2, drag.w0 + Math.round(dm));
    else b.mD = Math.max(2, drag.d0 + Math.round(dm));
    const tr = document.querySelector(`#model-result tr[data-i="${drag.i}"]`);
    const cell = tr && tr.querySelector('td:first-child .dim');
    if (cell) cell.textContent = `${Math.round(b.mW)}×${Math.round(b.mD)}m`;
    drawIso(cv, blocks); // 就地重绘，不重注入
    drag = { i: drag.i, axis: drag.axis, ax: e.clientX, ay: e.clientY, w0: b.mW, d0: b.mD };
  });
  cv.addEventListener('pointerup', () => { drag = null; });
  cv.addEventListener('pointercancel', () => { drag = null; });
}

// Canvas 黑底白模型绘制（体块灰阶侧面 + 分区彩顶 + 白字引线 + 双色拖拽手柄）
function drawIso(cv, blocks) {
  const c2 = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  c2.fillStyle = '#16181d'; c2.fillRect(0, 0, W, H);
  if (!blocks || !blocks.length) { c2.fillStyle = '#88909a'; c2.font = '13px sans-serif'; c2.textAlign = 'center'; c2.fillText('暂无可预览体块', W / 2, H / 2); return; }
  let geom; try { geom = JSON.parse(cv.dataset.geom); } catch { return; }
  const { cx, cy, k, maxH } = geom;
  const hPix = (mH) => 8 + (mH / maxH) * (H * 0.55);
  const ux = (gx, gy) => (gx - gy) * k * 0.866;
  const uy = (gx, gy, gz) => (gx + gy) * k * 0.5 - gz;
  const topLid = (hex) => { if (!hex) return '#7fd4ff'; const n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, bb = n & 255; return `rgb(${Math.min(255, r + 95)},${Math.min(255, g + 95)},${Math.min(255, bb + 95)})`; };
  const poly = (pts, fill, stroke, lw) => { c2.beginPath(); pts.forEach((p, i) => i ? c2.lineTo(p.x, p.y) : c2.moveTo(p.x, p.y)); c2.closePath(); c2.fillStyle = fill; c2.fill(); if (stroke) { c2.strokeStyle = stroke; c2.lineWidth = lw || 1; c2.stroke(); } };
  // 地面外框投影
  let aminX = 1e9, amaxX = -1e9, aminY = 1e9, amaxY = -1e9;
  for (const b of blocks) for (const [lx, ly] of [[0,0],[1,0],[1,1],[0,1]]) {
    const ax = cx + ux(b.ox + lx * b.mW, b.oy + ly * b.mD), ay = cy + uy(b.ox + lx * b.mW, b.oy + ly * b.mD, 0);
    aminX = Math.min(aminX, ax); amaxX = Math.max(amaxX, ax); aminY = Math.min(aminY, ay); amaxY = Math.max(amaxY, ay);
  }
  poly([[aminX - 6, aminY + 6], [amaxX + 6, aminY + 6], [amaxX + 6, amaxY + 6], [aminX - 6, amaxY + 6]], '#1e2229', '#3a424d', 1);
  blocks.forEach((b) => {
    const w = b.mW || 1, d = b.mD || 1, gz = hPix(b.mH);
    const G = (lx, ly, z) => { const gx = b.ox + lx * w, gy = b.oy + ly * d; return { x: cx + ux(gx, gy), y: cy + uy(gx, gy, z) }; };
    const c = [[0,0],[1,0],[1,1],[0,1]].map(([lx, ly]) => G(lx, ly, 0));
    const t = [[0,0],[1,0],[1,1],[0,1]].map(([lx, ly]) => G(lx, ly, gz));
    const lid = b.color || '#56ccf2';
    poly([c[1], c[2], t[2], t[1]], '#9aa3ad', 'rgba(255,255,255,0.9)', 1.2); // 右面
    poly([c[0], c[1], t[1], t[0]], '#d2d8de', 'rgba(255,255,255,0.9)', 1.2); // 左面
    poly(t, topLid(lid), '#ffffff', 1.5); // 顶面
    // 名字与层数直接印在顶面上（图自己说话，不用猜）
    const mX = (t[0].x + t[2].x) / 2, mY = (t[0].y + t[2].y) / 2;
    const lX = mX, lY = mY - 3;
    c2.textAlign = 'center';
    c2.font = '700 15px system-ui, -apple-system, sans-serif';
    const label = b.label;
    const nameW = c2.measureText(label).width;
    // 顶面中心铺一个半透明深色底，保证字在任何颜色顶上都看得清
    c2.fillStyle = 'rgba(12,16,22,0.72)';
    c2.beginPath();
    c2.roundRect ? c2.roundRect(lX - nameW / 2 - 6, lY - 12, nameW + 12, 17, 4) : c2.rect(lX - nameW / 2 - 6, lY - 12, nameW + 12, 17);
    c2.fill();
    c2.fillStyle = '#ffffff';
    c2.fillText(label, lX, lY);
    c2.font = '700 11px system-ui, sans-serif';
    const sub = `${b.layers}F · ${Math.round(b.mH || 0)}m高`;
    c2.fillStyle = 'rgba(255,255,255,0.95)';
    c2.fillText(sub, lX, lY + 16);
    // 双色拖拽手柄
    c2.fillStyle = '#ff5252'; c2.strokeStyle = '#fff'; c2.lineWidth = 2;
    c2.beginPath(); c2.arc(t[1].x, t[1].y, 4.5, 0, 6.283); c2.fill(); c2.stroke();
    c2.fillStyle = '#4fc3f7'; c2.beginPath(); c2.arc(t[2].x, t[2].y, 4.5, 0, 6.283); c2.fill(); c2.stroke();
  });
}

// ---------- 思维链 ----------
async function renderChain() {
  const p = $('s-chain');
  if (guardProject(p)) return;
  await loadProjectData();
  const entries = (state.chain && state.chain.entry) || [];
  p.innerHTML = `
    <div class="card">
      <h3>思维链 <span class="hint">第 5 步 · 沉淀并复盘推导过程</span></h3>
      <label>追加一条思维笔记</label>
      <textarea id="chain-input" placeholder="记录此刻的设计思考 / 结论 …"></textarea>
      <div class="btn-row">
        <button class="btn primary" id="chain-add">追加笔记</button>
        <button class="btn" id="chain-export">导出 Markdown</button>
      </div>
    </div>
    <div class="card">
      <h3>推导记录</h3>
      <div id="chain-list">${entries.length ? entries.map((e) => `
        <div class="chain-item">
          <span class="chain-type">${esc(e.type)}</span><span class="chain-time">${esc(e.step)} · ${esc((e.ts || '').slice(0, 16))}</span>
          <div>${esc(e.content)}</div>
        </div>`).join('') : '<div class="empty">思维链还是空的，去走一遍「案例→辩论→分区」吧</div>'}
      </div>
    </div>
  `;
  $('chain-add').onclick = async () => {
    const content = $('chain-input').value.trim();
    if (!content) return toast('请填写笔记内容', true);
    try {
      await api(`/api/projects/${state.current.id}/chain`, { method: 'POST', body: JSON.stringify({ type: 'note', content }) });
      toast('已追加');
      await renderChain();
    } catch (e) { toast(e.message, true); }
  };
  $('chain-export').onclick = async () => {
    const cid = state.chain.id;
    const data = await (await fetch(`/api/chain/${cid}/markdown`)).text();
    const blob = new Blob([data], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `思维链-${state.current.name}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast('已导出');
  };
}

// ---------- 素材库 ----------
async function renderAssets() {
  const p = $('s-assets');
  if (guardProject(p)) return;
  p.innerHTML = `
    <div class="card">
      <h3>素材 / 出图积累库 <span class="hint">沉淀建模与出图素材，供深化复用</span></h3>
      <label>素材名称</label><input id="a-name" placeholder="例：入口广场参考图">
      <div class="row" style="gap:6px;align-items:end">
        <div style="flex:1"><label>类型</label>
          <select id="a-kind"><option value="image">图片</option><option value="model">模型</option><option value="reference">参考文献</option></select>
        </div>
        <div style="flex:2"><label>路径 / 链接</label><input id="a-path" placeholder="素材存储位置或URL"></div>
      </div>
      <label>备注</label><textarea id="a-note" placeholder="用途、风格、取用要点…"></textarea>
      <div class="btn-row"><button class="btn primary" id="a-add">登记素材</button></div>
    </div>
    <div class="card"><h3>素材清单</h3>
      <div id="a-list">${state.assets.length ? `<div class="grid grid-3">${state.assets.map((a) => `
        <div class="asset-item">
          <div class="row"><strong>${esc(a.name)}</strong><span class="muted">${({"image":"图片","model":"模型","reference":"参考"})[a.kind] || a.kind}</span></div>
          ${a.path ? `<div class="mono">${esc(a.path)}</div>` : ''}
          ${a.note ? `<div class="muted" style="margin-top:4px">${esc(a.note)}</div>` : ''}
        </div>`).join('')}</div>` : '<div class="empty">还没有素材</div>'}</div>
    </div>
  `;
  $('a-add').onclick = async () => {
    const name = $('a-name').value.trim();
    if (!name) return toast('请填写素材名称', true);
    try {
      await api(`/api/projects/${state.current.id}/assets`, { method: 'POST', body: JSON.stringify({ name, kind: $('a-kind').value, path: $('a-path').value.trim(), note: $('a-note').value }) });
      toast('已登记');
      await loadProjectData();
      renderAssets();
    } catch (e) { toast(e.message, true); }
  };
}

// ---------- 风格探索 ----------
async function renderStyle() {
  const p = $('s-style');
  if (guardProject(p)) return;
  await loadProjectData();
  p.innerHTML = `
    <div class="card">
      <h3>风格探索 <span class="hint">第 5 步 · 基于任务书 + 案例文本，离线评估风格倾向</span></h3>
      <p class="muted">风格探索从 现代简约 / 乡土在地 / 参数化 / 空间营造 / 温暖人文 / 绿色低碳 等维度按任务书与案例关键词评分，仅供设计方向参考。</p>
      <div class="btn-row">
        <button class="btn primary" id="sty-go">评估风格倾向</button>
      </div>
    </div>
    <div id="sty-result"></div>
  `;
  $('sty-go').onclick = async () => {
    try {
      const r = await api(`/api/projects/${state.current.id}/style`, { method: 'POST' });
      renderStyleResult(r);
    } catch (e) { toast(e.message, true); }
  };
}
function renderStyleResult(r) {
  const max = Math.max(...r.dims.map((d) => d.score));
  $('sty-result').innerHTML = `
    <div class="card">
      <h3>风格维度评估</h3>
      <p><strong>倾向：</strong>${r.leading.map((l) => esc(l)).join(' / ') || '（暂无明显倾向，参考全部维度）'}</p>
      <div class="bar-list">
        ${r.dims.sort((a, b) => b.score - a.score).map((d) => `
        <div class="bar-row">
          <span class="bar-label">${esc(d.label)}</span>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.round(d.score / 10 * 100)}%"></div></div>
          <span class="bar-num">${d.score.toFixed(1)}</span>
        </div>`).join('')}
      </div>
      <p style="margin-top:14px;background:#f3efe5;padding:10px 14px;border-radius:8px"><strong>AI 建议：</strong>${esc(r.suggestion)}</p>
    </div>
    <div class="btn-row"><button class="btn primary" id="sty-next">下一步 → 思维链</button></div>
  `;
  $('sty-next').onclick = () => goStage('chain');
}

// ---------- 设置页 ----------
async function renderSettings() {
  const p = $('tab-settings');
  let s;
  try { s = await api('/api/settings'); } catch (e) { toast(e.message, true); return; }
  const ai = s.ai || {};
  const hideKey = ai.apiKey === '***';
  const ver = await api('/api/health').catch(() => ({}));
  p.innerHTML = `
    <div style="max-width:820px;margin:0 auto">
      <div class="card">
        <h3>⚙️ 设置</h3>
        <p class="muted">当前 AI 模式：<b>${esc(ver.ai || ai.provider || 'mock')}</b>（配置保存在 <code>${esc(s._file || 'server/data/settings.json')}</code>，保存即生效，无需重启）</p>
      </div>
      <div class="card">
        <h3>🤖 AI 接入</h3>
        <label>Provider</label>
        <select id="st-provider">
          <option value="mock" ${ai.provider === 'mock' ? 'selected' : ''}>mock（离线桩，无需联网）</option>
          <option value="openai" ${ai.provider === 'openai' ? 'selected' : ''}>OpenAI 兼容接口（DeepSeek / OpenAI / 本地 Ollama 等）</option>
        </select>
        <label>接口地址 baseUrl</label><input id="st-url" value="${esc(ai.baseUrl || '')}" placeholder="https://api.openai.com/v1">
        <label>API Key</label>
        <input id="st-key" type="password" value="${hideKey ? '' : esc(ai.apiKey || '')}" placeholder="${hideKey ? '（已保存，留空则不修改）' : 'sk-...'}">
        <label>模型 model</label><input id="st-model" value="${esc(ai.model || '')}" placeholder="gpt-4o-mini / deepseek-chat 等">
        <div class="row" style="gap:12px">
          <div style="flex:1"><label>采样温度 temperature</label>
            <input id="st-temp" type="number" min="0" max="2" step="0.1" value="${esc(ai.temperature ?? 0.7)}">
          </div>
          <div style="flex:1"><label>超时（秒）</label>
            <input id="st-timeout" type="number" min="5" step="5" value="${esc((ai.timeoutMs || 30000) / 1000)}">
          </div>
        </div>
        <div class="muted" style="margin-top:8px">真实接口需在下方填入 baseUrl + Key + 模型；未配置时自动回退 mock 占位，不影响离线使用。</div>
      </div>
      <div class="card">
        <h3>🆓 本机免费模型（Our Free Model 网关）</h3>
        <p class="muted">无需填 Key：自动使用本机安装的「Our Free Model」插件网关（127.0.0.1:8326）免费额度，撒布 DeepSeek / Kimi 等百余个免费模型。Key 在本机自用、不回显不落盘。</p>
        <div id="fg-status" class="muted" style="margin:6px 0">…</div>
        <div class="row" style="gap:12px;align-items:flex-end">
          <div style="flex:1">
            <label>选择免费模型</label>
            <select id="st-fg-model" disabled>
              <option value="">点击下方加载清单</option>
            </select>
          </div>
          <button class="btn" id="st-fg-load">加载模型清单</button>
          <button class="btn" id="st-fg-apply" disabled>选用此模型</button>
        </div>
        <div class="muted" style="margin-top:6px">「选用此模型」会把接口地址填入上方 AI 接入并启用网关 Key；保存后即用该免费模型。免费模型多为推理型，max_tokens 已自动放大。</div>
      </div>
      <div class="card">
        <h3>🌍 通用</h3>
        <label>输出语言</label>
        <select id="st-locale">
          <option value="zh" ${(s.general && s.general.locale) !== 'en' ? 'selected' : ''}>中文</option>
          <option value="en" ${s.general && s.general.locale === 'en' ? 'selected' : ''}>English</option>
        </select>
      </div>
      <div class="card">
        <h3>🎨 风格探索维度</h3>
        <label>启用的维度（不勾 = 全部）</label>
        <div id="st-dims" class="row" style="flex-wrap:wrap;gap:8px">
          ${(['现代简约','乡土在地','参数化表达','空间营造','温暖人文','绿色低碳']).map((d) => {
            const dims = (s.style && s.style.enabledDims) || [];
            const checked = dims.length === 0 || dims.includes(d);
            return `<label class="check" style="margin:0">
              <input type="checkbox" data-dim="${esc(d)}" ${checked ? 'checked' : ''}> ${d}
            </label>`;
          }).join('')}
        </div>
        <div class="muted" style="margin-top:6px">风格评分只会从启用的维度里评估。</div>
      </div>
      <div class="btn-row">
        <button class="btn primary" id="st-save">保存设置</button>
        <button class="btn" id="st-test">测试 AI 连接</button>
        <button class="btn" id="st-reset">恢复默认</button>
      </div>
    </div>
  `;
  $('st-save').onclick = () => saveSettings();
  $('st-test').onclick = () => testAi();
  $('st-reset').onclick = async () => {
    const d = await api('/api/settings'); // ignore, just re-render after reset
    await api('/api/settings', { method: 'PUT', body: JSON.stringify({ ai: { provider: 'mock', baseUrl: '', apiKey: '', model: '', temperature: 0.7, timeoutMs: 30000 }, general: { locale: 'zh' }, style: { enabledDims: [] } }) });
    toast('已恢复默认'); renderSettings();
  };
  // —— 本机免费模型网关 ——
  const fgStatus = $('fg-status');
  const fgModel = $('st-fg-model');
  const fgApply = $('st-fg-apply');
  try {
    const r = await api('/api/ai-models');
    fgStatus.innerHTML = r.ok
      ? `✅ 网关连通，共 <b>${r.count}</b> 个免费模型 · ${esc(r.gatewayNote || '')}`
      : `⚠️ 网关暂不可用：${esc(r.error || '')} · ${esc(r.gatewayNote || '')}`;
    if (r.ok && r.models && r.models.length) {
      const cur = (ai.freeGateway && ai.freeGateway.model) || '';
      fgModel.disabled = false;
      fgModel.innerHTML = `<option value="">— 选择免费模型 —</option>` + r.models.map((m) =>
        `<option value="${esc(m.id)}" ${m.id === cur ? 'selected' : ''}>${esc(m.id.split('/').pop())}  <span class="muted">(${esc(m.id)})</span></option>`
      ).join('');
      fgApply.disabled = false;
    }
  } catch (e) { fgStatus.innerHTML = `⚠️ ${esc(e.message)}`; }
  $('st-fg-load').onclick = () => renderSettings();
  $('st-fg-apply').onclick = () => {
    const m = fgModel.value;
    if (!m) return toast('先选一个免费模型', true);
    // 把用户所选免费模型回填到 AI 接入，并启用网关 Key
    state.fgSelected = true;
    const fgBase = (ai.freeGateway && ai.freeGateway.baseUrl) || 'http://127.0.0.1:8326/v1';
    $('st-url').value = fgBase;
    $('st-model').value = m;
    $('st-key').value = ''; // 网关用内建 key，不要求用户填
    toast('已选用免费模型：' + m.split('/').pop() + '，保存即可生效');
  };
}

function collectSettings() {
  const activeDims = Array.from(document.querySelectorAll('#st-dims input[data-dim]:checked')).map((x) => x.dataset.dim);
  const provider = $('st-provider').value;
  const baseUrl = $('st-url').value.trim();
  const model = $('st-model').value.trim();
  // 是否走本机免费网关：选中了免费模型、且接口指向网关、或显式标记
  const fgChosen = state.fgSelected && baseUrl.includes('127.0.0.1:8326');
  const ai = {
    provider,
    baseUrl,
    apiKey: $('st-key').value.trim(),
    model,
    temperature: parseFloat($('st-temp').value) || 0.7,
    timeoutMs: Math.max(5, (parseInt($('st-timeout').value, 10) || 30) * 1000),
    freeGateway: { useGatewayKey: fgChosen, baseUrl: baseUrl || 'http://127.0.0.1:8326/v1' },
  };
  // 若 Key 已保存且本次留空，则不覆盖（保留原 Key）
  if ($('st-key').placeholder.includes('已保存') && !ai.apiKey) delete ai.apiKey;
  return { ai, general: { locale: $('st-locale').value }, style: { enabledDims: activeDims } };
}

async function saveSettings() {
  try {
    const r = await api('/api/settings', { method: 'PUT', body: JSON.stringify(collectSettings()) });
    toast('设置已保存 · AI 当前 ' + (r.aiActive || ''));
  } catch (e) { toast('保存失败：' + e.message, true); }
}

async function testAi() {
  const btn = $('st-test');
  const prev = btn.textContent;
  btn.disabled = true; btn.textContent = '测试中…';
  try {
    // 用暂存（未保存）配置试探：临时保存 → 直接调一次 AI → 立刻还原
    const settings = collectSettings();
    if (settings.ai.provider === 'mock') { toast('当前 mock 模式，无需测试连接'); return; }
    // 临时保存并验证
    const keep = await api('/api/settings');
    await api('/api/settings', { method: 'PUT', body: JSON.stringify(settings) });
    // 用一个轻量 AI 调用试探：风格（需项目）或直接备忘 ask
    const proj = (await api('/api/projects').catch(() => []))[0];
    let probe;
    if (proj) probe = await api(`/api/projects/${proj.id}/memoranda/ask`, { method: 'POST', body: JSON.stringify({ content: '连接测试' }) });
    else {
      const h = await api('/api/health');
      probe = { answer: h.ai };
    }
    await api('/api/settings', { method: 'PUT', body: JSON.stringify({ ai: keep.ai, general: keep.general, style: keep.style }) });
    btn.disabled = false; btn.textContent = prev;
    const ans = probe && probe.answer ? probe.answer : '（无返回）';
    toast(ans.startsWith('【') ? 'AI 结果（可能是占位）：' + ans.slice(0, 40) : '✅ AI 连接正常：' + ans.slice(0, 40));
  } catch (e) {
    btn.disabled = false; btn.textContent = prev;
    toast('测试失败：' + e.message, true);
  }
}

// ---------- 全局备忘录小册 ----------
function initMemo() {
  $('memo-fab').onclick = () => { $('memo-pane').classList.toggle('hidden'); if (!state.memos) loadMemos(); };
  $('memo-close').onclick = () => $('memo-pane').classList.add('hidden');
  $('memo-add').onclick = () => saveMemo(false);
  $('memo-text').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveMemo($('memo-ask') && false); } });
  $('memo-ask').onclick = async () => {
    const text = $('memo-text').value.trim();
    if (!text) return toast('先写点什么', true);
    if (!state.current) return toast('请先选择项目', true);
    try {
      const btn = $('memo-ask'); btn.disabled = true; btn.textContent = '思考中…';
      const r = await api(`/api/projects/${state.current.id}/memoranda/ask`, { method: 'POST', body: JSON.stringify({ content: text }) });
      $('memo-text').value = '';
      await loadMemos();
      toast('AI 已回复');
      btn.disabled = false; btn.textContent = 'AI';
    } catch (e) { toast(e.message, true); btn.disabled = false; btn.textContent = 'AI'; }
  };
}
async function saveMemo() {
  const text = $('memo-text').value.trim();
  if (!text) return toast('写点什么再保存', true);
  if (!state.current) return toast('请先选择项目', true);
  try {
    await api(`/api/projects/${state.current.id}/memoranda`, { method: 'POST', body: JSON.stringify({ content: text }) });
    $('memo-text').value = '';
    await loadMemos();
  } catch (e) { toast(e.message, true); }
}
async function loadMemos() {
  if (!state.current) { state.memos = []; }
  else state.memos = await api(`/api/projects/${state.current.id}/memoranda`).catch(() => []);
  renderMemos();
}
function renderMemos() {
  const list = $('memo-list');
  if (!list) return;
  const ms = state.memos || [];
  list.innerHTML = ms.length ? ms.map((m) => `
    <div class="memo-item ${m.role === 'ai' ? 'ai' : ''}">
      <div class="memo-bubble">${m.role === 'ai' ? '🤖 ' : ''}${esc(m.content)}</div>
      ${m.role === 'user' ? `<button class="btn sm" style="margin-top:4px" data-delmemo="${m.id}">✕</button>` : ''}
    </div>`).join('') : '<div class="empty small">暂无备忘，右上角记一句，或向 AI 提问</div>';
}

// ---------- 通用 ----------
function guardProject(p) {
  if (!state.current) {
    p.innerHTML = '<div class="card"><div class="empty">请先在「项目」页创建或选择项目。</div></div>';
    return true;
  }
  return false;
}

// 事件委托：案例故事板 + 附件删除 + 备忘删除
document.addEventListener('click', async (e) => {
  const cs = e.target.closest('.case-item[data-case]');
  if (cs && $('tab-stage').classList.contains('active')) {
    openStoryboard(Number(cs.dataset.case));
    return;
  }
  const delatt = e.target.closest('[data-delatt]');
  if (delatt) {
    await api(`/api/attachments/${delatt.dataset.delatt}`, { method: 'DELETE' });
    toast('附件已删除');
    await renderBrief();
    return;
  }
  const delmem = e.target.closest('[data-delmemo]');
  if (delmem) {
    await api(`/api/memoranda/${delmem.dataset.delmemo}`, { method: 'DELETE' });
    await loadMemos();
  }
});

// ---------- 启动 ----------
initMemo();
loadProjects().catch((e) => toast('加载失败：' + e.message, true));
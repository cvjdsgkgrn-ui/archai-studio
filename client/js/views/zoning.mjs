// 第 4 步：分区。可拖拽、可改尺寸，保存后重算 SVG 与面积。
import { api, fileUrl } from '../api.mjs';
import { $, $$, esc, toast, busy, confirmDialog, fmtDate, num, emptyState } from '../ui.mjs';
import { navigate } from '../nav.mjs';

const VIEW_W = 1000;
const VIEW_H = 640;
const PAD = { l: 44, r: 44, t: 52, b: 78 };

const KIND_LABEL = {
  volume: '建筑体量', support: '辅助空间', plaza: '入口广场', landscape: '景观绿地', circulation: '交通组织',
};

let selectedZoneId = null;
let dirty = false;

function zoneFill(z) {
  return z.color || '#c3ccd4';
}

function overlaps(zones) {
  let count = 0;
  for (let i = 0; i < zones.length; i += 1) {
    for (let j = i + 1; j < zones.length; j += 1) {
      const a = zones[i];
      const b = zones[j];
      if (a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y) count += 1;
    }
  }
  return count;
}

function frame(zoning) {
  const siteW = Number(zoning.site_w) || 80;
  const siteD = Number(zoning.site_d) || 60;
  const innerW = VIEW_W - PAD.l - PAD.r;
  const innerH = VIEW_H - PAD.t - PAD.b;
  const scale = Math.min(innerW / siteW, innerH / siteD);
  const w = siteW * scale;
  const h = siteD * scale;
  const ox = PAD.l + (innerW - w) / 2;
  const oy = PAD.t + (innerH - h) / 2;
  return { siteW, siteD, scale, ox, oy, w, h };
}

function drawSvg(zoning, list, selected) {
  const f = frame(zoning);
  const area = Number(zoning.site_area) || f.siteW * f.siteD;
  const gridStep = f.siteW >= 100 ? 20 : f.siteW >= 50 ? 10 : 5;
  const grid = [];
  for (let g = gridStep; g < f.siteW; g += gridStep) {
    const x = f.ox + g * f.scale;
    grid.push(`<line x1="${x}" y1="${f.oy}" x2="${x}" y2="${f.oy + f.h}" />`);
  }
  for (let g = gridStep; g < f.siteD; g += gridStep) {
    const y = f.oy + g * f.scale;
    grid.push(`<line x1="${f.ox}" y1="${y}" x2="${f.ox + f.w}" y2="${y}" />`);
  }

  const shapes = list.map((z) => {
    const x = f.ox + (z.x / 100) * f.w;
    const y = f.oy + (z.y / 100) * f.h;
    const w = (z.w / 100) * f.w;
    const h = (z.h / 100) * f.h;
    const on = z.id === selected;
    const zoneArea = Math.round((z.w * z.h) / 10000 * area);
    const showMeta = w > 74 && h > 34;
    // 概念平面落库的分区带真实多边形：按形状画，拖动仍按外接矩形（拖的是块不是形状）。
    const poly = Array.isArray(z.polygon) && z.polygon.length >= 3
      ? z.polygon.map((p) => `${(f.ox + (p.x / 100) * f.w).toFixed(1)},${(f.oy + (p.y / 100) * f.h).toFixed(1)}`).join(' ')
      : '';
    const shape = poly
      ? `<polygon class="zone-fill" points="${poly}" fill="${zoneFill(z)}" stroke="#3c3c36" stroke-width="1" opacity="0.94"/>`
      : `<rect class="zone-fill" x="${x}" y="${y}" width="${w}" height="${h}" fill="${zoneFill(z)}" stroke="#3c3c36" stroke-width="1" opacity="0.94"/>`;
    return `<g class="zone-shape ${on ? 'is-selected' : ''}" data-zone="${esc(z.id)}" tabindex="0" role="button" aria-label="${esc(z.label)}，${zoneArea} 平方米">
      ${shape}
      <text class="zone-label" x="${x + w / 2}" y="${y + h / 2 - (showMeta ? 4 : 0)}" text-anchor="middle" dominant-baseline="middle" font-size="${w > 140 ? 15 : 12}" fill="#23231f">${esc(z.label)}</text>
      ${showMeta ? `<text class="zone-label" x="${x + w / 2}" y="${y + h / 2 + 14}" text-anchor="middle" font-size="10.5" fill="#5b5b52">${zoneArea} m²${z.floors ? ` · ${z.floors}F` : ''}</text>` : ''}
      ${on ? `<rect class="zone-handle" data-handle="${esc(z.id)}" x="${x + w - 9}" y="${y + h - 9}" width="14" height="14" fill="#a8402f" stroke="#fff" stroke-width="1.5"/>` : ''}
    </g>`;
  }).join('');

  return `<svg viewBox="0 0 ${VIEW_W} ${VIEW_H}" xmlns="http://www.w3.org/2000/svg" id="zoning-svg" aria-label="功能分区草图">
    <rect width="${VIEW_W}" height="${VIEW_H}" fill="#f7f4ec"/>
    <text x="${PAD.l}" y="30" font-family="Songti SC, serif" font-size="20" fill="#1f1f1b">${esc(zoning.name || '功能分区')}</text>
    <text x="${VIEW_W - PAD.r}" y="30" text-anchor="end" font-family="PingFang SC, sans-serif" font-size="11" fill="#7a7566">红线 ${num(f.siteW)} × ${num(f.siteD)} m · 用地 ${num(area, 0)} m² · 第 ${zoning.revision || 1} 版</text>
    <g stroke="#ddd7c8" stroke-width="0.6">${grid.join('')}</g>
    <rect x="${f.ox}" y="${f.oy}" width="${f.w}" height="${f.h}" fill="#efeadd" />
    ${shapes}
    <rect x="${f.ox}" y="${f.oy}" width="${f.w}" height="${f.h}" fill="none" stroke="#b0392b" stroke-width="1.3" stroke-dasharray="10 5"/>
    <g transform="translate(${VIEW_W - PAD.r - 10},${PAD.t + 18})">
      <path d="M0,-16 L6,7 L0,3 L-6,7 Z" fill="#23231f"/>
      <text x="0" y="20" text-anchor="middle" font-size="9.5" fill="#23231f" font-family="PingFang SC, sans-serif">N</text>
    </g>
    <g transform="translate(${PAD.l},${VIEW_H - 34})">
      <line x1="0" y1="0" x2="${10 * f.scale}" y2="0" stroke="#23231f" stroke-width="1.2"/>
      <line x1="0" y1="-4" x2="0" y2="4" stroke="#23231f" stroke-width="1.2"/>
      <line x1="${10 * f.scale}" y1="-4" x2="${10 * f.scale}" y2="4" stroke="#23231f" stroke-width="1.2"/>
      <text x="${5 * f.scale}" y="-8" text-anchor="middle" font-size="9.5" fill="#23231f">10 m</text>
    </g>
  </svg>`;
}

// 拖动时只更新被拖的那一块，避免重建 SVG 打断指针捕获。
function syncZoneNode(svg, zone, f, zoning) {
  const group = svg.querySelector(`[data-zone="${CSS.escape(zone.id)}"]`);
  if (!group) return;
  const x = f.ox + (zone.x / 100) * f.w;
  const y = f.oy + (zone.y / 100) * f.h;
  const w = (zone.w / 100) * f.w;
  const h = (zone.h / 100) * f.h;
  const rect = group.querySelector('rect.zone-fill');
  if (rect) {
    rect.setAttribute('x', x);
    rect.setAttribute('y', y);
    rect.setAttribute('width', w);
    rect.setAttribute('height', h);
  }
  const texts = group.querySelectorAll('text');
  if (texts[0]) {
    texts[0].setAttribute('x', x + w / 2);
    texts[0].setAttribute('y', y + h / 2 - (texts.length > 1 ? 4 : 0));
    texts[0].textContent = zone.label;
  }
  if (texts[1]) {
    const area = Number(zoning.site_area) || f.siteW * f.siteD;
    texts[1].setAttribute('x', x + w / 2);
    texts[1].setAttribute('y', y + h / 2 + 14);
    texts[1].textContent = `${Math.round((zone.w * zone.h) / 10000 * area)} m²${zone.floors ? ` · ${zone.floors}F` : ''}`;
  }
  const handle = group.querySelector('.zone-handle');
  if (handle) {
    handle.setAttribute('x', x + w - 9);
    handle.setAttribute('y', y + h - 9);
  }
}

function inspectorRow(z) {  return `<div class="zone-row ${z.id === selectedZoneId ? 'is-selected' : ''}" data-row="${esc(z.id)}">
    <div class="zone-row-head">
      <span class="swatch" style="background:${zoneFill(z)}"></span>
      <input class="zone-label-input" data-label="${esc(z.id)}" value="${esc(z.label)}" aria-label="分区名称">
      <select class="select" data-kind="${esc(z.id)}" style="width:96px;padding:2px 20px 2px 6px;font-size:11.5px">
        ${Object.entries(KIND_LABEL).map(([k, label]) => `<option value="${k}" ${z.kind === k ? 'selected' : ''}>${label}</option>`).join('')}
      </select>
    </div>
    <div class="zone-fields">
      <label>X<input class="input" type="number" step="0.5" data-f="${esc(z.id)}:x" value="${num(z.x, 1)}"></label>
      <label>Y<input class="input" type="number" step="0.5" data-f="${esc(z.id)}:y" value="${num(z.y, 1)}"></label>
      <label>宽<input class="input" type="number" step="0.5" min="1" data-f="${esc(z.id)}:w" value="${num(z.w, 1)}"></label>
      <label>深<input class="input" type="number" step="0.5" min="1" data-f="${esc(z.id)}:h" value="${num(z.h, 1)}"></label>
    </div>
    <div class="zone-tools">
      <label class="check small" style="gap:4px">层数
        <input class="input sm" style="width:52px" type="number" min="0" max="30" data-f="${esc(z.id)}:floors" value="${z.floors || 0}">
      </label>
      <span class="spacer" style="flex:1"></span>
      <button class="btn ghost icon sm danger" type="button" data-zone-del="${esc(z.id)}" title="删除分区" aria-label="删除分区">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" stroke="currentColor" stroke-width="1.3"/></svg>
      </button>
    </div>
  </div>`;
}

export async function renderZoning(root, state) {
  const p = state.project;
  const siteData = p.site_data || {};
  root.innerHTML = `
    <div class="page-head">
      <p class="eyebrow">Stage 04 · Zoning</p>
      <h1>分区</h1>
      <p class="lede">先定结构，再谈造型。分区按真实尺寸排布，拖动能改位置，右下角红点能改大小；导出 SVG 后可在 CAD / Illustrator 里继续画。</p>
    </div>

    <div class="card" style="margin-bottom:16px">
      <div class="form-grid" style="align-items:end">
        <label class="field" style="margin:0"><span class="field-label">宽度 m</span><input class="input mono" id="site-w" type="number" min="1" step="0.5" value="${siteData.width || state.overview?.latest?.zoning?.site_w || 80}"></label>
        <label class="field" style="margin:0"><span class="field-label">进深 m</span><input class="input mono" id="site-d" type="number" min="1" step="0.5" value="${siteData.depth || state.overview?.latest?.zoning?.site_d || 60}"></label>
        <label class="field" style="margin:0"><span class="field-label">面积 m² <span class="field-hint">留空自动算</span></span><input class="input mono" id="site-a" type="number" min="1" step="1" value=""></label>
        <label class="field" style="margin:0"><span class="field-label">临街面</span>
          <select class="select" id="street">
            ${[['south', '南'], ['north', '北'], ['east', '东'], ['west', '西'], ['', '未知']].map(([v, l]) => `<option value="${v}" ${String(siteData.street || 'south') === v ? 'selected' : ''}>${l}侧临街</option>`).join('')}
          </select>
        </label>
      </div>
      <div class="btn-row" style="margin-top:14px">
        <button class="btn primary" id="gen">生成分区</button>
        <button class="btn" id="gen-ai">AI 辅助功能构成</button>
        <button class="btn" id="gen-concept" title="按关系骨架排布，非矩形分区，可保留斜边">概念平面（骨架驱动）</button>
        <span class="spacer"></span>
        <select class="select" id="history" style="width:auto;max-width:280px"></select>
      </div>
      <p class="faint small" style="margin-top:8px">概念示意；退距、消防车道与日照需在深化时复核。</p>
    </div>

    <div id="zoning-body"></div>`;

  let zonings = [];
  let current = null;
  let zones = [];
  const body = $('#zoning-body');
  const history = $('#history');

  const load = async (zoningId = null) => {
    try {
      zonings = await api.get(`/projects/${p.id}/zonings`);
    } catch (err) {
      body.innerHTML = emptyState({ title: '读取失败', body: err.message });
      return;
    }
    history.innerHTML = zonings.length
      ? zonings.map((z) => `<option value="${z.id}">${esc(z.name)} · ${fmtDate(z.created_at)}</option>`).join('')
      : '<option>还没有分区</option>';
    if (!zonings.length) {
      body.innerHTML = emptyState({
        title: '还没有分区',
        body: '填好基地尺寸，点「生成分区」。生成后可以拖动分区、修改尺寸，再导出或继续做体块。',
      });
      return;
    }
    const target = zonings.find((z) => String(z.id) === String(zoningId)) || zonings[0];
    current = target;
    zones = target.zones.map((z) => ({ ...z }));
    selectedZoneId = zones[0]?.id || null;
    history.value = target.id;
    dirty = false;
    // 输入框跟着「正在编辑的这个分区」走，而不是项目的 site_data：
    // 否则从历史里切到别的分区、或改过尺寸后刷新，输入框显示的是另一组尺寸，
    // 一点保存就把这个分区悄悄改回那组值。
    $('#site-w').value = current.site_w || '';
    $('#site-d').value = current.site_d || '';
    $('#site-a').value = '';
    syncAreaHint();
    paint();
  };

  // 面积留空时由服务端按「宽 × 进深」算；若当前基地不是按宽×进深量出来的（比如 100×50 但红线内 6000 m²），
  // 就把服务端记着的真实面积当提示，免得用户以为一点保存面积就会变成 5000。
  function syncAreaHint() {
    const w = Number($('#site-w').value) || 0;
    const d = Number($('#site-d').value) || 0;
    const sameSite = current
      && Math.abs(w - (Number(current.site_w) || 0)) < 0.01
      && Math.abs(d - (Number(current.site_d) || 0)) < 0.01;
    const stored = sameSite ? Number(current.site_area) || 0 : 0;
    $('#site-a').placeholder = stored > 0 ? String(Math.round(stored)) : w > 0 && d > 0 ? String(Math.round(w * d)) : '自动';
  }
  $('#site-w').addEventListener('input', syncAreaHint);
  $('#site-d').addEventListener('input', syncAreaHint);

  const paint = () => {
    if (!current) return;
    const overlapCount = overlaps(zones);
    body.innerHTML = `
      <div class="zoning-layout">
        <div>
          <div class="canvas-frame">${drawSvg(current, zones, selectedZoneId)}</div>
          <div class="canvas-hint">
            <span>拖动分区 = 移动</span>
            <span>拖动 <span class="swatch" style="display:inline-block;width:8px;height:8px;background:#a8402f"></span> 角点 = 改尺寸</span>
            <span><kbd>↑</kbd><kbd>↓</kbd><kbd>←</kbd><kbd>→</kbd> 微调 0.5</span>
            ${overlapCount ? `<span class="overlap-warn">有 ${overlapCount} 处重叠</span>` : '<span style="color:var(--green)">无重叠</span>'}
          </div>
          <div class="btn-row" style="margin-top:12px">
            <button class="btn primary" id="save-zone">${dirty ? '保存修改 *' : '保存修改'}</button>
            <button class="btn" id="add-zone">添加分区</button>
            <button class="btn" id="dup-zoning" title="以当前这份为起点另存一份">复制副本</button>
            <span class="spacer"></span>
            <a class="btn" href="${fileUrl.zoningSvg(current.id)}">导出 SVG</a>
            <button class="btn" id="png">导出 PNG</button>
            <button class="btn accent" id="to-massing">生成体块 →</button>
          </div>
          <p class="faint small" style="margin-top:8px">${esc(current.analysis || '')}</p>
          ${current.legacy_note ? `<p class="small" style="margin-top:8px;color:#a8402f">⚠ ${esc(current.legacy_note)}</p>` : ''}
        </div>
        <aside>
          <div class="section-title" style="margin-top:0"><h2>分区清单</h2><span class="count">${zones.length}</span></div>
          <div class="zone-list" id="zone-list">${zones.map(inspectorRow).join('')}</div>
        </aside>
      </div>`;

    wire();
  };

  const repaint = () => {
    const svgHost = body.querySelector('.canvas-frame');
    if (svgHost) svgHost.innerHTML = drawSvg(current, zones, selectedZoneId);
    const list = body.querySelector('#zone-list');
    if (list) list.innerHTML = zones.map(inspectorRow).join('');
    wire();
  };

  const markDirty = () => {
    dirty = true;
    const btn = body.querySelector('#save-zone');
    if (btn) btn.textContent = '保存修改 *';
  };

  const wire = () => {
    const svg = body.querySelector('#zoning-svg');
    if (svg) {
      const f = frame(current);
      const toNorm = (evt) => {
        const rect = svg.getBoundingClientRect();
        const sx = VIEW_W / rect.width;
        const sy = VIEW_H / rect.height;
        return { x: (evt.clientX - rect.left) * sx, y: (evt.clientY - rect.top) * sy };
      };

      let drag = null;
      svg.addEventListener('pointerdown', (e) => {
        const handle = e.target.closest('[data-handle]');
        const group = e.target.closest('[data-zone]');
        if (!group) return;
        const id = group.dataset.zone;
        const zone = zones.find((z) => z.id === id);
        if (!zone) return;
        selectedZoneId = id;
        // 只切换选中样式：整块重绘会销毁指针捕获目标，导致拖动中断
        svg.querySelectorAll('[data-zone]').forEach((g) => g.classList.toggle('is-selected', g.dataset.zone === id));
        const p0 = toNorm(e);
        drag = {
          id,
          mode: handle ? 'resize' : 'move',
          startX: p0.x,
          startY: p0.y,
          x0: zone.x, y0: zone.y, w0: zone.w, h0: zone.h,
        };
        try { svg.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        e.preventDefault();
      });

      svg.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const p1 = toNorm(e);
        const zone = zones.find((z) => z.id === drag.id);
        if (!zone) return;
        const dx = (p1.x - drag.startX) / f.w * 100;
        const dy = (p1.y - drag.startY) / f.h * 100;
        if (drag.mode === 'move') {
          zone.x = Math.min(100 - zone.w, Math.max(0, drag.x0 + dx));
          zone.y = Math.min(100 - zone.h, Math.max(0, drag.y0 + dy));
        } else {
          zone.w = Math.min(100 - zone.x, Math.max(3, drag.w0 + dx));
          zone.h = Math.min(100 - zone.y, Math.max(3, drag.h0 + dy));
        }
        markDirty();
        syncZoneNode(svg, zone, f, current);
      });

      svg.addEventListener('pointerup', () => {
        if (!drag) return;
        drag = null;
        repaint();
      });
      svg.addEventListener('pointercancel', () => { drag = null; });
      svg.addEventListener('keydown', (e) => {
        const zone = zones.find((z) => z.id === selectedZoneId);
        if (!zone) return;
        const step = e.shiftKey ? 2 : 0.5;
        const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
        if (!moves[e.key]) return;
        e.preventDefault();
        zone.x = Math.min(100 - zone.w, Math.max(0, zone.x + moves[e.key][0]));
        zone.y = Math.min(100 - zone.h, Math.max(0, zone.y + moves[e.key][1]));
        markDirty();
        repaint();
      });
    }

    $$('#zone-list [data-row]').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('input,select,button')) return;
        selectedZoneId = row.dataset.row;
        repaint();
      });
    });

    $$('#zone-list [data-label]').forEach((input) => input.addEventListener('input', () => {
      const zone = zones.find((z) => z.id === input.dataset.label);
      if (!zone) return;
      zone.label = input.value;
      markDirty();
      const svgHost = body.querySelector('.canvas-frame');
      if (svgHost) svgHost.innerHTML = drawSvg(current, zones, selectedZoneId);
    }));

    $$('#zone-list [data-kind]').forEach((sel) => sel.addEventListener('change', () => {
      const zone = zones.find((z) => z.id === sel.dataset.kind);
      if (!zone) return;
      zone.kind = sel.value;
      markDirty();
      repaint();
    }));

    $$('#zone-list [data-f]').forEach((input) => input.addEventListener('input', () => {
      const [id, key] = input.dataset.f.split(':');
      const zone = zones.find((z) => z.id === id);
      if (!zone) return;
      const value = Number(input.value);
      if (!Number.isFinite(value)) return;
      if (key === 'floors') zone.floors = Math.max(0, Math.min(30, value));
      else if (key === 'x') zone.x = Math.max(0, Math.min(100 - zone.w, value));
      else if (key === 'y') zone.y = Math.max(0, Math.min(100 - zone.h, value));
      else if (key === 'w') zone.w = Math.max(3, Math.min(100 - zone.x, value));
      else if (key === 'h') zone.h = Math.max(3, Math.min(100 - zone.y, value));
      markDirty();
      const svgHost = body.querySelector('.canvas-frame');
      if (svgHost) svgHost.innerHTML = drawSvg(current, zones, selectedZoneId);
    }));

    $$('#zone-list [data-zone-del]').forEach((btn) => btn.addEventListener('click', async () => {
      const zone = zones.find((z) => z.id === btn.dataset.zoneDel);
      if (!zone) return;
      const ok = await confirmDialog({ title: `删除「${zone.label}」？`, body: '保存后才会写入数据库。', confirmText: '删除', danger: true });
      if (!ok) return;
      zones = zones.filter((z) => z.id !== zone.id);
      selectedZoneId = zones[0]?.id || null;
      markDirty();
      repaint();
    }));

    const add = body.querySelector('#add-zone');
    if (add) add.addEventListener('click', () => {
      const id = `z${Date.now().toString(36)}`;
      zones.push({ id, label: '新分区', kind: 'volume', x: 10, y: 10, w: 24, h: 20, floors: 2, color: '#cfd6c7', note: '' });
      selectedZoneId = id;
      markDirty();
      repaint();
    });

    const dup = body.querySelector('#dup-zoning');
    if (dup) dup.addEventListener('click', async () => {
      if (dirty) { toast('先保存修改，再复制', 'error'); return; }
      const restore = busy(dup, '复制中…');
      try {
        const copy = await api.post(`/zonings/${current.id}/duplicate`);
        await load(copy.id);
        toast('已复制为新副本');
      } catch (err) {
        toast(err.message, 'error');
        restore();
      }
    });

    const save = body.querySelector('#save-zone');
    if (save) save.addEventListener('click', async () => {
      const restore = busy(save, '保存中…');
      try {
        const typedArea = Number($('#site-a').value);
        const updated = await api.patch(`/zonings/${current.id}`, {
          zones,
          site_w: Number($('#site-w').value) || current.site_w,
          site_d: Number($('#site-d').value) || current.site_d,
          // 留空就不发，交给服务端按宽×进深算；否则改了尺寸却带着旧面积，
          // 库里会出现「宽 120、面积还是 80 时算的」这种对不上的记录。
          ...(typedArea > 0 ? { site_area: typedArea } : {}),
        });
        current = updated;
        zones = updated.zones.map((z) => ({ ...z }));
        dirty = false;
        // 面积框是「本次显式覆盖」的入口，存完就清空，否则下次改了宽高仍带着这次的旧面积提交。
        $('#site-a').value = '';
        paint();
        syncAreaHint();
        toast('分区已保存，图纸已重算');
      } catch (err) {
        toast(err.message, 'error');
        restore();
      }
    });

    const pngBtn = body.querySelector('#png');
    if (pngBtn) pngBtn.addEventListener('click', () => {
      const svgEl = body.querySelector('#zoning-svg');
      if (!svgEl) return;
      const data = new XMLSerializer().serializeToString(svgEl);
      const blob = new Blob([data], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = VIEW_W * 2;
        canvas.height = VIEW_H * 2;
        const ctx = canvas.getContext('2d');
        ctx.scale(2, 2);
        ctx.fillStyle = '#f7f4ec';
        ctx.fillRect(0, 0, VIEW_W, VIEW_H);
        ctx.drawImage(img, 0, 0, VIEW_W, VIEW_H);
        canvas.toBlob((out) => {
          if (!out) { toast('PNG 导出失败', 'error'); return; }
          const a = document.createElement('a');
          a.href = URL.createObjectURL(out);
          a.download = `${p.name}-分区.png`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        }, 'image/png');
        URL.revokeObjectURL(url);
      };
      img.onerror = () => toast('PNG 导出失败', 'error');
      img.src = url;
    });

    const toMassing = body.querySelector('#to-massing');
    if (toMassing) toMassing.addEventListener('click', async () => {
      if (dirty) { toast('先保存分区修改，再生成体块', 'error'); return; }
      const restore = busy(toMassing, '生成中…');
      try {
        await api.post(`/projects/${p.id}/massings`, { zoning_id: current.id });
        toast('体块已生成');
        navigate(`/p/${p.id}/massing`);
      } catch (err) { toast(err.message, 'error'); restore(); }
    });
  };

  history.addEventListener('change', () => load(history.value));

  const generate = async (useAI) => {
    const btn = useAI ? $('#gen-ai') : $('#gen');
    const restore = busy(btn, useAI ? '推演中…' : '生成中…');
    const siteDataNow = {
      width: Number($('#site-w').value) || 0,
      depth: Number($('#site-d').value) || 0,
      area: Number($('#site-a').value) || 0,
      street: $('#street').value,
    };
    try {
      await api.patch(`/projects/${p.id}`, { site_data: siteDataNow });
      const created = await api.post(`/projects/${p.id}/zonings`, { site_data: siteDataNow, use_ai: useAI });
      await load(created.id);
      toast(useAI ? '已生成（AI 建议 + 几何排布）' : '已生成分区');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      restore();
    }
  };

  // 概念平面（ADR-0013）：骨架驱动的四步管线。
  // 与上面的「生成分区」并存 —— 那条是递归二分切分的规整矩形，
  // 这条先按关系搭骨架、再切不规则多边形、最后选择性吸成横平竖直。
  const generateConcept = async () => {
    const btn = $('#gen-concept');
    const restore = busy(btn, '推演骨架…');
    try {
      // 落库版本：算完直接存成分区，体块能接着用。
      // 只读的 /plan/concept 保留给「先看一眼」的场景。
      const siteDataNow = {
        width: Number($('#site-w').value) || 0,
        depth: Number($('#site-d').value) || 0,
        area: Number($('#site-a').value) || 0,
        street: $('#street').value,
      };
      await api.patch(`/projects/${p.id}`, { site_data: siteDataNow });
      const created = await api.post(`/projects/${p.id}/zonings/concept`, { site_data: siteDataNow });
      await load(created.id);
      toast('已生成概念平面并存入分区');
      return;
    } catch (err) {
      toast(err.message, 'error');
      restore();
    }
  };

  // 只读预览：不落库，看清了再决定要不要存。
  const previewConcept = async () => {
    const btn = $('#concept-preview');
    const restore = busy(btn, '推演骨架…');
    try {
      const data = await api.post('/plan/concept', {
        project_id: p.id,
        road_side: $('#street').value || 'south',
        aspect: (Number($('#site-w').value) || 40) / (Number($('#site-d').value) || 25),
      });
      body.innerHTML =
        '<div class="card" style="padding:18px">'
        + '<div class="btn-row" style="margin-bottom:12px">'
        + '<strong>概念平面 · 骨架驱动</strong>'
        + '<span class="spacer"></span>'
        + '<button class="btn" id="concept-back">返回常规分区</button>'
        + '</div>'
        + '<div class="faint small" style="margin-bottom:12px">'
        + '主轴 ' + esc((data.report.spine || []).join(' → '))
        + ' · 面积偏差 ' + data.report.areaDeviation + '%'
        + ' · 可开门 ' + data.report.doorwayOk + '/' + data.report.doorwayTotal
        + ' · 吸附 ' + data.report.snapped + ' 轴向 / ' + data.report.keptDiagonal + ' 斜边'
        + '</div>'
        + '<div class="concept-svg">' + data.svg + '</div>'
        + '<p class="faint small" style="margin-top:10px">' + esc((data.report.hints || []).join(' ')) + '</p>'
        + '</div>';
      // SVG 自适应容器宽度
      const svgEl = body.querySelector('.concept-svg svg');
      if (svgEl) {
        svgEl.removeAttribute('width');
        svgEl.removeAttribute('height');
        svgEl.style.width = '100%';
        svgEl.style.height = 'auto';
      }
      $('#concept-back').addEventListener('click', () => load(current ? current.id : null));
      toast('已生成概念平面（预览，未存库）');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      restore();
    }
  };

  $('#gen').addEventListener('click', () => generate(false));
  $('#gen-ai').addEventListener('click', () => generate(true));
  $('#gen-concept').addEventListener('click', generateConcept);

  await load();
}

// 第 5 步：体块。分区抬起成立体，改层数与层高，导出 OBJ 进 SU / Rhino。
import { api, fileUrl } from '../api.mjs';
import { $, $$, esc, toast, busy, confirmDialog, fmtDate, num, emptyState } from '../ui.mjs';
import { navigate } from '../nav.mjs';
import { drawIso, attachIso } from '../lib/iso.mjs';
import { drawFacade, attachFacade } from '../lib/facade-canvas.mjs';

let view = { rot: Math.PI / 5.4, zoom: 1 };
let selectedId = null;

// 与 server/src/services/levels.mjs 同一口径：埋深 ÷ 净高，>1/2 地下，>1/3 半地下。
// 前端本地算一份，改完未保存时判定表也能跟着变。
const SLAB = 0.2;
function levelsPreview(block, site) {
  const heights = Array.isArray(block.heights) && block.heights.length === block.layers
    ? block.heights
    : Array.from({ length: block.layers }, () => block.floorH);
  const vertical = site.vertical || {};
  const ground = vertical.datum === 'low' ? Number(vertical.drop) || 0 : 0;
  const slab = Number(block.slabThickness) || SLAB;
  let elevation = Number(block.baseElev) || 0;
  return heights.map((height, index) => {
    const netHeight = Math.max(1.2, height - slab);
    const embedDepth = ground - elevation;
    const level = netHeight > 0 && embedDepth > netHeight / 2 ? 'under'
      : netHeight > 0 && embedDepth > netHeight / 3 ? 'semi' : 'above';
    const row = {
      index,
      elevation: Math.round(elevation * 100) / 100,
      netHeight: Math.round(netHeight * 100) / 100,
      embedDepth: Math.round(embedDepth * 100) / 100,
      level,
      label: { above: '地上', semi: '半地下', under: '地下' }[level],
    };
    elevation += height;
    return row;
  });
}

function totals(blocks, siteArea) {
  const footprint = blocks.reduce((s, b) => s + b.mW * b.mD, 0);
  const gfa = blocks.reduce((s, b) => s + b.mW * b.mD * b.layers, 0);
  return {
    footprint: Math.round(footprint),
    gfa: Math.round(gfa),
    far: siteArea ? (gfa / siteArea).toFixed(2) : '—',
    density: siteArea ? (footprint / siteArea * 100).toFixed(0) : '—',
    maxH: blocks.reduce((m, b) => Math.max(m, b.mH || 0), 0),
  };
}

export async function renderMassing(root, state) {
  const p = state.project;
  root.innerHTML = `
    <div class="page-head">
      <p class="eyebrow">Stage 05 · Massing</p>
      <h1>体块</h1>
      <p class="lede">把分区抬成体块，先确认体量与高度关系。OBJ 的原点在基地西南角，导入 SketchUp / Rhino 后位置是对的。</p>
    </div>
    <div id="massing-body"></div>`;

  const body = $('#massing-body');
  let massings = [];
  let current = null;
  let blocks = [];
  let site = { width: 80, depth: 60, area: 4800 };
  let dirty = false;
  let detach = null;

  const siteOfMassing = (m) => {
    const s = m?.rules?.site;
    return {
      width: Number(s?.width) || 80,
      depth: Number(s?.depth) || 60,
      area: Number(s?.area) || (Number(s?.width) || 80) * (Number(s?.depth) || 60),
      // 判定地下/半地下要用到高差与 ±0.000 取哪一侧，缺了就只能全按地上算。
      vertical: s?.vertical || null,
    };
  };

  const load = async (id = null) => {
    try {
      massings = await api.get(`/projects/${p.id}/massings`);
    } catch (err) {
      body.innerHTML = emptyState({ title: '读取失败', body: err.message });
      return;
    }
    if (!massings.length) {
      body.innerHTML = emptyState({
        title: '还没有体块',
        body: state.overview?.counts?.zonings
          ? '用最新的分区生成一版体块。生成后可以改层数、层高和占地。'
          : '需要先完成分区，体块才有平面依据。',
        action: state.overview?.counts?.zonings
          ? '<button class="btn primary" id="make-first">从最新分区生成</button>'
          : '<button class="btn" id="to-zoning">先去做分区 →</button>',
      });
      const make = $('#make-first');
      if (make) make.addEventListener('click', () => create());
      const go = $('#to-zoning');
      if (go) go.addEventListener('click', () => navigate(`/p/${p.id}/zoning`));
      return;
    }
    const target = massings.find((m) => String(m.id) === String(id)) || massings[0];
    current = target;
    blocks = target.blocks.map((b) => ({ ...b }));
    site = siteOfMassing(target);
    selectedId = blocks[0]?.id || null;
    dirty = false;
    if (detach) { detach(); detach = null; }
    paint();
  };

  const create = async () => {
    try {
      const created = await api.post(`/projects/${p.id}/massings`, {});
      toast('体块已生成');
      await load(created.id);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const paint = () => {
    const t = totals(blocks, site.area);
    body.innerHTML = `
      <div class="massing-layout">
        <div>
          <div class="card" style="padding:12px">
            <div class="massing-canvas-wrap">
              <canvas id="iso"></canvas>
              <span class="massing-tip">拖动旋转 · Shift + 滚轮缩放 · 点击选中体块</span>
            </div>
          </div>
          <div class="btn-row" style="margin-top:12px">
            <button class="btn primary" id="apply">${dirty ? '应用修改 *' : '应用修改'}</button>
            <button class="btn" id="regen">重算一版</button>
            <span class="spacer"></span>
            <a class="btn" href="${fileUrl.massingObj(current.id)}" title="逐层出块：每层按实际轮廓，能量退台">下载 OBJ（逐层）</a>
            <a class="btn ghost" href="${fileUrl.massingObjEnvelope(current.id)}" title="整体包络：每块 8 顶点 6 面，丢退台">包络 OBJ</a>
            <a class="btn" href="${fileUrl.massingSection(current.id)}" title="剖面：切线自动选穿过体块最多的位置">剖面 SVG</a>
            <a class="btn" href="${fileUrl.massingAxo(current.id)}">轴测 SVG</a>
            <a class="btn" href="${fileUrl.massingRules(current.id)}">参数 JSON</a>
            <a class="btn" href="${fileUrl.massingDxf(current.id)}" title="毫米、Z 轴向上，图层分 MASS/SLAB/SITE，CAD 直接量尺寸">DXF（CAD）</a>
            <a class="btn" href="${fileUrl.massingIfc(current.id)}" title="IFC4 子集，带楼层与 Pset_Archai，Revit/ArchiCAD 可读">IFC（BIM）</a>
          </div>
          <div class="btn-row facade-row" style="margin-top:10px">
            <span class="faint small" style="align-self:center">参数化表皮</span>
            <select class="select" id="facade-style" style="width:auto">
              <option value="fin">竖向鳍片</option>
              <option value="eave">挑檐</option>
              <option value="louver">横向百叶</option>
            </select>
            <label class="faint small" style="align-self:center">间距 <input class="input sm mono" id="facade-sp" type="number" min="0.3" max="6" step="0.05" value="1.55" style="width:64px"></label>
            <label class="faint small" style="align-self:center">外挑 <input class="input sm mono" id="facade-dmax" type="number" min="0" max="6" step="0.1" value="1.2" style="width:64px"></label>
            <label class="faint small" style="align-self:center">方向 <input class="input sm mono" id="facade-wdir" type="number" min="0" max="360" step="1" value="32" style="width:60px"></label>
            <a class="btn" id="facade-obj" href="${fileUrl.massingFacadeObj(current.id)}" title="表皮面片，米制，与体块 OBJ 同一套坐标">表皮 OBJ</a>
            <a class="btn ghost" id="facade-svg" href="${fileUrl.massingFacadeSvg(current.id)}" title="服务端生成的轴测 SVG（完整精度）">导出 SVG</a>
            <span class="faint small" id="facade-info" style="align-self:center"></span>
          </div>
          <div class="card" style="padding:10px;margin-top:10px">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
              <strong style="font-size:12.5px">表皮预览</strong>
              <span class="faint small">拖动旋转 · 参数改动即时重画</span>
              <span class="spacer" style="flex:1"></span>
              <button class="btn sm ghost" id="facade-toggle" type="button">隐藏</button>
            </div>
            <div id="facade-preview-wrap">
              <canvas id="facade-canvas" style="width:100%;display:block;border-radius:6px"></canvas>
            </div>
          </div>
          <p class="faint small" style="margin-top:8px">${esc(current.rules?.tip || '')}</p>
        </div>

        <aside class="stack">
          <div class="card">
            <div class="card-head">
              <div><h3>${esc(current.name)}</h3><div class="sub">${fmtDate(current.created_at, true)} · 第 ${current.id} 版</div></div>
              <span class="spacer"></span>
              <select class="select" id="history" style="width:auto;max-width:130px">
                ${massings.map((m) => `<option value="${m.id}" ${m.id === current.id ? 'selected' : ''}>第 ${m.id} 版</option>`).join('')}
              </select>
            </div>
            <div class="stats cols-2">
              <div class="stat"><div class="k">基底面积</div><div class="v" id="t-foot">${t.footprint}<small> m²</small></div></div>
              <div class="stat"><div class="k">估算建筑面积</div><div class="v" id="t-gfa">${t.gfa}<small> m²</small></div></div>
              <div class="stat"><div class="k">容积率</div><div class="v" id="t-far">${t.far}</div></div>
              <div class="stat"><div class="k">最高点</div><div class="v" id="t-h">${num(t.maxH)}<small> m</small></div></div>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><div><h3>体块参数</h3><div class="sub">改完点「应用修改」，OBJ 会一起重算。</div></div></div>
            <div class="table-wrap">
              <table class="table block-table">
                <thead><tr><th>体块</th><th class="num">层数</th><th class="num">层高</th><th class="num">楼面标高</th><th class="num">宽×深</th></tr></thead>
                <tbody>
                  ${blocks.map((b, i) => `<tr class="block-row ${b.id === selectedId ? 'is-selected' : ''}" data-row="${b.id}">
                    <td><span class="swatch" style="display:inline-block;background:${esc(b.color)};margin-right:6px"></span>${esc(b.label)}</td>
                    <td class="num"><input class="input sm mono" type="number" min="1" max="40" value="${b.layers}" data-b="${i}:layers"></td>
                    <td class="num">
                      <input class="input sm mono" type="number" min="2.2" max="8" step="0.1" value="${b.floorH}" data-b="${i}:floorH" title="单值层高；改层数会按这个值重排">
                      ${Array.isArray(b.heights) && new Set(b.heights).size > 1
                        ? `<span class="tag" title="逐层高度：${b.heights.join(' / ')} m">渐变</span>`
                        : ''}
                    </td>
                    <td class="num"><input class="input sm mono" type="number" min="-60" max="60" step="0.1" value="${b.baseElev ?? 0}" data-b="${i}:baseElev" title="相对 ±0.000；地下给负值，y=0 就是 ±0.000"></td>
                    <td class="num" style="white-space:nowrap">
                      <input class="input sm mono" style="width:58px;display:inline-block" type="number" min="2" step="0.5" value="${b.mW}" data-b="${i}:mW">×
                      <input class="input sm mono" style="width:58px;display:inline-block" type="number" min="2" step="0.5" value="${b.mD}" data-b="${i}:mD">
                    </td>
                  </tr>`).join('')}
                </tbody>
              </table>
            </div>
            <p class="faint small" style="margin-top:8px">共 ${blocks.length} 个体块 · 位置来自分区，改占地不会移动位置。</p>
            ${selectedId && blocks.find((b) => b.id === selectedId) ? (() => {
              const b = blocks.find((x) => x.id === selectedId);
              const heights = Array.isArray(b.heights) && b.heights.length === b.layers
                ? b.heights
                : Array.from({ length: b.layers }, () => b.floorH);
              return `<details style="margin-top:10px">
                <summary style="cursor:pointer;font-size:13px">逐层高度：${esc(b.label)}（总高 ${num(b.mH)} m）</summary>
                <div class="grid-2" style="margin-top:8px;gap:6px">
                  ${heights.map((h, index) => `<label class="faint small" style="display:flex;align-items:center;gap:6px">
                    <span style="width:46px">第 ${index + 1} 层</span>
                    <input class="input sm mono" type="number" min="2.2" max="8" step="0.1" value="${h}" data-h="${b.id}:${index}">
                  </label>`).join('')}
                </div>
                ${(() => {
                  const rows = levelsPreview(b, site);
                  if (!rows.length) return '';
                  return `<div class="table-wrap" style="margin-top:10px"><table class="table">
                      <thead><tr><th>层</th><th class="num">楼面</th><th class="num">净高</th><th class="num">埋深</th><th>判定</th></tr></thead>
                      <tbody>${rows.map((row) => `<tr>
                        <td>第 ${row.index + 1} 层</td>
                        <td class="num">${num(row.elevation)} m</td>
                        <td class="num">${num(row.netHeight)} m</td>
                        <td class="num">${num(row.embedDepth)} m</td>
                        <td><span class="tag ${row.level === 'under' ? 'danger' : row.level === 'semi' ? '' : 'green'}">${esc(row.label)}</span></td>
                      </tr>`).join('')}</tbody>
                    </table></div>
                    <p class="faint small" style="margin:6px 0 0">判定按 GB 50352 的「埋深 ÷ 净高」：>1/2 地下，>1/3 半地下；室外地坪取高侧从严。</p>`;
                })()}
                <p class="faint small" style="margin:8px 0 0">逐层改完会即时重算总高、轴测与 OBJ 的楼层线；层数改了会按上面的单值层高重排。</p>
              </details>`;
            })() : ''}
            <div class="btn-row" style="margin-top:12px">
              <button class="btn ghost sm danger" id="m-del">删除这一版</button>
            </div>
          </div>
        </aside>
      </div>`;

    const canvas = $('#iso');
    const stateRef = { site, blocks, view, selectedId };
    drawIso(canvas, stateRef);
    detach = attachIso(canvas, () => stateRef, {
      onSelect(id) {
        selectedId = id;
        stateRef.selectedId = id;
        drawIso(canvas, stateRef);
        $$('.block-row', body).forEach((r) => r.classList.toggle('is-selected', r.dataset.row === id));
      },
    });

  // 表皮：参数改动 → 本地即时重画（不走网络）+ 更新下载链接。
  let detachFacade = null;
  (() => {
    const style = $('#facade-style');
    const sp = $('#facade-sp');
    const dmax = $('#facade-dmax');
    const wdir = $('#facade-wdir');
    const objLink = $('#facade-obj');
    const svgLink = $('#facade-svg');
    const info = $('#facade-info');
    const canvas = $('#facade-canvas');
    const toggle = $('#facade-toggle');
    const wrap = $('#facade-preview-wrap');
    if (!style || !objLink) return;

    const params = () => ({
      style: style.value,
      sp: Number(sp.value) || 1.55,
      dmax: Number(dmax.value) || 1.2,
      wdir: Number(wdir.value) || 32,
    });
    const view = { rot: -0.5 };

    const repaint = () => {
      if (!canvas || !wrap || wrap.style.display === 'none') return;
      const r = drawFacade(canvas, { blocks, site, view, params: params() });
      if (info) info.textContent = r.faces + ' 面 / ' + blocks.length + ' 块';
    };

    const refreshLinks = () => {
      const p = params();
      const q = new URLSearchParams();
      q.set('style', p.style);
      q.set('sp', String(p.sp));
      q.set('dmax', String(p.dmax));
      q.set('wdir', String(p.wdir));
      const qs = q.toString();
      objLink.href = fileUrl.massingFacadeObj(current.id, qs);
      svgLink.href = fileUrl.massingFacadeSvg(current.id, qs);
    };

    const onChange = () => { refreshLinks(); repaint(); };
    [style, sp, dmax, wdir].forEach((el) => {
      if (!el) return;
      el.addEventListener('change', onChange);
      el.addEventListener('input', onChange);
    });

    if (canvas) {
      const off = attachFacade(canvas, () => ({ blocks, site, view, params: params() }));
      detachFacade = off;
    }
    if (toggle && wrap) {
      toggle.addEventListener('click', () => {
        const hidden = wrap.style.display === 'none';
        wrap.style.display = hidden ? '' : 'none';
        toggle.textContent = hidden ? '隐藏' : '显示';
        if (hidden) repaint();
      });
    }

    refreshLinks();
    repaint();
  })();

    $$('[data-h]', body).forEach((input) => input.addEventListener('change', () => {
      const [id, indexRaw] = input.dataset.h.split(':');
      const b = blocks.find((x) => x.id === id);
      if (!b) return;
      const value = Number(input.value);
      if (!Number.isFinite(value)) return;
      const heights = Array.isArray(b.heights) && b.heights.length === b.layers
        ? [...b.heights]
        : Array.from({ length: b.layers }, () => b.floorH);
      heights[Number(indexRaw)] = Math.max(2.2, Math.min(8, Math.round(value * 10) / 10));
      b.heights = heights;
      b.mH = Math.round(heights.reduce((sum, h) => sum + h, 0) * 100) / 100;
      b.floorH = Math.round((b.mH / heights.length) * 100) / 100;
      dirty = true;
      const apply = body.querySelector('#apply');
      if (apply) apply.textContent = '应用修改 *';
      const t2 = totals(blocks, site.area);
      $('#t-h').innerHTML = `${num(t2.maxH)}<small> m</small>`;
      stateRef.blocks = blocks;
      drawIso(canvas, stateRef);
    }));

    $$('[data-b]', body).forEach((input) => input.addEventListener('input', () => {
      const [idxRaw, key] = input.dataset.b.split(':');
      const b = blocks[Number(idxRaw)];
      if (!b) return;
      const value = Number(input.value);
      if (!Number.isFinite(value)) return;
      if (key === 'layers') {
        b.layers = Math.max(1, Math.min(40, Math.round(value)));
        // 层数一变，旧的逐层高度就不再对应；按当前单值层高重排。
        b.heights = Array.from({ length: b.layers }, () => b.floorH);
      } else if (key === 'floorH') {
        b.floorH = Math.max(2.2, Math.min(8, value));
        b.heights = Array.from({ length: b.layers }, () => b.floorH);
      } else if (key === 'baseElev') b.baseElev = Math.max(-60, Math.min(60, value));
      else if (key === 'mW') b.mW = Math.max(2, Math.min(site.width, value));
      else if (key === 'mD') b.mD = Math.max(2, Math.min(site.depth, value));
      b.mH = Math.round(b.heights.reduce((sum, h) => sum + h, 0) * 100) / 100;
      dirty = true;
      const apply = body.querySelector('#apply');
      if (apply) apply.textContent = '应用修改 *';
      const t2 = totals(blocks, site.area);
      $('#t-foot').innerHTML = `${t2.footprint}<small> m²</small>`;
      $('#t-gfa').innerHTML = `${t2.gfa}<small> m²</small>`;
      $('#t-far').textContent = t2.far;
      $('#t-h').innerHTML = `${num(t2.maxH)}<small> m</small>`;
      stateRef.blocks = blocks;
      drawIso(canvas, stateRef);
    }));

    $('#apply').addEventListener('click', async (e) => {
      const restore = busy(e.currentTarget, '保存中…');
      try {
        const updated = await api.patch(`/massings/${current.id}`, { blocks });
        current = updated;
        blocks = updated.blocks.map((b) => ({ ...b }));
        dirty = false;
        toast('体块已更新，OBJ 已重算');
        paint();
      } catch (err) { toast(err.message, 'error'); restore(); }
    });

    $('#regen').addEventListener('click', async (e) => {
      const restore = busy(e.currentTarget, '生成中…');
      try {
        const created = await api.post(`/projects/${p.id}/massings`, { zoning_id: current.zoning_id });
        toast('已按分区重新生成一版');
        await load(created.id);
      } catch (err) { toast(err.message, 'error'); restore(); }
    });

    $('#m-del').addEventListener('click', async () => {
      const ok = await confirmDialog({ title: `删除「${current.name}」？`, body: '这一版体块与参数会被删除。', confirmText: '删除', danger: true });
      if (!ok) return;
      try {
        await api.del(`/massings/${current.id}`);
        toast('已删除');
        await load();
      } catch (err) { toast(err.message, 'error'); }
    });

    $('#history').addEventListener('change', (e) => load(e.target.value));
  };

  await load();
}
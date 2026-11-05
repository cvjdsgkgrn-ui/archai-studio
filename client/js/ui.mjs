// DOM 小工具、格式化、提示与确认框。
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function attr(value) {
  return esc(value).replace(/`/g, '&#96;');
}

// 服务端时间可能是 ISO 或 sqlite 的 "YYYY-MM-DD HH:MM:SS"
export function toDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  const text = String(value);
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text) ? `${text.replace(' ', 'T')}Z` : text;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function fmtDate(value, withTime = false) {
  const d = toDate(value);
  if (!d) return '—';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  if (!withTime) return `${y}-${m}-${day}`;
  return `${y}-${m}-${day} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function relTime(value) {
  const d = toDate(value);
  if (!d) return '';
  const diff = Date.now() - d.getTime();
  const min = Math.round(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const hour = Math.round(min / 60);
  if (hour < 24) return `${hour} 小时前`;
  const day = Math.round(hour / 24);
  if (day < 30) return `${day} 天前`;
  return fmtDate(d);
}

export function fmtBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${(v / 1024 / 1024).toFixed(1)} MB`;
}

export function num(value, digits = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return n.toFixed(digits).replace(/\.0+$/, '');
}

export function debounce(fn, wait = 250) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

const TOASTS = () => document.getElementById('toasts');

export function toast(message, kind = 'ok', ms = 2800) {
  const host = TOASTS();
  if (!host) return;
  const node = document.createElement('div');
  node.className = `toast${kind === 'error' ? ' error' : ''}`;
  node.textContent = message;
  host.appendChild(node);
  setTimeout(() => {
    node.style.opacity = '0';
    node.style.transition = 'opacity .2s';
    setTimeout(() => node.remove(), 220);
  }, ms);
}

export function confirmDialog({ title, body = '', confirmText = '确认', cancelText = '取消', danger = false }) {
  const dialog = document.getElementById('dialog');
  return new Promise((resolve) => {
    dialog.innerHTML = `
      <div class="dialog-head"><h3>${esc(title)}</h3>${body ? `<p>${esc(body)}</p>` : ''}</div>
      <div class="dialog-foot">
        <button class="btn" value="cancel" type="button">${esc(cancelText)}</button>
        <button class="btn ${danger ? 'danger' : 'primary'}" value="ok" type="button">${esc(confirmText)}</button>
      </div>`;
    const done = (value) => {
      dialog.close();
      dialog.innerHTML = '';
      resolve(value);
    };
    dialog.querySelector('[value="cancel"]').addEventListener('click', () => done(false));
    dialog.querySelector('[value="ok"]').addEventListener('click', () => done(true));
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); done(false); }, { once: true });
    dialog.showModal();
  });
}

export function promptDialog({ title, label, value = '', placeholder = '', confirmText = '确定', multiline = false }) {
  const dialog = document.getElementById('dialog');
  return new Promise((resolve) => {
    dialog.innerHTML = `
      <div class="dialog-head"><h3>${esc(title)}</h3></div>
      <div class="dialog-body">
        <label class="field">
          <span class="field-label">${esc(label)}</span>
          ${multiline
            ? `<textarea class="textarea" id="dlg-input" placeholder="${attr(placeholder)}">${esc(value)}</textarea>`
            : `<input class="input" id="dlg-input" value="${attr(value)}" placeholder="${attr(placeholder)}">`}
        </label>
      </div>
      <div class="dialog-foot">
        <button class="btn" type="button" data-act="cancel">取消</button>
        <button class="btn primary" type="button" data-act="ok">${esc(confirmText)}</button>
      </div>`;
    const input = dialog.querySelector('#dlg-input');
    const done = (val) => { dialog.close(); dialog.innerHTML = ''; resolve(val); };
    dialog.querySelector('[data-act="cancel"]').addEventListener('click', () => done(null));
    dialog.querySelector('[data-act="ok"]').addEventListener('click', () => done(input.value.trim() || null));
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); done(null); }, { once: true });
    dialog.showModal();
    input.focus();
    input.select();
  });
}

// 按钮进入加载态，返回恢复函数
export function busy(button, text = '处理中…') {
  if (!button) return () => {};
  const original = button.innerHTML;
  button.disabled = true;
  button.innerHTML = `<span class="spinner" aria-hidden="true"></span> ${esc(text)}`;
  return () => {
    button.disabled = false;
    button.innerHTML = original;
  };
}

export function emptyState({ title, body = '', action = '' }) {
  return `<div class="empty"><h3>${esc(title)}</h3>${body ? `<p>${esc(body)}</p>` : ''}${action}</div>`;
}

export function loading(text = '读取中…') {
  return `<div class="empty"><span class="spinner"></span><p style="margin-top:10px">${esc(text)}</p></div>`;
}

export function stageStatusTag(done, labelDone = '已完成', labelTodo = '未开始') {
  return done ? `<span class="tag green">${esc(labelDone)}</span>` : `<span class="tag">${esc(labelTodo)}</span>`;
}

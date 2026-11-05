// 备忘录抽屉：随手记与 AI 提问，按项目隔离。
import { api } from '../api.mjs';
import { $, esc, toast, fmtDate, relTime } from '../ui.mjs';

let projectId = null;
let loaded = false;

function bubble(m) {
  const isAi = m.role === 'ai';
  return `<div class="memo ${isAi ? 'ai' : 'user'}" data-memo="${m.id}">
    <div class="bubble">${esc(m.content)}</div>
    <div class="meta">
      <span>${isAi ? 'AI' : '我'} · ${relTime(m.created_at)}</span>
      <button type="button" data-pin="${m.id}" title="${m.pinned ? '取消置顶' : '置顶'}">${m.pinned ? '已置顶' : '置顶'}</button>
      <button type="button" data-del="${m.id}">删除</button>
    </div>
  </div>`;
}

async function load() {
  const host = $('#memo-list');
  if (!projectId) {
    host.innerHTML = '<p class="faint small">先打开一个项目，备忘会记在项目下面。</p>';
    return;
  }
  host.innerHTML = '<p class="faint small"><span class="spinner"></span> 读取中…</p>';
  try {
    const list = await api.get(`/projects/${projectId}/memoranda`);
    if (!list.length) {
      host.innerHTML = '<p class="faint small">还没有备忘。记一句判断，或者把拿不准的问题丢给 AI。</p>';
      return;
    }
    const sorted = [...list].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || a.id - b.id);
    host.innerHTML = sorted.map(bubble).join('');
    host.scrollTop = host.scrollHeight;
  } catch (err) {
    host.innerHTML = `<p class="faint small">读取失败：${esc(err.message)}</p>`;
  }
}

function setOpen(open) {
  const drawer = $('#memo-drawer');
  const btn = $('#btn-memo');
  drawer.classList.toggle('is-open', open);
  drawer.setAttribute('aria-hidden', String(!open));
  btn.setAttribute('aria-expanded', String(open));
  if (open) {
    loaded = true;
    load().then(() => $('#memo-input')?.focus());
  }
}

export function initMemo() {
  $('#btn-memo').addEventListener('click', () => {
    const drawer = $('#memo-drawer');
    setOpen(!drawer.classList.contains('is-open'));
  });
  $('#memo-close').addEventListener('click', () => setOpen(false));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('#memo-drawer').classList.contains('is-open')) setOpen(false);
  });

  const form = $('#memo-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const mode = e.submitter?.dataset.mode || 'note';
    await submit(mode);
  });

  $('#memo-input').addEventListener('keydown', async (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      await submit(e.shiftKey ? 'ask' : 'note');
    }
  });

  $('#memo-list').addEventListener('click', async (e) => {
    const del = e.target.closest('[data-del]');
    const pin = e.target.closest('[data-pin]');
    if (del) {
      try {
        await api.del(`/memoranda/${del.dataset.del}`);
        await load();
      } catch (err) { toast(err.message, 'error'); }
    }
    if (pin) {
      const id = pin.dataset.pin;
      try {
        const row = $('#memo-list').querySelector(`[data-memo="${id}"] .meta [data-pin]`);
        const pinned = row?.textContent === '已置顶';
        await api.patch(`/memoranda/${id}`, { pinned: !pinned });
        await load();
      } catch (err) { toast(err.message, 'error'); }
    }
  });
}

async function submit(mode) {
  const input = $('#memo-input');
  const text = input.value.trim();
  if (!text) return;
  if (!projectId) { toast('先打开一个项目', 'error'); return; }
  if (mode === 'note') {
    try {
      await api.post(`/projects/${projectId}/memoranda`, { content: text });
      input.value = '';
      await load();
    } catch (err) { toast(err.message, 'error'); }
    return;
  }

  // 问 AI：先显示等待状态
  const host = $('#memo-list');
  const waiting = document.createElement('div');
  waiting.className = 'memo user';
  waiting.innerHTML = `<div class="bubble">${esc(text)}</div><div class="meta"><span>我 · 刚刚</span></div>`;
  host.appendChild(waiting);
  const thinking = document.createElement('div');
  thinking.className = 'memo ai';
  thinking.innerHTML = '<div class="bubble"><span class="spinner"></span> 思考中…</div>';
  host.appendChild(thinking);
  host.scrollTop = host.scrollHeight;

  try {
    const result = await api.post(`/projects/${projectId}/memoranda/ask`, { content: text });
    input.value = '';
    await load();
    if (result.offline) toast('离线模式：这条回复是本地示例');
  } catch (err) {
    toast(err.message, 'error', 5200);
    await load();
  }
}

export function setMemoProject(id) {
  const next = id || null;
  if (next !== projectId) {
    projectId = next;
    loaded = false;
    const count = document.getElementById('memo-count');
    if (count) count.classList.add('hidden');
  }
  const btn = document.getElementById('btn-memo');
  if (btn) btn.disabled = !projectId;
  if ($('#memo-drawer').classList.contains('is-open')) load();
}

export function setMemoCount(n) {
  const el = document.getElementById('memo-count');
  if (!el) return;
  if (n > 0) {
    el.textContent = String(n);
    el.classList.remove('hidden');
  } else {
    el.classList.add('hidden');
  }
}

// 对话式 Agent 视图：一句话派活，模型决定调哪个确定性工具，执行轨迹可见。
import { api } from '../api.mjs';
import { $, esc } from '../ui.mjs';

let projectId = null;
let busy = false;
let history = [];

// 工具名给人看的说法：模型调的是 list_projects，用户看到的是「列出项目」。
const TOOL_LABELS = {
  list_projects: '列出项目',
  get_project: '读任务书',
  plan_zoning: '生成功能分区',
  build_massing: '生成体块',
  inspect_exports: '检查导出与构件',
  list_zonings: '列出分区方案',
  read_zoning: '读分区细节',
  read_reference: '读方法参考',
  list_references: '列方法参考',
  note_to_chain: '写进思维链',
};

function toolLabel(name) {
  return TOOL_LABELS[name] || name;
}

// 工具结果摘要：只挑能让人判断「这步成没成」的几个数。
function summarize(step) {
  const r = step.result;
  if (!step.ok) return String((r && r.error) || '失败');
  if (!r || typeof r !== 'object') return String(r).slice(0, 120);
  if (Array.isArray(r)) return r.length + ' 条';
  if ('zoningId' in r) return '分区 ' + r.zoningId + '，' + (r.zones || []).length + ' 个，' + ((r.site && r.site.area) || '?') + ' ㎡';
  if ('massingId' in r) return '体块 ' + r.massingId + '，' + (r.blocks || []).length + ' 块';
  if ('blocks' in r) return (r.blocks || []).length + ' 块';
  if ('components' in r) return (r.components || []).length + ' 个构件';
  if ('id' in r && 'name' in r) return r.name;
  if ('entryId' in r) return '第 ' + r.seq + ' 条';
  return Object.keys(r).slice(0, 4).join('、');
}

function stepCard(step) {
  return '<li class="agent-step ' + (step.ok ? 'ok' : 'fail') + '">' +
    '<span class="agent-step-no">' + step.round + '</span>' +
    '<span class="agent-step-tool">' + esc(toolLabel(step.tool)) + '</span>' +
    '<span class="agent-step-sum">' + esc(summarize(step)) + '</span>' +
    '</li>';
}

function bubble(role, content, extra) {
  return '<div class="agent-msg ' + role + '">' +
    '<div class="agent-msg-body">' + content + '</div>' +
    (extra ? '<div class="agent-msg-extra">' + extra + '</div>' : '') +
    '</div>';
}

// 只把换行渲染出来，不解释 Markdown 语法。
function textBlock(text) {
  return '<p>' + esc(String(text || '')).replace(/\n/g, '<br>') + '</p>';
}

function render(result, question) {
  const host = $('#agent-thread');
  const parts = [];
  parts.push(bubble('user', textBlock(question)));
  if (result.steps && result.steps.length) {
    parts.push('<ul class="agent-steps">' + result.steps.map(stepCard).join('') + '</ul>');
  }
  const meta = [];
  if (result.rounds) meta.push(result.rounds + ' 轮');
  if (result.model) meta.push(esc(result.model));
  if (result.offline) meta.push('<span class="agent-offline">离线示例</span>');
  parts.push(bubble('agent', textBlock(result.reply), meta.join(' · ')));
  const wrap = document.createElement('div');
  wrap.className = 'agent-turn';
  wrap.innerHTML = parts.join('');
  host.appendChild(wrap);
  host.scrollTop = host.scrollHeight;
}

function busyCard(show) {
  const existing = $('#agent-busy');
  if (!show) { if (existing) existing.remove(); return; }
  if (existing) return;
  const el = document.createElement('div');
  el.id = 'agent-busy';
  el.className = 'agent-msg agent';
  el.innerHTML = '<div class="agent-msg-body"><span class="spinner"></span> 在想，可能要调几个工具…</div>';
  $('#agent-thread').appendChild(el);
  $('#agent-thread').scrollTop = 1e9;
}

async function ask(text) {
  if (busy) return;
  const question = String(text || '').trim();
  if (!question) return;
  busy = true;
  const input = $('#agent-input');
  const send = $('#agent-send');
  input.value = '';
  send.disabled = true;
  busyCard(true);
  try {
    const result = await api.post('/agent/run', {
      project_id: projectId,
      question,
      history: history.slice(-6),
    });
    busyCard(false);
    render(result, question);
    history.push({ role: 'user', content: question }, { role: 'assistant', content: result.reply });
    // 工具可能改了库（分区/体块/思维链），通知外层刷新进度。
    window.dispatchEvent(new CustomEvent('archai:data-changed'));
  } catch (err) {
    busyCard(false);
    render({ reply: '这次没跑成：' + err.message, steps: [], rounds: 0, offline: true }, question);
  } finally {
    busy = false;
    send.disabled = false;
    input.focus();
  }
}

const EXAMPLES = [
  '我有哪些项目？',
  '把当前项目的功能分区排一下',
  '按最新分区出体块，报一下每块多大',
  '核对一下构件数量和尺寸',
];

export async function renderAgent(view, state) {
  projectId = (state.project && state.project.id) || null;
  history = [];
  view.innerHTML = '' +
    '<header class="view-head">' +
    '  <p class="eyebrow">Agent</p>' +
    '  <h1>一句话派活</h1>' +
    '  <p class="lede">模型只决定调哪个工具；面积、层高、体块、导出全部由工作台的确定性代码算。每一步都能看见它做了什么。</p>' +
    '</header>' +
    '<div id="agent-thread" class="agent-thread"></div>' +
    '<form id="agent-form" class="agent-form">' +
    '  <textarea id="agent-input" rows="2" placeholder="比如：按最新分区出体块，报一下每块多大"></textarea>' +
    '  <div class="agent-form-foot">' +
    '    <div class="agent-examples">' +
    EXAMPLES.map(function (e) { return '<button type="button" class="chip" data-example="' + esc(e) + '">' + esc(e) + '</button>'; }).join('') +
    '    </div>' +
    '    <button id="agent-send" class="btn primary" type="submit">派活</button>' +
    '  </div>' +
    '</form>';

  const input = $('#agent-input');
  input.focus();
  input.addEventListener('keydown', function (e) {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      ask(input.value);
    }
  });
  $('#agent-form').addEventListener('submit', function (e) {
    e.preventDefault();
    ask(input.value);
  });
  view.querySelectorAll('[data-example]').forEach(function (el) {
    el.addEventListener('click', function () {
      input.value = el.dataset.example;
      input.focus();
    });
  });

  // 工具清单 + 装了什么方法：让人一眼看到 agent 能做什么，而不是黑盒。
  try {
    const res = await api.get('/agent/tools');
    const bar = document.createElement('div');
    bar.className = 'agent-tools';
    const skill = res.skill && res.skill.installed
      ? '<span class="agent-skill" title="' + esc(res.skill.description || '') + '">方法：' +
        esc(res.skill.name) + '（' + ((res.skill.references || []).length) + ' 篇参考）</span>'
      : '<span class="agent-skill muted">未装方法包</span>';
    bar.innerHTML = skill + '<span class="faint small">工具</span>' +
      res.tools.map(function (t) {
        return '<span class="agent-tool" title="' + esc(t.description) + '">' + esc(toolLabel(t.name)) + '</span>';
      }).join('');
    view.querySelector('.view-head').after(bar);
  } catch (err) { /* 拿不到工具清单不影响用 */ }
}
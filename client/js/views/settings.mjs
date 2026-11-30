// 设置：AI 接入、本机网关、风格维度、界面。密钥只写不读。
import { api } from '../api.mjs';
import { $, esc, toast, busy, fmtDate } from '../ui.mjs';
import { isDesktop } from '../env.mjs';

export async function renderSettings(root, state) {
  let settings;
  try {
    settings = await api.get('/settings');
  } catch (err) {
    root.innerHTML = `<div class="page-head"><h1>设置</h1></div><div class="empty"><h3>读取失败</h3><p>${esc(err.message)}</p></div>`;
    return;
  }
  const health = await api.get('/health').catch(() => null);
  const dims = state.meta?.styleDims || [];

  root.innerHTML = `
    <div class="page-head">
      <p class="eyebrow">Settings</p>
      <h1>设置</h1>
      <p class="lede">默认离线可用。接入 OpenAI 兼容接口或本机网关后，辩论、风格与备忘录会使用真实模型。</p>
    </div>

    <div class="settings-layout">
      <nav class="settings-nav" aria-label="设置目录">
        <a href="#ai">AI 接入</a>
        <a href="#gateway">本机网关</a>
        <a href="#style">风格维度</a>
        <a href="#ui">界面</a>
        <a href="#about">关于</a>
      </nav>

      <form id="settings-form">
        <section class="settings-section" id="ai">
          <h2>AI 接入</h2>
          <p class="desc">使用 OpenAI 兼容的 <code class="mono">/chat/completions</code> 接口，DeepSeek、Kimi、Ollama 等都可以填在这里。</p>
          <div class="form-grid">
            <label class="field">
              <span class="field-label">模式</span>
              <select class="select" name="provider">
                <option value="mock" ${settings.ai.provider === 'mock' ? 'selected' : ''}>离线（本地占位，不联网）</option>
                <option value="openai" ${settings.ai.provider === 'openai' ? 'selected' : ''}>OpenAI 兼容接口</option>
              </select>
            </label>
            <label class="field">
              <span class="field-label">模型</span>
              <input class="input mono" name="model" value="${esc(settings.ai.model)}" placeholder="deepseek-chat / gpt-4o-mini">
            </label>
          </div>
          <label class="field">
            <span class="field-label">接口地址 <span class="field-hint">以 /v1 结尾</span></span>
            <input class="input mono" name="baseUrl" value="${esc(settings.ai.baseUrl)}" placeholder="https://api.deepseek.com/v1">
          </label>
          <label class="field">
            <span class="field-label">API Key <span class="field-hint">${settings.ai.hasKey ? '已保存，留空表示不修改' : '尚未设置'}</span></span>
            <div class="btn-row">
              <input class="input mono" name="apiKey" type="password" autocomplete="new-password" placeholder="${settings.ai.hasKey ? '••••••••（已保存）' : 'sk-…'}" style="flex:1">
              ${settings.ai.hasKey ? '<button class="btn sm" type="button" id="clear-key">清除密钥</button>' : ''}
            </div>
          </label>
          <div class="form-grid">
            <label class="field"><span class="field-label">温度</span><input class="input mono" type="number" name="temperature" min="0" max="2" step="0.1" value="${settings.ai.temperature}"></label>
            <label class="field"><span class="field-label">最大输出 tokens</span><input class="input mono" type="number" name="maxTokens" min="128" max="8000" step="64" value="${settings.ai.maxTokens}"></label>
            <label class="field"><span class="field-label">超时 ms</span><input class="input mono" type="number" name="timeoutMs" min="3000" max="120000" step="1000" value="${settings.ai.timeoutMs}"></label>
          </div>
          <div class="btn-row">
            <button class="btn" type="button" id="test-ai">测试连接</button>
            <span class="faint small" id="test-result">${health?.ai ? `当前：${health.ai.provider === 'mock' ? '离线模式' : esc(health.ai.model)}${health.ai.hasKey ? ' · 已配置密钥' : ''}` : ''}</span>
          </div>
          <p class="faint small" style="margin-top:10px">密钥单独保存在数据目录的 <span class="mono">secrets.json</span>（权限 0600），接口不会回显。也可以用环境变量 <span class="mono">ARCHAI_AI_KEY</span> 覆盖。</p>
        </section>

        <section class="settings-section" id="gateway">
          <h2>本机模型网关</h2>
          <p class="desc">如果你在本机跑了 OpenAI 兼容网关（默认 127.0.0.1:8326），可以直接复用它的密钥，不必再填一份。</p>
          <div class="form-grid">
            <label class="field"><span class="field-label">网关地址</span><input class="input mono" name="gatewayUrl" value="${esc(settings.gateway.baseUrl)}"></label>
            <label class="field"><span class="field-label">网关模型</span><input class="input mono" name="gatewayModel" value="${esc(settings.gateway.model)}" placeholder="留空用上面的模型"></label>
          </div>
          <div class="btn-row" style="margin-bottom:12px">
            <label class="check"><input type="checkbox" name="useGateway" ${settings.gateway.useGatewayKey ? 'checked' : ''}> 使用本机网关密钥</label>
            <span class="spacer"></span>
            <button class="btn sm" type="button" id="load-models">读取模型清单</button>
          </div>
          <div id="model-list" class="tag-row"></div>
          <p class="faint small" style="margin-top:10px" id="gateway-note">${settings.gateway.hasKey ? '已检测到网关密钥，可直接使用。' : '未检测到网关密钥（~/.dsh/openai-gateway/api-key）。'}</p>
        </section>

        <section class="settings-section" id="style">
          <h2>风格维度</h2>
          <p class="desc">只评估你关心的维度。全部不勾选等于评估全部。</p>
          <div class="tag-row" id="dims">
            ${dims.map((d) => `<label class="check" style="border:1px solid var(--line);border-radius:4px;padding:5px 9px">
              <input type="checkbox" name="dims" value="${esc(d.label)}" ${settings.style.enabledDims.includes(d.label) ? 'checked' : ''}>${esc(d.label)}
            </label>`).join('')}
          </div>
        </section>

        <section class="settings-section" id="ui">
          <h2>界面</h2>
          <p class="desc">明暗跟随系统，也可以固定。</p>
          <div class="form-grid">
            <label class="field">
              <span class="field-label">主题</span>
              <select class="select" name="theme">
                ${[['auto', '跟随系统'], ['light', '浅色（图纸）'], ['dark', '深色']].map(([v, l]) => `<option value="${v}" ${settings.ui.theme === v ? 'selected' : ''}>${l}</option>`).join('')}
              </select>
            </label>
          </div>
        </section>

        <div class="btn-row" style="margin-top:26px">
          <button class="btn primary" type="submit">保存设置</button>
          <span class="faint small">保存后立即生效，无需重启</span>
        </div>

        <section class="settings-section" id="about">
          <h2>关于</h2>
          <p class="desc">ArchAI Studio ${esc(state.meta?.version || '')} · 本地运行，数据保存在 <span class="mono" title="${esc(health?.dataDir || '')}">${esc(health?.dataDir || 'server/data')}</span>。项目文件与图纸不会上传到任何服务器。</p>
          ${health?.dataDir ? `<p class="faint small">数据全在 <span class="mono">archai.sqlite</span> 一个文件里。换电脑或重装前点下面的「导出备份」拿一个 zip；迁移时把目录放回原位，或设 <span class="mono">ARCHAI_DATA_DIR</span> 指过去。</p>` : ''}

          <div class="update-box" id="backup-box" style="margin-top:14px;padding:14px 16px;border:1px solid var(--line);border-radius:var(--r,6px)">
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
              <strong style="font-size:13.5px">数据备份</strong>
              <span class="faint small">含全部项目与附件，不含 AI Key</span>
              <span class="spacer" style="flex:1"></span>
              <a class="btn sm" href="/api/v1/backup" download>导出备份</a>
            </div>
            <div class="faint small" style="margin-top:8px;line-height:1.7">
              得到一个 zip：<span class="mono">archai.sqlite</span> + <span class="mono">uploads/</span> + 恢复说明。恢复时先完全退出应用，再覆盖回数据目录。
            </div>
          </div>
          <p class="faint small">服务状态：${health?.ok ? `正常 · 已运行 ${Math.round((health.uptime || 0) / 60)} 分钟` : '未连接'} ${health?.ai ? `· ${health.ai.provider === 'mock' ? '离线模式' : '已接入模型'}` : ''}</p>

          <p class="faint small">问题反馈：QQ 群 <span class="mono">1090949083</span>（软件测试群）· <a href="https://github.com/cvjdsgkgrn-ui/archai-studio/issues" target="_blank" rel="noopener">GitHub issue</a> · <a href="https://archaistudio.cn/#community" target="_blank" rel="noopener">官网</a></p>

          <div class="update-box" id="update-box" style="margin-top:18px;padding:14px 16px;border:1px solid var(--line);border-radius:var(--r,6px)">
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
              <strong style="font-size:13.5px">应用更新</strong>
              <span class="faint small" id="update-status">还没检查</span>
              <span class="spacer" style="flex:1"></span>
              <button type="button" class="btn sm" id="update-check">检查更新</button>
            </div>
            <div id="update-body" class="faint small" style="margin-top:10px;line-height:1.7"></div>
          </div>
        </section>
      </form>
    </div>`;

  // 应用内更新：只检查、给出下载链接，不自动安装。
  (() => {
    const btn = $('#update-check');
    const status = $('#update-status');
    const body = $('#update-body');
    if (!btn) return;
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      status.textContent = '检查中…';
      body.innerHTML = '';
      try {
        const r = await api.get('/update/check');
        if (r.unknown) {
          status.textContent = '查不到（网络或源不可达）';
          body.innerHTML = '<span class="faint">' + esc((r.errors || []).join('；')) + '</span>';
          return;
        }
        if (!r.hasUpdate) {
          status.textContent = '已是最新 (' + esc(r.latest) + ')';
          body.innerHTML = '<span class="faint">来源：' + esc(r.source || '') + ' · ' + esc((r.checkedAt || '').slice(0, 16).replace('T', ' ')) + '</span>';
          return;
        }
        status.innerHTML = '<strong style="color:var(--accent)">有新版本 ' + esc(r.latest) + '</strong>';
        const links = [];
        // Intel Mac 不能下 arm64 的包：装上去提示「无法打开」，用户会以为包坏了。
        const isIntelMac = /Mac/i.test(navigator.platform || '') && !/arm/i.test(navigator.userAgent || '');
        const macPick = isIntelMac && r.downloads.macIntel ? r.downloads.macIntel : r.downloads.mac;
        const macLabel = isIntelMac && r.downloads.macIntel ? '下载 macOS 版（Intel）' : '下载 macOS 版';
        if (macPick) links.push('<a class="btn sm" href="' + esc(macPick.url) + '" target="_blank" rel="noopener">' + macLabel + '</a>');
        if (!isIntelMac && r.downloads.macIntel) links.push('<a class="btn sm ghost" href="' + esc(r.downloads.macIntel.url) + '" target="_blank" rel="noopener">Intel Mac 版</a>');
        if (r.downloads.win) {
          const arch = (r.downloads.win.arch || '').toLowerCase();
          links.push('<a class="btn sm" href="' + esc(r.downloads.win.url) + '" target="_blank" rel="noopener">下载 Windows 版' + (arch ? '（' + esc(arch) + '）' : '') + '</a>');
        }
        if (r.downloads.winArm64) links.push('<a class="btn sm ghost" href="' + esc(r.downloads.winArm64.url) + '" target="_blank" rel="noopener">Windows arm64</a>');
        if (r.pageUrl) links.push('<a class="btn sm ghost" href="' + esc(r.pageUrl) + '" target="_blank" rel="noopener">查看说明</a>');
        body.innerHTML = '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px">' + links.join('') + '</div>'
          + '<div class="faint" style="white-space:pre-wrap">' + esc(String(r.notes || '').slice(0, 800)) + '</div>'
          + '<div class="faint" style="margin-top:6px">'
          + (isDesktop
            ? '下载后关掉应用再安装，覆盖安装即可；数据在你的用户目录里，不会被覆盖。'
            : '装新版本不会动你的数据目录。')
          + '</div>';
      } catch (err) {
        status.textContent = '检查失败';
        body.innerHTML = '<span class="faint">' + esc(err.message) + '</span>';
      } finally {
        btn.disabled = false;
      }
    });
  })();

  const form = $('#settings-form');

  const collect = () => {
    const data = new FormData(form);
    const patch = {
      ai: {
        provider: data.get('provider'),
        baseUrl: String(data.get('baseUrl') || '').trim(),
        model: String(data.get('model') || '').trim(),
        temperature: Number(data.get('temperature')) || 0.7,
        maxTokens: Number(data.get('maxTokens')) || 1200,
        timeoutMs: Number(data.get('timeoutMs')) || 30000,
      },
      gateway: {
        baseUrl: String(data.get('gatewayUrl') || '').trim(),
        model: String(data.get('gatewayModel') || '').trim(),
        useGatewayKey: Boolean(data.get('useGateway')),
      },
      style: { enabledDims: data.getAll('dims').map(String) },
      ui: { theme: String(data.get('theme') || 'auto') },
    };
    const key = String(data.get('apiKey') || '').trim();
    if (key) patch.ai.apiKey = key; // 留空 = 不修改；清除走单独按钮
    return patch;
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type="submit"]');
    const restore = busy(btn, '保存中…');
    try {
      const saved = await api.put('/settings', collect());
      state.settings = saved;
      applyTheme(saved.ui.theme);
      toast('设置已保存');
      form.querySelector('input[name="apiKey"]').value = '';
      renderSettings(root, state);
    } catch (err) {
      toast(err.message, 'error');
      restore();
    }
  });

  const clear = $('#clear-key');
  if (clear) clear.addEventListener('click', async () => {
    try {
      await api.put('/settings', { ai: { apiKey: null } });
      toast('密钥已清除');
      renderSettings(root, state);
    } catch (err) { toast(err.message, 'error'); }
  });

  $('#test-ai').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const restore = busy(btn, '测试中…');
    const patch = collect();
    const payload = { ai: patch.ai, gateway: patch.gateway };
    const key = form.querySelector('input[name="apiKey"]').value.trim();
    if (key) payload.apiKey = key;
    try {
      const result = await api.post('/settings/ai/test', payload);
      const host = $('#test-result');
      host.textContent = result.ok ? `✓ ${result.message}（${result.ms ?? 0} ms）` : `✗ ${result.error}`;
      host.style.color = result.ok ? 'var(--green)' : 'var(--danger)';
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      restore();
    }
  });

  $('#load-models').addEventListener('click', async (e) => {
    const restore = busy(e.currentTarget, '读取中…');
    try {
      const result = await api.get('/gateway/models');
      const host = $('#model-list');
      if (!result.ok) {
        host.innerHTML = `<span class="tag amber">${esc(result.error || '读取失败')}</span>`;
      } else if (!result.models.length) {
        host.innerHTML = '<span class="faint small">网关没有返回模型。</span>';
      } else {
        host.innerHTML = result.models.slice(0, 24).map((m) => `<button class="tag mono" type="button" data-model="${esc(m)}">${esc(m)}</button>`).join('');
        host.querySelectorAll('[data-model]').forEach((b) => b.addEventListener('click', () => {
          form.querySelector('input[name="gatewayModel"]').value = b.dataset.model;
          toast(`已选择 ${b.dataset.model}，记得保存`);
        }));
      }
      $('#gateway-note').textContent = result.ok ? `读到 ${result.count || result.models.length} 个模型，点一下填入。` : (result.error || '');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      restore();
    }
  });
}

export function applyTheme(theme) {
  const next = theme || 'auto';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('archai:theme', next); } catch { /* ignore */ }
}
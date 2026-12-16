import { useEffect, useState } from 'react';
import { Button } from '../components/Button.js';
import { Card, CardHead } from '../components/Card.js';
import { Callout } from '../components/Callout.js';
import { ErrorNote } from '../components/ErrorNote.js';
import { Input, Label, Select } from '../components/Field.js';
import { PageHead } from '../components/PageHead.js';
import { useHealth, useMeta } from '../lib/queries.js';
import { api } from '../lib/api.js';
import { useQuery, useQueryClient } from '@tanstack/react-query';

interface PublicSettings {
  ai: { provider: string; baseUrl: string; model: string; temperature: number; timeoutMs: number; maxTokens: number; hasKey: boolean };
  gateway: { baseUrl: string; useGatewayKey: boolean; model: string; hasKey: boolean };
  account: { baseUrl: string; plan: string; activatedAt: string; hasToken: boolean };
  ui: { theme: string; density: string; showGrid: boolean };
  style: { enabledDims: string[] };
}

interface UpdateCheckResult {
  current: string;
  latest: string;
  hasUpdate: boolean;
  url: string;
  notes: string;
  source: string;
  error?: string;
}

export function SettingsView() {
  const qc = useQueryClient();
  const health = useHealth();
  const meta = useMeta();
  const settings = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.get<PublicSettings>('/settings'),
  });

  const [form, setForm] = useState<PublicSettings | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [accountToken, setAccountToken] = useState('');
  const [saveError, setSaveError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [upd, setUpd] = useState<UpdateCheckResult | null>(null);
  const [updBusy, setUpdBusy] = useState(false);

  const checkUpdate = async () => {
    setUpdBusy(true);
    try {
      const r = await fetch('/api/v1/update/check').then((x) => x.json());
      setUpd(r);
    } catch (err) {
      setUpd({ error: err instanceof Error ? err.message : String(err) } as UpdateCheckResult);
    } finally {
      setUpdBusy(false);
    }
  };

  const copyDiagnostics = () => {
    const text = [
      'ArchAI Studio 诊断信息',
      `版本：${health.data?.version ?? '—'}`,
      `已运行：${health.data ? `${Math.round(health.data.uptime / 60)} 分钟` : '—'}`,
      `数据库：${health.data?.db ?? '—'}`,
      `数据目录：${health.data?.dataDir ?? '—'}`,
      `AI：${health.data?.ai.offline ? '离线模式' : '已配置'}`,
    ].join('\n');
    void navigator.clipboard.writeText(text).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  useEffect(() => {
    if (settings.data && !form) setForm(settings.data);
  }, [settings.data, form]);

  const patch = (section: keyof PublicSettings, value: Record<string, unknown>) => {
    setForm((prev) => (prev ? { ...prev, [section]: { ...prev[section], ...value } } : prev));
  };

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setSaveError(null);
    try {
      // 密钥传 '***' 表示「保持原值」：后端照此处理，不用前端判断有没有改过
      const payload: Record<string, unknown> = {
        ai: {
          provider: form.ai.provider,
          baseUrl: form.ai.baseUrl,
          model: form.ai.model,
          temperature: form.ai.temperature,
          timeoutMs: form.ai.timeoutMs,
          maxTokens: form.ai.maxTokens,
          ...(apiKey ? { apiKey } : {}),
        },
        gateway: form.gateway,
        ui: form.ui,
      };
      if (accountToken) payload.account = { token: accountToken };
      await api.put<PublicSettings>('/settings', payload);
      setApiKey('');
      setAccountToken('');
      await qc.invalidateQueries({ queryKey: ['settings'] });
      await qc.invalidateQueries({ queryKey: ['agentTools'] });
      void qc.invalidateQueries({ queryKey: ['health'] });
    } catch (err) {
      setSaveError(err);
    } finally {
      setSaving(false);
    }
  };

  if (settings.isPending) return <main className="p-8 text-[12px] text-faint">读取设置…</main>;
  if (settings.error) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <ErrorNote error={settings.error} />
      </main>
    );
  }
  if (!form) return null;

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-8">
      <PageHead
        eyebrow="LOCAL WORKSPACE"
        title="设置"
        description="模型接入、本机网关与界面偏好。密钥单独存放，接口不会回显明文。"
      />

      <div className="mt-5 grid gap-4">
        <Card>
          <CardHead title="运行状态" note="数据目录是真实路径，不是写死的" />
          <div className="grid gap-1.5 p-4 text-xs text-neutral-600">
            <div>版本：{health.data?.version ?? '—'}</div>
            <div>已运行：{health.data ? `${Math.round(health.data.uptime / 60)} 分钟` : '—'}</div>
            <div>数据库：{health.data?.db ?? '—'}</div>
            <div className="break-all">数据目录：{health.data?.dataDir ?? '—'}</div>
            <div>AI：{health.data?.ai.offline ? '离线模式' : '已配置'}</div>
            <div className="mt-2 flex items-center gap-2">
              <a
                href="/api/v1/backup"
                download
                className="inline-flex h-8 items-center justify-center rounded-[8px] border border-accent bg-accent px-3 text-[11px] font-medium text-white"
              >
                备份整库（zip）
              </a>
              <Button variant="secondary" size="sm" onClick={copyDiagnostics}>
                {copied ? '已复制' : '复制诊断信息'}
              </Button>
              <span className="text-[10.5px] text-neutral-400">不含 API Key；数据目录即上方的真实路径</span>
            </div>
            <p className="text-[10.5px] text-neutral-400">
              恢复：备份 zip 里的 README.md 写有步骤（退出应用 → 覆盖 archai.sqlite / uploads/ / site-assets/）。
            </p>
          </div>
        </Card>

        <Card>
          <CardHead title="AI 接入" note="离线模式不产生真实模型输出；所有 AI 功能都会明确标注" />
          <div className="grid gap-3 p-4">
            <div>
              <Label>出口</Label>
              <Select
                value={form.ai.provider}
                onChange={(e) => patch('ai', { provider: (e.target as HTMLSelectElement).value })}
                options={[
                  { value: 'mock', label: '离线模式（不调模型）' },
                  { value: 'openai', label: 'OpenAI 兼容接口' },
                  { value: 'account', label: '账号额度（走官方网关）' },
                ]}
              />
            </div>

            {form.ai.provider === 'mock' ? (
              <Callout tone="info">
                离线模式下，分类走关键词、风格走规则、辩论用标注了「离线示例」的模板、Agent 不操作工具。
              </Callout>
            ) : null}

            {form.ai.provider === 'openai' ? (
              <>
                <div>
                  <Label hint="末尾不带斜杠">Base URL</Label>
                  <Input value={form.ai.baseUrl} onChange={(e) => patch('ai', { baseUrl: e.target.value })} />
                </div>
                <div>
                  <Label>模型</Label>
                  <Input value={form.ai.model} onChange={(e) => patch('ai', { model: e.target.value })} />
                </div>
                <div>
                  <Label hint={form.ai.hasKey ? '已保存；留空表示不改' : '还未设置'}>API Key</Label>
                  <Input
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={form.ai.hasKey ? '已保存（留空不改）' : 'sk-…'}
                  />
                </div>
              </>
            ) : null}

            {form.ai.provider === 'account' ? (
              <>
                <Callout tone="warn" title="账号模式的地址不给改">
                  走官方网关才会计费。改地址等于绕开计费，所以这一项固定。
                </Callout>
                <div className="text-xs text-neutral-500">网关：{form.account.baseUrl}</div>
                <div>
                  <Label hint={form.account.hasToken ? '已保存；留空表示不改' : '还未设置'}>激活码 / 令牌</Label>
                  <Input
                    type="password"
                    value={accountToken}
                    onChange={(e) => setAccountToken(e.target.value)}
                    placeholder={form.account.hasToken ? '已保存（留空不改）' : ''}
                  />
                </div>
              </>
            ) : null}

            <div className="grid grid-cols-3 gap-2">
              <div>
                <Label>温度</Label>
                <Input
                  aria-label="温度"
                  type="number"
                  step={0.1}
                  min={0}
                  max={2}
                  value={form.ai.temperature}
                  onChange={(e) => patch('ai', { temperature: Number(e.target.value) })}
                />
              </div>
              <div>
                <Label>超时（ms）</Label>
                <Input
                  aria-label="超时（毫秒）"
                  type="number"
                  min={3000}
                  max={120000}
                  step={1000}
                  value={form.ai.timeoutMs}
                  onChange={(e) => patch('ai', { timeoutMs: Number(e.target.value) })}
                />
              </div>
              <div>
                <Label>最大 tokens</Label>
                <Input
                  aria-label="最大 tokens"
                  type="number"
                  min={128}
                  max={8000}
                  value={form.ai.maxTokens}
                  onChange={(e) => patch('ai', { maxTokens: Number(e.target.value) })}
                />
              </div>
            </div>
          </div>
        </Card>

        <Card>
          <CardHead title="本机网关" note="在 127.0.0.1 跑模型时用它；开启后走网关地址与网关 key" />
          <div className="grid gap-3 p-4">
            <label className="flex items-center gap-2 text-xs text-neutral-700">
              <input
                aria-label="使用本机网关"
                type="checkbox"
                checked={form.gateway.useGatewayKey}
                onChange={(e) => patch('gateway', { useGatewayKey: e.target.checked })}
                className="h-3.5 w-3.5"
              />
              使用本机网关
            </label>
            <div>
              <Label>网关地址</Label>
              <Input aria-label="网关地址" value={form.gateway.baseUrl} onChange={(e) => patch('gateway', { baseUrl: e.target.value })} />
            </div>
            <div>
              <Label>网关模型</Label>
              <Input aria-label="网关模型" value={form.gateway.model} onChange={(e) => patch('gateway', { model: e.target.value })} />
            </div>
            <div className="text-xs text-neutral-500">
              网关 key：{form.gateway.hasKey ? '已检测到' : '未检测到'}
            </div>
          </div>
        </Card>

        <Card>
          <CardHead title="界面" />
          <div className="grid gap-3 p-4">
            <div>
              <Label>主题</Label>
              <Select
                value={form.ui.theme}
                onChange={(e) => patch('ui', { theme: (e.target as HTMLSelectElement).value })}
                options={[
                  { value: 'auto', label: '跟随系统' },
                  { value: 'light', label: '浅色' },
                  { value: 'dark', label: '深色' },
                ]}
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-neutral-700">
              <input
                aria-label="显示网格"
                type="checkbox"
                checked={form.ui.showGrid}
                onChange={(e) => patch('ui', { showGrid: e.target.checked })}
                className="h-3.5 w-3.5"
              />
              显示网格
            </label>
          </div>
        </Card>

        <Card>
          <CardHead title="应用内更新" note="只检查，不自动安装" />
          <div className="grid gap-3 p-4">
            <div>
              <Button variant="secondary" size="sm" onClick={checkUpdate} disabled={updBusy}>
                {updBusy ? '检查中…' : '检查更新'}
              </Button>
            </div>
            {upd ? (
              upd.error ? (
                <p className="text-xs text-neutral-600">查不到更新：{upd.error}</p>
              ) : upd.hasUpdate ? (
                <div className="grid gap-2 text-xs text-neutral-600">
                  <div>
                    新版本 {upd.latest}（当前 {upd.current}）{' '}
                    <a href={upd.url} target="_blank" rel="noreferrer" className="text-accent underline">
                      去下载 →
                    </a>
                  </div>
                  {upd.notes ? (
                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-[8px] bg-neutral-50 p-2 text-[11px] text-neutral-600">
                      {String(upd.notes).slice(0, 800)}
                    </pre>
                  ) : null}
                </div>
              ) : (
                <p className="text-xs text-neutral-600">已是最新版本（{upd.current}）</p>
              )
            ) : null}
          </div>
        </Card>

        <Callout tone="info" title="阶段与维度表">
          {meta.data
            ? `共 ${meta.data.stages.length} 个阶段 / ${meta.data.zoneKinds.length} 种分区 / ${meta.data.imageGroups.length} 个图组 / ${meta.data.debateDimensions.length} 个辩论维度。这些全部来自后端 /meta，前端不内置。`
            : '读取中…'}
        </Callout>

        {saveError ? <ErrorNote error={saveError} /> : null}

        <div>
          <Button variant="primary" onClick={save} disabled={saving}>
            {saving ? '保存中…' : '保存设置'}
          </Button>
        </div>
      </div>
    </main>
  );
}

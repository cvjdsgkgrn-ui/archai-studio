import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../components/Button.js';
import { Card, CardHead } from '../components/Card.js';
import { Callout } from '../components/Callout.js';
import { useConfirmDialog } from '../components/ConfirmDialog.js';
import { ErrorNote } from '../components/ErrorNote.js';
import { Input, Label, Select } from '../components/Field.js';
import { useWorkspaceUi } from '../components/Notifications.js';
import { PageHead } from '../components/PageHead.js';
import { api } from '../lib/api.js';
import { useHealth, useMeta } from '../lib/queries.js';
import { navigate, SETTINGS_SECTION_META, type SettingsSection } from '../lib/router.js';
import { applyTheme, type Theme } from '../lib/theme.js';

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

interface BackupCheckResult {
  ok: boolean;
  problems: string[];
  counts: { uploads: number; siteAssets: number };
  sqliteBytes: number;
  sha256: string;
}

interface BackupRestoreResult {
  ok: boolean;
  safetyBackup: string;
  restored: {
    projects: number;
    uploads: number;
    siteAssets: number;
    sqliteBytes: number;
  };
}

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = typeof reader.result === 'string' ? reader.result : '';
      const idx = s.indexOf('base64,');
      resolve(idx >= 0 ? s.slice(idx + 7) : s);
    };
    reader.onerror = () => reject(reader.error ?? new Error('读取文件失败'));
    reader.readAsDataURL(file);
  });
}

function AiSectionIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M18 16v4M16 18h4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function AppearanceSectionIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.7" />
      <path d="M12 4a8 8 0 0 1 0 16V4Z" fill="currentColor" opacity="0.22" />
    </svg>
  );
}

function DataSectionIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <ellipse cx="12" cy="6.5" rx="7" ry="3" stroke="currentColor" strokeWidth="1.7" />
      <path d="M5 6.5v5c0 1.66 3.13 3 7 3s7-1.34 7-3v-5M5 11.5v5c0 1.66 3.13 3 7 3s7-1.34 7-3v-5" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}

function SystemSectionIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="3" stroke="currentColor" strokeWidth="1.7" />
      <path d="M8 12h2.5l1.5-3 2 6 1.5-3H16" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const NAV_GROUPS: {
  title: string;
  items: { key: SettingsSection; icon: () => React.ReactElement }[];
}[] = [
  {
    title: '工作台',
    items: [
      { key: 'ai', icon: AiSectionIcon },
      { key: 'appearance', icon: AppearanceSectionIcon },
    ],
  },
  {
    title: '维护与信息',
    items: [
      { key: 'data', icon: DataSectionIcon },
      { key: 'system', icon: SystemSectionIcon },
    ],
  },
];

const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

export function SettingsView({ section }: { section?: SettingsSection }) {
  const qc = useQueryClient();
  const health = useHealth();
  const meta = useMeta();
  const { notify } = useWorkspaceUi();
  const settings = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.get<PublicSettings>('/settings'),
  });

  const [activeSection, setActiveSection] = useState<SettingsSection>(section ?? 'ai');
  const [form, setForm] = useState<PublicSettings | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [accountToken, setAccountToken] = useState('');
  const [saveError, setSaveError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [upd, setUpd] = useState<UpdateCheckResult | null>(null);
  const [updBusy, setUpdBusy] = useState(false);
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const [backupCheck, setBackupCheck] = useState<BackupCheckResult | null>(null);
  const [backupCheckErr, setBackupCheckErr] = useState<unknown>(null);
  const [backupChecking, setBackupChecking] = useState(false);
  const [backupRestoring, setBackupRestoring] = useState(false);
  const [restoreResult, setRestoreResult] = useState<BackupRestoreResult | null>(null);
  const { askConfirm, dialog } = useConfirmDialog();

  useEffect(() => {
    if (section) setActiveSection(section);
  }, [section]);

  useEffect(() => {
    if (settings.data && !form) setForm(settings.data);
  }, [settings.data, form]);

  const selectSection = (next: SettingsSection) => {
    setActiveSection(next);
    navigate({ name: 'settings', section: next });
  };

  const hasUnsavedChanges = useMemo(() => {
    if (!form || !settings.data) return false;
    if (apiKey || accountToken) return true;
    return (
      JSON.stringify(form.ai) !== JSON.stringify(settings.data.ai) ||
      JSON.stringify(form.gateway) !== JSON.stringify(settings.data.gateway) ||
      JSON.stringify(form.ui) !== JSON.stringify(settings.data.ui)
    );
  }, [form, settings.data, apiKey, accountToken]);

  const checkBackupFile = async (file: File) => {
    setBackupChecking(true);
    setBackupCheck(null);
    setBackupCheckErr(null);
    setRestoreResult(null);
    try {
      const dataBase64 = await readAsBase64(file);
      const res = await api.post<BackupCheckResult>('/backup/check', { dataBase64 });
      setBackupCheck(res);
    } catch (err) {
      setBackupCheckErr(err);
    } finally {
      setBackupChecking(false);
      if (backupInputRef.current) backupInputRef.current.value = '';
    }
  };

  const restoreBackupFile = async (file: File) => {
    setBackupRestoring(true);
    setBackupCheck(null);
    setBackupCheckErr(null);
    setRestoreResult(null);
    try {
      const dataBase64 = await readAsBase64(file);
      const check = await api.post<BackupCheckResult>('/backup/check', { dataBase64 });
      if (!check.ok) {
        setBackupCheck(check);
        return;
      }
      const ok = await askConfirm({
        title: '还原整库备份',
        message:
          `确认从「${file.name}」还原整库？\n` +
          `含数据库 ${Math.round(check.sqliteBytes / 1024)} KB、附件 ${check.counts.uploads} 份、底图资产 ${check.counts.siteAssets} 份。\n` +
          '系统会先自动备份当前数据库到 backups/ 目录，再替换当前全部项目与资产。',
        confirmLabel: '开始还原',
        tone: 'primary',
      });
      if (!ok) return;
      const res = await api.post<BackupRestoreResult>('/backup/restore', { dataBase64 });
      setRestoreResult(res);
      await qc.invalidateQueries();
    } catch (err) {
      setBackupCheckErr(err);
    } finally {
      setBackupRestoring(false);
      if (restoreInputRef.current) restoreInputRef.current.value = '';
    }
  };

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

  const patch = (sectionKey: keyof PublicSettings, value: Record<string, unknown>) => {
    setForm((prev) => (prev ? { ...prev, [sectionKey]: { ...prev[sectionKey], ...value } } : prev));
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
      applyTheme((form.ui.theme as Theme) || 'light');
      setApiKey('');
      setAccountToken('');
      await qc.invalidateQueries({ queryKey: ['settings'] });
      await qc.invalidateQueries({ queryKey: ['agentTools'] });
      void qc.invalidateQueries({ queryKey: ['health'] });
      void qc.invalidateQueries({ queryKey: ['authSession'] });
      notify({ tone: 'ok', title: '设置已保存' });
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

  const activeMeta = SETTINGS_SECTION_META[activeSection];

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
      <PageHead
        eyebrow="WORKBENCH PREFERENCES"
        title="设置"
        description="按分类管理模型接入、外观偏好、本地数据备份与系统诊断。个人账号与额度请从左下角头像管理。"
        actions={
          <div className="flex items-center gap-2.5">
            {hasUnsavedChanges ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-warning/35 bg-warning-soft px-2.5 py-1 text-[11px] font-medium text-warning">
                <span className="h-1.5 w-1.5 rounded-full bg-warning" />
                有未保存修改
              </span>
            ) : null}
            <Button variant="primary" onClick={save} disabled={saving}>
              {saving ? '保存中…' : '保存设置'}
            </Button>
          </div>
        }
      />

      {/* 窄屏横向二级分类胶囊 */}
      <nav aria-label="设置分类（移动端）" className="mt-5 flex gap-1.5 overflow-x-auto pb-1 md:hidden">
        {ALL_NAV_ITEMS.map(({ key, icon: Icon }) => {
          const active = activeSection === key;
          const info = SETTINGS_SECTION_META[key];
          return (
            <button
              key={key}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => selectSection(key)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-medium transition-colors ${
                active
                  ? 'border-accent bg-accent text-surface shadow-sm'
                  : 'border-line bg-surface text-muted hover:border-line-strong hover:text-ink'
              }`}
            >
              <Icon />
              <span>{info.label}</span>
            </button>
          );
        })}
      </nav>

      {/* 桌面端两栏分层设置布局 */}
      <div className="mt-5 grid gap-6 md:mt-6 md:grid-cols-[224px_minmax(0,1fr)] md:items-start">
        <aside className="hidden md:sticky md:top-20 md:block">
          <nav aria-label="设置分类" className="grid gap-5 rounded-2xl border border-line bg-surface p-3 shadow-card">
            {NAV_GROUPS.map((group) => (
              <div key={group.title} className="grid gap-1">
                <div className="px-2.5 pb-1 text-[10px] font-semibold tracking-[0.12em] text-faint uppercase">
                  {group.title}
                </div>
                {group.items.map(({ key, icon: Icon }) => {
                  const active = activeSection === key;
                  const info = SETTINGS_SECTION_META[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => selectSection(key)}
                      className={`group relative flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
                        active
                          ? 'bg-accent-soft text-accent-strong'
                          : 'text-muted hover:bg-surface-2 hover:text-ink'
                      }`}
                    >
                      {active ? (
                        <span
                          aria-hidden="true"
                          className="absolute bottom-2 left-0 top-2 w-[3px] rounded-r-full bg-accent"
                        />
                      ) : null}
                      <span
                        className={`mt-0.5 shrink-0 ${
                          active ? 'text-accent' : 'text-faint group-hover:text-ink'
                        }`}
                      >
                        <Icon />
                      </span>
                      <span className="min-w-0">
                        <span className={`block truncate text-[12.5px] leading-snug ${active ? 'font-semibold text-ink' : 'font-medium'}`}>
                          {info.label}
                        </span>
                        <span className="mt-0.5 block truncate text-[10.5px] text-faint">
                          {info.shortDesc}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </aside>

        <section aria-label={activeMeta.label} className="grid min-w-0 gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-3">
            <div>
              <h2 className="m-0 text-[16px] font-semibold tracking-[-0.02em] text-ink">{activeMeta.label}</h2>
              <p className="mt-0.5 text-[12px] text-muted">{activeMeta.shortDesc}</p>
            </div>
            {activeSection === 'ai' ? (
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                  form.ai.provider === 'mock'
                    ? 'border-warning/35 bg-warning-soft text-warning'
                    : 'border-success/35 bg-success-soft text-success'
                }`}
              >
                {form.ai.provider === 'mock'
                  ? '离线模式'
                  : form.ai.provider === 'account'
                    ? '账号额度出口'
                    : 'OpenAI 兼容接口'}
              </span>
            ) : null}
            {activeSection === 'system' && health.data ? (
              <span className="num rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-[11px] text-muted">
                v{health.data.version}
              </span>
            ) : null}
          </div>

          {saveError ? <ErrorNote error={saveError} /> : null}

          {activeSection === 'ai' ? (
            <>
              <Card>
                <CardHead title="AI 接入" note="离线模式不产生真实模型输出；密钥单独存放，接口不会回显明文" />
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
                      <div className="text-xs text-muted">网关：{form.account.baseUrl}</div>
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
                  <label className="flex items-center gap-2 text-xs text-ink">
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
                    <Input
                      aria-label="网关地址"
                      value={form.gateway.baseUrl}
                      onChange={(e) => patch('gateway', { baseUrl: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label>网关模型</Label>
                    <Input
                      aria-label="网关模型"
                      value={form.gateway.model}
                      onChange={(e) => patch('gateway', { model: e.target.value })}
                    />
                  </div>
                  <div className="text-xs text-muted">
                    网关 key：{form.gateway.hasKey ? '已检测到' : '未检测到'}
                  </div>
                </div>
              </Card>
            </>
          ) : null}

          {activeSection === 'appearance' ? (
            <>
              <Card>
                <CardHead title="主题与排版" note="修改后点击右上角「保存设置」即可立即应用到全工作台" />
                <div className="grid gap-3 p-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <Label>主题</Label>
                      <Select
                        aria-label="主题"
                        value={form.ui.theme}
                        onChange={(e) => patch('ui', { theme: (e.target as HTMLSelectElement).value })}
                        options={[
                          { value: 'light', label: '浅色（米黄纸面）' },
                          { value: 'auto', label: '跟随系统' },
                          { value: 'dark', label: '深色' },
                        ]}
                      />
                    </div>
                    <div>
                      <Label>界面密度</Label>
                      <Select
                        aria-label="界面密度"
                        value={form.ui.density}
                        onChange={(e) => patch('ui', { density: (e.target as HTMLSelectElement).value })}
                        options={[
                          { value: 'comfortable', label: '舒适（默认）' },
                          { value: 'compact', label: '紧凑（高信息量）' },
                        ]}
                      />
                    </div>
                  </div>
                </div>
              </Card>

              <Card>
                <CardHead title="画布与工作区" note="控制场地、分区与体块画布的辅助参考线" />
                <div className="grid gap-2 p-4">
                  <label className="flex items-center gap-2 text-xs text-ink">
                    <input
                      aria-label="显示网格"
                      type="checkbox"
                      checked={form.ui.showGrid}
                      onChange={(e) => patch('ui', { showGrid: e.target.checked })}
                      className="h-3.5 w-3.5"
                    />
                    显示画布背景网格
                  </label>
                  <p className="text-[11px] text-muted">关闭后二维平面与体块画布将只保留红线、等高线与图元，不叠放辅助方格。</p>
                </div>
              </Card>
            </>
          ) : null}

          {activeSection === 'data' ? (
            <>
              <Card>
                <CardHead title="本地存储位置" note="数据目录是真实路径，不上传云端" />
                <div className="grid gap-2 p-4 text-xs text-muted">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>数据库引擎</span>
                    <span className="font-mono text-ink">{health.data?.db ?? '—'}</span>
                  </div>
                  <div className="grid gap-1">
                    <span>数据目录</span>
                    <div className="break-all rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 font-mono text-[11px] text-ink">
                      {health.data?.dataDir ?? '—'}
                    </div>
                  </div>
                </div>
              </Card>

              <Card>
                <CardHead title="整库备份与安全还原" note="不含 API Key；还原前会自动热备份当前库到 backups/ 目录" />
                <div className="grid gap-3 p-4 text-xs text-muted">
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href="/api/v1/backup"
                      download
                      className="inline-flex h-8 items-center justify-center rounded-[8px] border border-accent bg-accent px-3 text-[11px] font-medium text-surface hover:border-accent-strong hover:bg-accent-strong"
                    >
                      备份整库（zip）
                    </a>
                    <input
                      ref={backupInputRef}
                      type="file"
                      accept=".zip,application/zip"
                      className="hidden"
                      aria-label="选择备份 zip 文件"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void checkBackupFile(file);
                      }}
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={backupChecking || backupRestoring}
                      onClick={() => backupInputRef.current?.click()}
                    >
                      {backupChecking ? '校验中…' : '校验备份包'}
                    </Button>
                    <input
                      ref={restoreInputRef}
                      type="file"
                      accept=".zip,application/zip"
                      className="hidden"
                      aria-label="选择要还原的备份 zip 文件"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void restoreBackupFile(file);
                      }}
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={backupChecking || backupRestoring}
                      onClick={() => restoreInputRef.current?.click()}
                    >
                      {backupRestoring ? '还原中…' : '从备份还原'}
                    </Button>
                  </div>

                  {backupCheckErr ? <ErrorNote error={backupCheckErr} /> : null}
                  {restoreResult ? (
                    <Callout tone="ok" title="整库已安全还原">
                      <div className="grid gap-1">
                        <span>
                          已还原 {restoreResult.restored.projects} 个项目 · 附件 {restoreResult.restored.uploads} 份 · 底图资产{' '}
                          {restoreResult.restored.siteAssets} 份
                        </span>
                        <span className="break-all text-[10.5px] opacity-80">
                          还原前自动保护备份：{restoreResult.safetyBackup}
                        </span>
                      </div>
                    </Callout>
                  ) : null}
                  {backupCheck ? (
                    <Callout
                      tone={backupCheck.ok ? 'ok' : 'warn'}
                      title={backupCheck.ok ? '备份包完整可用' : '备份包存在问题'}
                    >
                      {backupCheck.ok ? (
                        <span>
                          数据库 {Math.round(backupCheck.sqliteBytes / 1024)} KB · 附件 {backupCheck.counts.uploads} 份 · 底图资产{' '}
                          {backupCheck.counts.siteAssets} 份 · SHA256 {backupCheck.sha256.slice(0, 12)}…
                        </span>
                      ) : (
                        <ul className="list-disc pl-4">
                          {backupCheck.problems.map((p) => (
                            <li key={p}>{p}</li>
                          ))}
                        </ul>
                      )}
                    </Callout>
                  ) : null}
                  <p className="text-[11px] text-faint">
                    手动恢复步骤详见备份 zip 内的 README.md（退出应用 → 覆盖 archai.sqlite / uploads/ / site-assets/）。
                  </p>
                </div>
              </Card>
            </>
          ) : null}

          {activeSection === 'system' ? (
            <>
              <Card>
                <CardHead
                  title="运行状态与诊断"
                  note="排查问题时可一键复制环境摘要"
                  actions={
                    <Button variant="secondary" size="sm" onClick={copyDiagnostics}>
                      {copied ? '已复制' : '复制诊断信息'}
                    </Button>
                  }
                />
                <div className="grid gap-2 p-4 text-xs text-muted sm:grid-cols-2">
                  <div>
                    版本：<span className="num font-medium text-ink">{health.data?.version ?? '—'}</span>
                  </div>
                  <div>
                    已运行：
                    <span className="num font-medium text-ink">
                      {health.data ? `${Math.round(health.data.uptime / 60)} 分钟` : '—'}
                    </span>
                  </div>
                  <div>
                    数据库：<span className="font-mono text-ink">{health.data?.db ?? '—'}</span>
                  </div>
                  <div>
                    AI 状态：<span className="font-medium text-ink">{health.data?.ai.offline ? '离线模式' : '已配置'}</span>
                  </div>
                  <div className="break-all sm:col-span-2">
                    数据目录：<span className="font-mono text-[11px] text-ink">{health.data?.dataDir ?? '—'}</span>
                  </div>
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
                      <p className="text-xs text-muted">查不到更新：{upd.error}</p>
                    ) : upd.hasUpdate ? (
                      <div className="grid gap-2 text-xs text-muted">
                        <div>
                          新版本 {upd.latest}（当前 {upd.current}）{' '}
                          <a href={upd.url} target="_blank" rel="noreferrer" className="text-accent underline">
                            去下载 →
                          </a>
                        </div>
                        {upd.notes ? (
                          <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-[8px] bg-surface-2 p-2 text-[11px] text-muted">
                            {String(upd.notes).slice(0, 800)}
                          </pre>
                        ) : null}
                      </div>
                    ) : (
                      <p className="text-xs text-muted">已是最新版本（{upd.current}）</p>
                    )
                  ) : null}
                </div>
              </Card>

              <Callout tone="info" title="阶段与维度表">
                {meta.data
                  ? `共 ${meta.data.stages.length} 个阶段 / ${meta.data.zoneKinds.length} 种分区 / ${meta.data.imageGroups.length} 个图组 / ${meta.data.debateDimensions.length} 个辩论维度。这些全部来自后端 /meta，前端不内置。`
                  : '读取中…'}
              </Callout>
            </>
          ) : null}
        </section>
      </div>
      {dialog}
    </main>
  );
}

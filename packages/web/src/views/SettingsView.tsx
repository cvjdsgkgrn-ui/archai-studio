import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../components/Button.js';
import { ErrorNote } from '../components/ErrorNote.js';
import { useWorkspaceUi } from '../components/Notifications.js';
import { PageHead } from '../components/PageHead.js';
import { api } from '../lib/api.js';
import { useHealth } from '../lib/queries.js';
import { navigate, SETTINGS_SECTION_META, type SettingsSection } from '../lib/router.js';
import { applyUiPreferences } from '../lib/theme.js';
import type { PublicSettings } from '../lib/types.js';
import { DEFAULT_IMAGE_GEN_SETTINGS, SettingsAiSection } from './settings/SettingsAiSection.js';
import { SettingsAppearanceSection } from './settings/SettingsAppearanceSection.js';
import { SettingsDataSection, type DataSectionState } from './settings/SettingsDataSection.js';
import { SettingsSystemSection, type UpdateCheckResult } from './settings/SettingsSystemSection.js';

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
  const { notify } = useWorkspaceUi();
  const settings = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.get<PublicSettings>('/settings'),
  });

  const [activeSection, setActiveSection] = useState<SettingsSection>(section ?? 'ai');
  const [form, setForm] = useState<PublicSettings | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [accountToken, setAccountToken] = useState('');
  const [imageGenApiKey, setImageGenApiKey] = useState('');
  const [clearAiKey, setClearAiKey] = useState(false);
  const [clearAccountToken, setClearAccountToken] = useState(false);
  const [clearImageGenKey, setClearImageGenKey] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const prevSavedRef = useRef<PublicSettings | undefined>(undefined);
  const [dataState, setDataState] = useState<DataSectionState>({
    backupCheck: null,
    backupCheckErr: null,
    restoreResult: null,
  });
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);

  useEffect(() => {
    if (section) setActiveSection(section);
  }, [section]);

  const aiDirty = useMemo(() => {
    if (!form || !settings.data) return false;
    if (apiKey || accountToken || imageGenApiKey || clearAiKey || clearAccountToken || clearImageGenKey) {
      return true;
    }
    return (
      JSON.stringify(form.ai) !== JSON.stringify(settings.data.ai) ||
      JSON.stringify(form.gateway) !== JSON.stringify(settings.data.gateway) ||
      JSON.stringify(form.imageGen ?? null) !== JSON.stringify(settings.data.imageGen ?? null)
    );
  }, [form, settings.data, apiKey, accountToken, imageGenApiKey, clearAiKey, clearAccountToken, clearImageGenKey]);

  const appearanceDirty = useMemo(() => {
    if (!form || !settings.data) return false;
    return (
      JSON.stringify(form.ui) !== JSON.stringify(settings.data.ui) ||
      (form.map?.customTileUrl ?? '') !== (settings.data.map?.customTileUrl ?? '')
    );
  }, [form, settings.data]);

  const hasUnsavedChanges = aiDirty || appearanceDirty;

  useEffect(() => {
    if (!settings.data) return;
    if (!form || (prevSavedRef.current !== settings.data && !hasUnsavedChanges)) {
      setForm(settings.data);
    }
    prevSavedRef.current = settings.data;
  }, [settings.data, form, hasUnsavedChanges]);

  const selectSection = (next: SettingsSection) => {
    setActiveSection(next);
    navigate({ name: 'settings', section: next });
  };

  const patch = (sectionKey: keyof PublicSettings, value: Record<string, unknown>) => {
    setForm((prev) => {
      if (!prev) return prev;
      const base =
        sectionKey === 'imageGen'
          ? { ...DEFAULT_IMAGE_GEN_SETTINGS, ...(prev.imageGen ?? {}) }
          : (prev[sectionKey] as Record<string, unknown> | undefined) ?? {};
      return { ...prev, [sectionKey]: { ...base, ...value } };
    });
  };

  const discardChanges = () => {
    if (!settings.data) return;
    setForm(settings.data);
    setApiKey('');
    setAccountToken('');
    setImageGenApiKey('');
    setClearAiKey(false);
    setClearAccountToken(false);
    setClearImageGenKey(false);
    setSaveError(null);
    applyUiPreferences(settings.data.ui);
    notify({ tone: 'info', title: '已放弃未保存修改' });
  };

  const save = useCallback(async () => {
    if (!form || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const payload: Record<string, unknown> = {
        ai: {
          provider: form.ai.provider,
          baseUrl: form.ai.baseUrl,
          model: form.ai.model,
          temperature: form.ai.temperature,
          timeoutMs: form.ai.timeoutMs,
          maxTokens: form.ai.maxTokens,
          ...(apiKey ? { apiKey } : clearAiKey ? { apiKey: '' } : {}),
        },
        gateway: form.gateway,
        ui: form.ui,
        map: { customTileUrl: form.map?.customTileUrl ?? '' },
      };
      if (form.imageGen || imageGenApiKey || clearImageGenKey) {
        const ig = form.imageGen;
        payload.imageGen = {
          ...(ig
            ? {
                provider: ig.provider,
                baseUrl: ig.baseUrl,
                model: ig.model,
                size: ig.size,
                quality: ig.quality,
                useReferenceImage: ig.useReferenceImage,
                reuseAiKey: ig.reuseAiKey,
                timeoutMs: ig.timeoutMs,
              }
            : {}),
          ...(imageGenApiKey ? { apiKey: imageGenApiKey } : clearImageGenKey ? { apiKey: '' } : {}),
        };
      }
      if (accountToken) payload.account = { token: accountToken };
      else if (clearAccountToken) payload.account = { token: '' };

      const saved = await api.put<PublicSettings>('/settings', payload);
      if (saved?.ai && saved?.ui) {
        setForm(saved);
        prevSavedRef.current = saved;
      }
      applyUiPreferences(saved?.ui ?? form.ui);
      setApiKey('');
      setAccountToken('');
      setImageGenApiKey('');
      setClearAiKey(false);
      setClearAccountToken(false);
      setClearImageGenKey(false);
      await qc.invalidateQueries({ queryKey: ['settings'] });
      await qc.invalidateQueries({ queryKey: ['imageGenStatus'] });
      await qc.invalidateQueries({ queryKey: ['agentTools'] });
      void qc.invalidateQueries({ queryKey: ['health'] });
      void qc.invalidateQueries({ queryKey: ['authSession'] });
      notify({ tone: 'ok', title: '设置已保存' });
    } catch (err) {
      setSaveError(err);
    } finally {
      setSaving(false);
    }
  }, [
    form,
    saving,
    apiKey,
    clearAiKey,
    imageGenApiKey,
    clearImageGenKey,
    accountToken,
    clearAccountToken,
    qc,
    notify,
  ]);

  // ⌘S / Ctrl+S 快捷保存设置
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [save]);

  if (settings.isPending) return <main className="p-8 text-[12px] text-faint">读取设置…</main>;
  if (settings.error) {
    return (
      <main className="mx-auto w-full max-w-[960px] px-4 py-8 sm:px-6">
        <ErrorNote error={settings.error} />
      </main>
    );
  }
  if (!form) return null;

  const activeMeta = SETTINGS_SECTION_META[activeSection];

  return (
    <main className="mx-auto w-full max-w-[1360px] px-4 py-6 sm:px-6 sm:py-8">
      <PageHead
        eyebrow="WORKBENCH PREFERENCES"
        title="设置"
        description="按分类管理模型接入、外观偏好、本地数据备份与系统诊断。个人账号与额度请从左下角头像管理。"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {hasUnsavedChanges ? (
              <>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-warning/35 bg-warning-soft px-2.5 py-1 text-[11px] font-medium text-warning">
                  <span className="h-1.5 w-1.5 rounded-full bg-warning" />
                  有未保存修改
                </span>
                <Button variant="ghost" size="sm" onClick={discardChanges} disabled={saving}>
                  放弃修改
                </Button>
              </>
            ) : null}
            <Button variant="primary" onClick={() => void save()} disabled={saving} title="保存设置 (⌘S)">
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

      {/* 桌面端两栏分层设置布局（统一 240px 侧栏 + 960px 内容尺，上下边对齐） */}
      <div className="mt-5 grid gap-6 md:mt-6 md:grid-cols-[240px_minmax(0,1fr)] md:items-stretch">
        <aside className="hidden md:flex md:flex-col">
          <nav aria-label="设置分类" className="flex flex-1 flex-col gap-5 rounded-2xl border border-line bg-surface p-3 shadow-card">
            {NAV_GROUPS.map((group) => (
              <div key={group.title} className="grid gap-1">
                <div className="px-2.5 pb-1 text-[10px] font-semibold tracking-[0.12em] text-faint uppercase">
                  {group.title}
                </div>
                {group.items.map(({ key, icon: Icon }) => {
                  const active = activeSection === key;
                  const info = SETTINGS_SECTION_META[key];
                  const isDirty = (key === 'ai' && aiDirty) || (key === 'appearance' && appearanceDirty);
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
                      <span className="min-w-0 flex-1">
                        <span className={`flex items-center gap-1.5 truncate text-[12.5px] leading-snug ${active ? 'font-semibold text-ink' : 'font-medium'}`}>
                          <span className="truncate">{info.label}</span>
                          {isDirty ? (
                            <span
                              title="有未保存修改"
                              className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning"
                            />
                          ) : null}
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

        <section aria-label={activeMeta.label} className="grid min-w-0 max-w-[960px] content-start gap-4">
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
            <SettingsAiSection
              form={form}
              apiKey={apiKey}
              accountToken={accountToken}
              imageGenApiKey={imageGenApiKey}
              clearAiKey={clearAiKey}
              clearAccountToken={clearAccountToken}
              clearImageGenKey={clearImageGenKey}
              onApiKeyChange={(val) => {
                setApiKey(val);
                if (val) setClearAiKey(false);
              }}
              onAccountTokenChange={(val) => {
                setAccountToken(val);
                if (val) setClearAccountToken(false);
              }}
              onImageGenApiKeyChange={(val) => {
                setImageGenApiKey(val);
                if (val) setClearImageGenKey(false);
              }}
              onToggleClearAiKey={() => {
                setApiKey('');
                setClearAiKey((v) => !v);
              }}
              onToggleClearAccountToken={() => {
                setAccountToken('');
                setClearAccountToken((v) => !v);
              }}
              onToggleClearImageGenKey={() => {
                setImageGenApiKey('');
                setClearImageGenKey((v) => !v);
              }}
              onPatch={patch}
            />
          ) : null}

          {activeSection === 'appearance' ? (
            <SettingsAppearanceSection form={form} onPatch={patch} />
          ) : null}

          {activeSection === 'data' ? (
            <SettingsDataSection
              db={health.data?.db}
              dataDir={health.data?.dataDir}
              state={dataState}
              onStateChange={setDataState}
            />
          ) : null}

          {activeSection === 'system' ? (
            <SettingsSystemSection
              health={health.data}
              updateResult={updateResult}
              onUpdateResultChange={setUpdateResult}
            />
          ) : null}
        </section>
      </div>
    </main>
  );
}

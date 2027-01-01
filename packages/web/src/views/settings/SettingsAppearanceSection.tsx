import { useState } from 'react';
import { Pane } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { Input, Label, Select } from '../../components/Field.js';
import { useWorkspaceUi } from '../../components/Notifications.js';
import { applyUiPreferences, type Theme } from '../../lib/theme.js';
import type { PublicSettings } from '../../lib/types.js';
import { setMaterialDrawerOpen } from '../../lib/workspace-drawer.js';

const THEME_OPTIONS: { value: Theme; title: string; desc: string; swatch: string }[] = [
  {
    value: 'light',
    title: '浅色（米黄纸面）',
    desc: '经典建筑图纸暖纸底色',
    swatch: 'bg-[#f2efe6] border-[#c4beae]',
  },
  {
    value: 'dark',
    title: '深色（暗色 HUD）',
    desc: '深空暗底与青蓝线稿对比',
    swatch: 'bg-[#05080c] border-[#39f0ff]',
  },
  {
    value: 'auto',
    title: '跟随系统',
    desc: '自动同步 macOS / Windows 外观',
    swatch: 'bg-gradient-to-br from-[#f2efe6] from-50% to-[#05080c] to-50% border-[#9a958a]',
  },
];

const WORKSPACE_PREF_PREFIXES = ['archai:pip:', 'archai:pane:', 'archai:spatial-stage:'] as const;

function countWorkspacePrefKeys(): number {
  if (typeof window === 'undefined') return 0;
  try {
    let count = 0;
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && WORKSPACE_PREF_PREFIXES.some((p) => k.startsWith(p))) {
        count += 1;
      }
    }
    return count;
  } catch {
    return 0;
  }
}

export function SettingsAppearanceSection({
  form,
  onPatch,
}: {
  form: PublicSettings;
  onPatch: (sectionKey: keyof PublicSettings, value: Record<string, unknown>) => void;
}) {
  const { notify } = useWorkspaceUi();
  const [prefCount, setPrefCount] = useState<number>(() => countWorkspacePrefKeys());

  const selectTheme = (next: Theme) => {
    onPatch('ui', { theme: next });
    // 点选即刻预览，无需等到点「保存设置」才看到深色效果
    applyUiPreferences({ ...form.ui, theme: next });
  };

  const selectDensity = (next: string) => {
    onPatch('ui', { density: next });
    applyUiPreferences({ ...form.ui, density: next });
  };

  const toggleGrid = (checked: boolean) => {
    onPatch('ui', { showGrid: checked });
    applyUiPreferences({ ...form.ui, showGrid: checked });
  };

  const resetWorkspacePrefs = () => {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const k = window.localStorage.key(i);
        if (k && WORKSPACE_PREF_PREFIXES.some((p) => k.startsWith(p))) {
          toRemove.push(k);
        }
      }
      for (const k of toRemove) window.localStorage.removeItem(k);
    } catch {
      /* 隐私模式或存储受限时忽略 */
    }
    setMaterialDrawerOpen(true);
    setPrefCount(0);
    notify({ tone: 'ok', title: '已恢复默认面板布局与小窗偏好' });
  };

  const customTileUrl = form.map?.customTileUrl ?? '';

  return (
    <>
      <Pane
        role="primary"
        eyebrow="THEME & DENSITY"
        title="主题与排版"
        note="切换主题、密度与网格会立即预览，点击右上角「保存设置」持久化到本机"
        bodyClassName="grid gap-4 p-4"
      >
        <div>
          <Label>主题模式</Label>
          <div role="radiogroup" aria-label="主题" className="mt-1 grid gap-2 sm:grid-cols-3">
            {THEME_OPTIONS.map((opt) => {
              const active = form.ui.theme === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => selectTheme(opt.value)}
                  className={`flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition-colors ${
                    active
                      ? 'border-accent bg-accent-soft/70 text-ink shadow-sm'
                      : 'border-line bg-surface text-muted hover:border-line-strong hover:text-ink'
                  }`}
                >
                  <span aria-hidden="true" className={`h-7 w-7 shrink-0 rounded-lg border ${opt.swatch}`} />
                  <span className="min-w-0">
                    <span className="block truncate text-[12px] font-semibold text-ink">{opt.title}</span>
                    <span className="block truncate text-[10.5px] text-muted">{opt.desc}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="max-w-xs">
          <Label>界面密度</Label>
          <Select
            aria-label="界面密度"
            value={form.ui.density}
            onChange={(e) => selectDensity((e.target as HTMLSelectElement).value)}
            options={[
              { value: 'comfortable', label: '舒适（默认）' },
              { value: 'compact', label: '紧凑（高信息量）' },
            ]}
          />
          <p className="mt-1 text-[11px] text-faint">
            紧凑模式会缩小卡片内边距、栏间距与正文字号，适合高信息量画布审查。
          </p>
        </div>
      </Pane>

      <Pane
        role="supporting"
        eyebrow="CANVAS GUIDES"
        title="画布与底图"
        note="控制场地、分区与体块画布的辅助参考线与自定义底图瓦片"
        bodyClassName="grid gap-3 p-4"
      >
        <div>
          <label className="flex items-center gap-2 text-xs text-ink">
            <input
              aria-label="显示网格"
              type="checkbox"
              checked={form.ui.showGrid}
              onChange={(e) => toggleGrid(e.target.checked)}
              className="h-3.5 w-3.5"
            />
            显示画布背景网格
          </label>
          <p className="mt-1 text-[11px] text-muted">
            关闭后纸面底背景与二维画布将不叠放辅助方格，仅保留红线、等高线与图元。
          </p>
        </div>

        <div className="border-t border-line pt-3">
          <Label hint="可选；留空使用内置默认地图底图源">自定义地图底图瓦片 URL</Label>
          <div className="flex gap-2">
            <Input
              aria-label="自定义地图底图瓦片 URL"
              value={customTileUrl}
              onChange={(e) => onPatch('map', { customTileUrl: e.target.value })}
              placeholder="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            {customTileUrl ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="shrink-0"
                onClick={() => onPatch('map', { customTileUrl: '' })}
              >
                清空
              </Button>
            ) : null}
          </div>
        </div>
      </Pane>

      <Pane
        role="supporting"
        eyebrow="WORKSPACE LAYOUT"
        title="工作区面板与小窗偏好"
        note="管理分栏宽度、PiP 联动小窗折叠状态与空间阶段记忆（仅存本机浏览器）"
        bodyClassName="flex flex-wrap items-center justify-between gap-3 p-4 text-xs text-muted"
      >
        <span>
          当前已保存 <strong className="num text-ink">{prefCount}</strong> 项本地布局偏好
        </span>
        <Button type="button" variant="secondary" size="sm" onClick={resetWorkspacePrefs}>
          恢复默认面板布局
        </Button>
      </Pane>
    </>
  );
}

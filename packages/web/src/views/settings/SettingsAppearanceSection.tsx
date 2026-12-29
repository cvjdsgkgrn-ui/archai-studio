import { Pane } from '../../components/AdaptiveLayout.js';
import { Label, Select } from '../../components/Field.js';
import { applyTheme, type Theme } from '../../lib/theme.js';
import type { PublicSettings } from '../../lib/types.js';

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

export function SettingsAppearanceSection({
  form,
  onPatch,
}: {
  form: PublicSettings;
  onPatch: (sectionKey: keyof PublicSettings, value: Record<string, unknown>) => void;
}) {
  const selectTheme = (next: Theme) => {
    onPatch('ui', { theme: next });
    // 点选即刻预览，无需等到点「保存设置」才看到深色效果
    applyTheme(next);
  };

  return (
    <>
      <Pane
        role="primary"
        eyebrow="THEME & DENSITY"
        title="主题与排版"
        note="切换主题会立即预览，点击右上角「保存设置」可持久化到本机"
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
            onChange={(e) => onPatch('ui', { density: (e.target as HTMLSelectElement).value })}
            options={[
              { value: 'comfortable', label: '舒适（默认）' },
              { value: 'compact', label: '紧凑（高信息量）' },
            ]}
          />
        </div>
      </Pane>

      <Pane
        role="supporting"
        eyebrow="CANVAS GUIDES"
        title="画布与工作区"
        note="控制场地、分区与体块画布的辅助参考线"
        bodyClassName="grid gap-2 p-4"
      >
        <label className="flex items-center gap-2 text-xs text-ink">
          <input
            aria-label="显示网格"
            type="checkbox"
            checked={form.ui.showGrid}
            onChange={(e) => onPatch('ui', { showGrid: e.target.checked })}
            className="h-3.5 w-3.5"
          />
          显示画布背景网格
        </label>
        <p className="text-[11px] text-muted">关闭后二维平面与体块画布将只保留红线、等高线与图元，不叠放辅助方格。</p>
      </Pane>
    </>
  );
}

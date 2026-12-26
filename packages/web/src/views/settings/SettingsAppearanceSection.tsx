import { Pane } from '../../components/AdaptiveLayout.js';
import { Label, Select } from '../../components/Field.js';
import type { PublicSettings } from '../../lib/types.js';

export function SettingsAppearanceSection({
  form,
  onPatch,
}: {
  form: PublicSettings;
  onPatch: (sectionKey: keyof PublicSettings, value: Record<string, unknown>) => void;
}) {
  return (
    <>
      <Pane
        role="primary"
        eyebrow="THEME & DENSITY"
        title="主题与排版"
        note="修改后点击右上角「保存设置」即可立即应用到全工作台"
        bodyClassName="grid gap-3 p-4"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label>主题</Label>
            <Select
              aria-label="主题"
              value={form.ui.theme}
              onChange={(e) => onPatch('ui', { theme: (e.target as HTMLSelectElement).value })}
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
              onChange={(e) => onPatch('ui', { density: (e.target as HTMLSelectElement).value })}
              options={[
                { value: 'comfortable', label: '舒适（默认）' },
                { value: 'compact', label: '紧凑（高信息量）' },
              ]}
            />
          </div>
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

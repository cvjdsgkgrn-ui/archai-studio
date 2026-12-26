import { Button } from '../../../components/Button.js';
import {
  RENDER_ATMOSPHERE_META,
  SITE_ENV_PRESETS,
  type RenderAtmosphere,
  type SiteEnvItemKind,
  type SiteEnvPresetId,
  type SiteEnvironmentSpec,
} from '../../../lib/site-environment.js';

export interface MassingSiteEnvBarProps {
  siteEnv: SiteEnvironmentSpec;
  dirty: boolean;
  saving: boolean;
  rendering: boolean;
  renderNote: string | null;
  onToggleEnabled: () => void;
  onApplyPreset: (preset: SiteEnvPresetId) => void;
  onAddItem: (kind: SiteEnvItemKind) => void;
  onClearItems: () => void;
  onAtmosphereChange: (atmosphere: RenderAtmosphere) => void;
  onSaveSiteEnv: () => void;
  onRenderPng: () => void;
  onAskAgentRender: () => void;
}

const ATMOSPHERES: RenderAtmosphere[] = [
  'default',
  'daylight',
  'golden-hour',
  'dusk-blue',
  'overcast',
  'clay-model',
];

const QUICK_ADD_KINDS: { kind: SiteEnvItemKind; label: string }[] = [
  { kind: 'tree-broadleaf', label: '+ 乔木' },
  { kind: 'tree-conifer', label: '+ 针叶树' },
  { kind: 'water', label: '+ 水景' },
  { kind: 'plaza', label: '+ 广场' },
  { kind: 'road', label: '+ 道路' },
];

/** 场地环境模型布景 + 建筑效果图氛围渲染控制栏。 */
export function MassingSiteEnvBar({
  siteEnv,
  dirty,
  saving,
  rendering,
  renderNote,
  onToggleEnabled,
  onApplyPreset,
  onAddItem,
  onClearItems,
  onAtmosphereChange,
  onSaveSiteEnv,
  onRenderPng,
  onAskAgentRender,
}: MassingSiteEnvBarProps) {
  const treeCount = siteEnv.items.filter(
    (i) => i.kind === 'tree-broadleaf' || i.kind === 'tree-conifer' || i.kind === 'shrub',
  ).length;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[11px]">
      {/* 左侧：场地环境模型开关、智能布景与手动加树/水景/广场 */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={onToggleEnabled}
          className={`rounded-md border px-2 py-0.5 font-medium transition-colors ${
            siteEnv.enabled
              ? 'border-emerald-600/40 bg-emerald-600/12 text-emerald-700 dark:text-emerald-300'
              : 'border-line bg-surface text-muted hover:text-ink'
          }`}
        >
          {siteEnv.enabled ? `场地模型 · 已开启（${siteEnv.items.length} 项）` : '场地环境模型'}
        </button>

        <span className="text-faint">布景：</span>
        {(Object.keys(SITE_ENV_PRESETS) as SiteEnvPresetId[]).map((presetId) => (
          <button
            key={presetId}
            type="button"
            title={SITE_ENV_PRESETS[presetId].hint}
            onClick={() => onApplyPreset(presetId)}
            className={`rounded border px-1.5 py-0.5 transition-colors ${
              siteEnv.enabled && siteEnv.preset === presetId
                ? 'border-accent bg-accent-soft font-medium text-ink'
                : 'border-line bg-surface text-muted hover:text-ink'
            }`}
          >
            {SITE_ENV_PRESETS[presetId].label}
          </button>
        ))}

        {siteEnv.enabled ? (
          <>
            <span className="ml-1 text-faint">加配景：</span>
            {QUICK_ADD_KINDS.map((item) => (
              <button
                key={item.kind}
                type="button"
                onClick={() => onAddItem(item.kind)}
                className="rounded border border-line bg-surface px-1.5 py-0.5 text-muted transition-colors hover:border-accent/50 hover:text-ink"
              >
                {item.label}
              </button>
            ))}
            {siteEnv.items.length > 0 ? (
              <button
                type="button"
                onClick={onClearItems}
                className="rounded px-1.5 py-0.5 text-faint hover:bg-surface hover:text-danger"
              >
                清空({treeCount}树)
              </button>
            ) : null}
          </>
        ) : null}
      </div>

      {/* 右侧：氛围光线预设 + 直接生成渲染图 + 保存 */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-faint">渲染氛围：</span>
        <div className="flex flex-wrap items-center gap-0.5 rounded-md border border-line bg-surface p-0.5">
          {ATMOSPHERES.map((atm) => (
            <button
              key={atm}
              type="button"
              onClick={() => onAtmosphereChange(atm)}
              className={`rounded px-1.5 py-0.5 text-[10.5px] transition-colors ${
                siteEnv.atmosphere === atm
                  ? 'bg-accent font-medium text-surface'
                  : 'text-muted hover:text-ink'
              }`}
            >
              {RENDER_ATMOSPHERE_META[atm].label}
            </button>
          ))}
        </div>

        <Button size="sm" variant="primary" disabled={rendering} onClick={onRenderPng}>
          {rendering ? '出图中…' : '一键生成渲染图（PNG）'}
        </Button>
        <Button size="sm" variant="secondary" onClick={onAskAgentRender}>
          AI 效果图深化
        </Button>
        {dirty ? (
          <Button size="sm" variant="secondary" disabled={saving} onClick={onSaveSiteEnv}>
            {saving ? '保存中…' : '保存场地布景'}
          </Button>
        ) : null}
        {renderNote ? <span className="font-medium text-accent">{renderNote}</span> : null}
      </div>
    </div>
  );
}

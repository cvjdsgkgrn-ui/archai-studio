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
  aiRendering: boolean;
  imageGenReady: boolean;
  imageGenModel?: string;
  renderNote: string | null;
  onToggleEnabled: () => void;
  onApplyPreset: (preset: SiteEnvPresetId) => void;
  onAddItem: (kind: SiteEnvItemKind) => void;
  onClearItems: () => void;
  onAtmosphereChange: (atmosphere: RenderAtmosphere) => void;
  onSaveSiteEnv: () => void;
  onAiRender: () => void;
  onOpenImageGenSettings: () => void;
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

/** 场地环境模型布景 + AI 效果图生图 API 渲染控制栏。 */
export function MassingSiteEnvBar({
  siteEnv,
  dirty,
  saving,
  rendering,
  aiRendering,
  imageGenReady,
  imageGenModel,
  renderNote,
  onToggleEnabled,
  onApplyPreset,
  onAddItem,
  onClearItems,
  onAtmosphereChange,
  onSaveSiteEnv,
  onAiRender,
  onOpenImageGenSettings,
  onRenderPng,
  onAskAgentRender,
}: MassingSiteEnvBarProps) {
  const treeCount = siteEnv.items.filter(
    (i) => i.kind === 'tree-broadleaf' || i.kind === 'tree-conifer' || i.kind === 'shrub',
  ).length;

  return (
    <div className="grid gap-3 p-3 text-[11px]">
      {/* 1. 场地环境模型开关、智能布景与手动加树/水景/广场 */}
      <div className="grid gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium text-muted">场地环境模型</span>
          <div className="flex items-center gap-1.5">
            {dirty ? (
              <Button size="sm" variant="secondary" disabled={saving} onClick={onSaveSiteEnv}>
                {saving ? '保存中…' : '保存场地布景'}
              </Button>
            ) : null}
            <button
              type="button"
              onClick={onToggleEnabled}
              className={`rounded-md border px-2 py-0.5 font-medium transition-colors ${
                siteEnv.enabled
                  ? 'border-success/40 bg-success-soft text-success'
                  : 'border-line bg-surface-2 text-muted hover:text-ink'
              }`}
            >
              {siteEnv.enabled ? `已开启（${siteEnv.items.length} 项）` : '开启环境'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(Object.keys(SITE_ENV_PRESETS) as SiteEnvPresetId[]).map((presetId) => (
            <button
              key={presetId}
              type="button"
              title={SITE_ENV_PRESETS[presetId].hint}
              onClick={() => onApplyPreset(presetId)}
              className={`rounded border px-2 py-0.5 transition-colors ${
                siteEnv.enabled && siteEnv.preset === presetId
                  ? 'border-accent bg-accent-soft font-medium text-ink'
                  : 'border-line bg-surface-2/60 text-muted hover:text-ink'
              }`}
            >
              {SITE_ENV_PRESETS[presetId].label}
            </button>
          ))}
        </div>

        {siteEnv.enabled ? (
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-line bg-surface-2/50 p-1.5">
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
                className="ml-auto rounded px-1.5 py-0.5 text-faint hover:bg-surface hover:text-danger"
              >
                清空({treeCount}树)
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* 2. 渲染氛围光线预设 */}
      <div className="grid gap-1.5 border-t border-line pt-2.5">
        <span className="font-medium text-muted">渲染氛围</span>
        <div className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-surface-2/60 p-1">
          {ATMOSPHERES.map((atm) => (
            <button
              key={atm}
              type="button"
              onClick={() => onAtmosphereChange(atm)}
              className={`rounded px-1.5 py-1 text-[10.5px] transition-colors ${
                siteEnv.atmosphere === atm
                  ? 'bg-accent font-medium text-surface'
                  : 'text-muted hover:bg-surface hover:text-ink'
              }`}
            >
              {RENDER_ATMOSPHERE_META[atm].label}
            </button>
          ))}
        </div>
      </div>

      {/* 3. AI 效果图渲染与视口底图导出 */}
      <div className="grid gap-2 border-t border-line pt-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="primary" disabled={aiRendering} onClick={onAiRender}>
            {aiRendering ? 'AI 渲染中…' : '✦ AI 渲染效果图'}
          </Button>
          <button
            type="button"
            onClick={onOpenImageGenSettings}
            title={
              imageGenReady
                ? `已连接生图模型：${imageGenModel || '已配置'}（点击修改设置）`
                : '前往设置页配置生图 API（OpenAI 兼容 / Gemini）'
            }
            className={`rounded-md border px-2 py-1 text-[10.5px] font-medium transition-colors ${
              imageGenReady
                ? 'border-success/35 bg-success-soft text-success hover:opacity-90'
                : 'border-warning/40 bg-warning-soft text-warning hover:opacity-90'
            }`}
          >
            {imageGenReady ? `生图 API · ${imageGenModel || '已就绪'}` : '⚙ 配置生图 API'}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="secondary" disabled={rendering} onClick={onRenderPng}>
            {rendering ? '出图中…' : '视口底图（PNG）'}
          </Button>
          <Button size="sm" variant="secondary" onClick={onAskAgentRender}>
            AI 效果图深化
          </Button>
          {renderNote ? <span className="font-medium text-accent">{renderNote}</span> : null}
        </div>
      </div>
    </div>
  );
}

import { Pane } from '../../components/AdaptiveLayout.js';
import { Callout } from '../../components/Callout.js';
import { Input, Label, Select } from '../../components/Field.js';
import type { ImageGenSettings, PublicSettings } from '../../lib/types.js';

export const DEFAULT_IMAGE_GEN_SETTINGS: ImageGenSettings = {
  provider: 'disabled',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-image-1',
  size: '1536x1024',
  quality: 'standard',
  useReferenceImage: true,
  reuseAiKey: false,
  timeoutMs: 90000,
  hasKey: false,
};

export function SettingsAiSection({
  form,
  apiKey,
  accountToken,
  imageGenApiKey,
  onApiKeyChange,
  onAccountTokenChange,
  onImageGenApiKeyChange,
  onPatch,
}: {
  form: PublicSettings;
  apiKey: string;
  accountToken: string;
  imageGenApiKey: string;
  onApiKeyChange: (value: string) => void;
  onAccountTokenChange: (value: string) => void;
  onImageGenApiKeyChange: (value: string) => void;
  onPatch: (sectionKey: keyof PublicSettings, value: Record<string, unknown>) => void;
}) {
  const imageGen = { ...DEFAULT_IMAGE_GEN_SETTINGS, ...(form.imageGen ?? {}) };

  const handleImageProviderChange = (nextProvider: 'disabled' | 'openai' | 'gemini') => {
    const patch: Record<string, unknown> = { provider: nextProvider };
    if (nextProvider === 'gemini') {
      if (!imageGen.baseUrl || imageGen.baseUrl.includes('api.openai.com')) {
        patch.baseUrl = 'https://generativelanguage.googleapis.com/v1beta';
      }
      if (!imageGen.model || imageGen.model === 'gpt-image-1' || imageGen.model === 'dall-e-3') {
        patch.model = 'gemini-2.5-flash-image';
      }
    } else if (nextProvider === 'openai') {
      if (!imageGen.baseUrl || imageGen.baseUrl.includes('generativelanguage.googleapis.com')) {
        patch.baseUrl = 'https://api.openai.com/v1';
      }
      if (!imageGen.model || imageGen.model.startsWith('gemini-')) {
        patch.model = 'gpt-image-1';
      }
    }
    onPatch('imageGen', patch);
  };

  return (
    <>
      <Pane
        role="primary"
        eyebrow="MODEL PROVIDER"
        title="AI 接入"
        note="离线模式不产生真实模型输出；密钥单独存放，接口不会回显明文"
        bodyClassName="grid gap-3 p-4"
      >
        <div>
          <Label>出口</Label>
          <Select
            value={form.ai.provider}
            onChange={(e) => onPatch('ai', { provider: (e.target as HTMLSelectElement).value })}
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
              <Input value={form.ai.baseUrl} onChange={(e) => onPatch('ai', { baseUrl: e.target.value })} />
            </div>
            <div>
              <Label>模型</Label>
              <Input value={form.ai.model} onChange={(e) => onPatch('ai', { model: e.target.value })} />
            </div>
            <div>
              <Label hint={form.ai.hasKey ? '已保存；留空表示不改' : '还未设置'}>API Key</Label>
              <Input
                type="password"
                value={apiKey}
                onChange={(e) => onApiKeyChange(e.target.value)}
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
                onChange={(e) => onAccountTokenChange(e.target.value)}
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
              onChange={(e) => onPatch('ai', { temperature: Number(e.target.value) })}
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
              onChange={(e) => onPatch('ai', { timeoutMs: Number(e.target.value) })}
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
              onChange={(e) => onPatch('ai', { maxTokens: Number(e.target.value) })}
            />
          </div>
        </div>
      </Pane>

      <Pane
        role="primary"
        eyebrow="IMAGE RENDERING API"
        title="生图 API（AI 建筑渲染）"
        note="配置后在体块与场地阶段点击「AI 渲染效果图」，将自动把当前 3D 视口画面与氛围提示词送入生图接口出图"
        bodyClassName="grid gap-3 p-4"
      >
        <div>
          <Label>生图接口协议</Label>
          <Select
            aria-label="生图接口协议"
            value={imageGen.provider}
            onChange={(e) =>
              handleImageProviderChange(
                (e.target as HTMLSelectElement).value as 'disabled' | 'openai' | 'gemini',
              )
            }
            options={[
              { value: 'disabled', label: '未启用（仅本地视口截图与提示词）' },
              { value: 'openai', label: 'OpenAI 兼容生图（GPT-Image / Flux / 中转站）' },
              { value: 'gemini', label: 'Google Gemini 原生图生图（Gemini Image）' },
            ]}
          />
        </div>

        {imageGen.provider === 'disabled' ? (
          <Callout tone="info">
            启用并填写生图 API 后，3D 体块与场地模型可直接一键生成照片级 AI 建筑效果图，并支持自动以当前 3D 视口为构图底图。
          </Callout>
        ) : (
          <>
            <div>
              <Label hint="末尾不带斜杠">生图 Base URL</Label>
              <Input
                aria-label="生图 Base URL"
                value={imageGen.baseUrl}
                onChange={(e) => onPatch('imageGen', { baseUrl: e.target.value })}
                placeholder={
                  imageGen.provider === 'gemini'
                    ? 'https://generativelanguage.googleapis.com/v1beta'
                    : 'https://api.openai.com/v1'
                }
              />
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <Label hint={imageGen.provider === 'gemini' ? '如 gemini-2.5-flash-image' : '如 gpt-image-1 / dall-e-3 / flux-pro'}>
                  生图模型
                </Label>
                <Input
                  aria-label="生图模型"
                  value={imageGen.model}
                  onChange={(e) => onPatch('imageGen', { model: e.target.value })}
                />
              </div>
              <div>
                <Label hint={imageGen.hasKey ? '已保存；留空表示不改' : '独立密钥，保存在本地 secrets.json'}>
                  生图 API Key
                </Label>
                <Input
                  aria-label="生图 API Key"
                  type="password"
                  value={imageGenApiKey}
                  onChange={(e) => onImageGenApiKeyChange(e.target.value)}
                  placeholder={imageGen.hasKey ? '已保存（留空不改）' : 'sk-… / AIza…'}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <label className="flex items-center gap-2 text-xs text-ink">
                <input
                  aria-label="以当前 3D 视口作为底图参考"
                  type="checkbox"
                  checked={imageGen.useReferenceImage}
                  onChange={(e) => onPatch('imageGen', { useReferenceImage: e.target.checked })}
                  className="h-3.5 w-3.5"
                />
                以当前 3D 视口截图作为底图参考（图生图）
              </label>
              <label className="flex items-center gap-2 text-xs text-ink">
                <input
                  aria-label="复用上方 AI Key"
                  type="checkbox"
                  checked={imageGen.reuseAiKey}
                  onChange={(e) => onPatch('imageGen', { reuseAiKey: e.target.checked })}
                  className="h-3.5 w-3.5"
                />
                独立密钥留空时复用上方 AI Key
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <Label>出图尺寸</Label>
                <Select
                  aria-label="出图尺寸"
                  value={imageGen.size}
                  onChange={(e) =>
                    onPatch('imageGen', { size: (e.target as HTMLSelectElement).value })
                  }
                  options={[
                    { value: '1536x1024', label: '1536×1024（横向建筑透视）' },
                    { value: '1024x1024', label: '1024×1024（方形构图）' },
                    { value: '1024x1536', label: '1024×1536（竖向立面）' },
                    { value: '1792x1024', label: '1792×1024（宽幅鸟瞰）' },
                  ]}
                />
              </div>
              <div>
                <Label>画面质量</Label>
                <Select
                  aria-label="画面质量"
                  value={imageGen.quality}
                  onChange={(e) =>
                    onPatch('imageGen', { quality: (e.target as HTMLSelectElement).value })
                  }
                  options={[
                    { value: 'standard', label: '标准（standard）' },
                    { value: 'high', label: '高清（high）' },
                    { value: 'hd', label: '超清（hd）' },
                  ]}
                />
              </div>
              <div>
                <Label>生图超时（ms）</Label>
                <Input
                  aria-label="生图超时（毫秒）"
                  type="number"
                  min={10000}
                  max={180000}
                  step={5000}
                  value={imageGen.timeoutMs}
                  onChange={(e) => onPatch('imageGen', { timeoutMs: Number(e.target.value) })}
                />
              </div>
            </div>
          </>
        )}
      </Pane>

      <Pane
        role="supporting"
        eyebrow="LOCAL GATEWAY"
        title="本机网关"
        note="在 127.0.0.1 跑模型时用它；开启后走网关地址与网关 key"
        bodyClassName="grid gap-3 p-4"
      >
        <label className="flex items-center gap-2 text-xs text-ink">
          <input
            aria-label="使用本机网关"
            type="checkbox"
            checked={form.gateway.useGatewayKey}
            onChange={(e) => onPatch('gateway', { useGatewayKey: e.target.checked })}
            className="h-3.5 w-3.5"
          />
          使用本机网关
        </label>
        <div>
          <Label>网关地址</Label>
          <Input
            aria-label="网关地址"
            value={form.gateway.baseUrl}
            onChange={(e) => onPatch('gateway', { baseUrl: e.target.value })}
          />
        </div>
        <div>
          <Label>网关模型</Label>
          <Input
            aria-label="网关模型"
            value={form.gateway.model}
            onChange={(e) => onPatch('gateway', { model: e.target.value })}
          />
        </div>
        <div className="text-xs text-muted">
          网关 key：{form.gateway.hasKey ? '已检测到' : '未检测到'}
        </div>
      </Pane>
    </>
  );
}

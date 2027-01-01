import { useState } from 'react';
import { Pane } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { Callout } from '../../components/Callout.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input, Label, Select } from '../../components/Field.js';
import { api } from '../../lib/api.js';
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

interface ScannedModel {
  id: string;
  ownedBy?: string;
}

interface ScanModelsResult {
  ok: true;
  resolvedBaseUrl: string;
  models: ScannedModel[];
  latencyMs: number;
}

const AI_PROVIDER_PRESETS = [
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', local: false },
  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', local: false },
  { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini', local: false },
  { label: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V3', local: false },
  { label: '本地 Ollama', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:14b', local: true },
] as const;

const DEFAULT_GATEWAY_URL = 'http://127.0.0.1:8326/v1';

export function SettingsAiSection({
  form,
  apiKey,
  accountToken,
  imageGenApiKey,
  clearAiKey = false,
  clearAccountToken = false,
  clearImageGenKey = false,
  onApiKeyChange,
  onAccountTokenChange,
  onImageGenApiKeyChange,
  onToggleClearAiKey,
  onToggleClearAccountToken,
  onToggleClearImageGenKey,
  onPatch,
}: {
  form: PublicSettings;
  apiKey: string;
  accountToken: string;
  imageGenApiKey: string;
  clearAiKey?: boolean;
  clearAccountToken?: boolean;
  clearImageGenKey?: boolean;
  onApiKeyChange: (value: string) => void;
  onAccountTokenChange: (value: string) => void;
  onImageGenApiKeyChange: (value: string) => void;
  onToggleClearAiKey?: () => void;
  onToggleClearAccountToken?: () => void;
  onToggleClearImageGenKey?: () => void;
  onPatch: (sectionKey: keyof PublicSettings, value: Record<string, unknown>) => void;
}) {
  const imageGen = { ...DEFAULT_IMAGE_GEN_SETTINGS, ...(form.imageGen ?? {}) };

  const [aiScanning, setAiScanning] = useState(false);
  const [aiScanError, setAiScanError] = useState<unknown>(null);
  const [aiModels, setAiModels] = useState<ScannedModel[]>([]);
  const [aiScanMeta, setAiScanMeta] = useState<{ count: number; latencyMs: number; fixedUrl?: string } | null>(null);
  const [aiModelFilter, setAiModelFilter] = useState('');

  const [imgScanning, setImgScanning] = useState(false);
  const [imgScanError, setImgScanError] = useState<unknown>(null);
  const [imgModels, setImgModels] = useState<ScannedModel[]>([]);
  const [imgScanMeta, setImgScanMeta] = useState<{ count: number; latencyMs: number; fixedUrl?: string } | null>(null);
  const [imgModelFilter, setImgModelFilter] = useState('');

  const handleScanAiModels = async () => {
    setAiScanning(true);
    setAiScanError(null);
    try {
      const res = await api.post<ScanModelsResult>('/settings/models', {
        target: 'ai',
        provider: 'openai',
        baseUrl: form.ai.baseUrl,
        apiKey: apiKey || undefined,
      });
      setAiModels(res.models);
      const fixedUrl = res.resolvedBaseUrl && res.resolvedBaseUrl !== form.ai.baseUrl.trim() ? res.resolvedBaseUrl : undefined;
      if (fixedUrl) {
        onPatch('ai', { baseUrl: fixedUrl });
      }
      // 扫描自定义远端 API 时，如果下方「使用本机网关」仍处于开启状态，自动关闭以免静默覆盖
      if (form.gateway.useGatewayKey && !res.resolvedBaseUrl.includes('127.0.0.1:8326')) {
        onPatch('gateway', { useGatewayKey: false });
      }
      setAiScanMeta({ count: res.models.length, latencyMs: res.latencyMs, fixedUrl });
      if (res.models.length > 0 && !form.ai.model.trim()) {
        onPatch('ai', { model: res.models[0]!.id });
      }
    } catch (err) {
      setAiScanError(err);
    } finally {
      setAiScanning(false);
    }
  };

  const handleScanImageModels = async () => {
    if (imageGen.provider === 'disabled') return;
    setImgScanning(true);
    setImgScanError(null);
    try {
      const res = await api.post<ScanModelsResult>('/settings/models', {
        target: 'imageGen',
        provider: imageGen.provider,
        baseUrl: imageGen.baseUrl,
        apiKey: imageGenApiKey || undefined,
        reuseAiKey: imageGen.reuseAiKey,
      });
      setImgModels(res.models);
      const fixedUrl = res.resolvedBaseUrl && res.resolvedBaseUrl !== imageGen.baseUrl.trim() ? res.resolvedBaseUrl : undefined;
      if (fixedUrl) {
        onPatch('imageGen', { baseUrl: fixedUrl });
      }
      setImgScanMeta({ count: res.models.length, latencyMs: res.latencyMs, fixedUrl });
    } catch (err) {
      setImgScanError(err);
    } finally {
      setImgScanning(false);
    }
  };

  const filteredAiModels = aiModelFilter.trim()
    ? aiModels.filter((m) => m.id.toLowerCase().includes(aiModelFilter.trim().toLowerCase()))
    : aiModels;

  const filteredImgModels = imgModelFilter.trim()
    ? imgModels.filter((m) => m.id.toLowerCase().includes(imgModelFilter.trim().toLowerCase()))
    : imgModels;

  const applyPreset = (preset: (typeof AI_PROVIDER_PRESETS)[number]) => {
    onPatch('ai', { baseUrl: preset.baseUrl, model: preset.model });
    if (!preset.local && form.gateway.useGatewayKey) {
      onPatch('gateway', { useGatewayKey: false });
    }
  };

  const isCustomParams =
    form.ai.temperature !== 0.7 || form.ai.timeoutMs !== 30000 || form.ai.maxTokens !== 1200;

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
            {form.gateway.useGatewayKey ? (
              <Callout tone="warn" title="当前已开启下方「使用本机网关」，会覆盖此处的 Base URL 与 API Key">
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span>如果要接入你自己的中转站或官方 API，请先关闭本机网关。</span>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => onPatch('gateway', { useGatewayKey: false })}
                  >
                    关闭本机网关
                  </Button>
                </div>
              </Callout>
            ) : null}

            <div>
              <Label hint="支持自动补全 /v1；末尾不带斜杠">Base URL</Label>
              <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                <span className="text-[10.5px] text-faint">常用预设：</span>
                {AI_PROVIDER_PRESETS.map((preset) => {
                  const active = form.ai.baseUrl.trim() === preset.baseUrl;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className={`rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                        active
                          ? 'border-accent bg-accent-soft text-accent-strong'
                          : 'border-line bg-surface-2 text-muted hover:border-line-strong hover:text-ink'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
              <Input
                aria-label="Base URL"
                value={form.ai.baseUrl}
                onChange={(e) => onPatch('ai', { baseUrl: e.target.value })}
                placeholder="https://api.openai.com/v1"
              />
            </div>

            <div>
              <Label
                hint={
                  clearAiKey
                    ? '保存后将清除已保存密钥'
                    : form.ai.hasKey
                      ? '已保存；留空表示不改'
                      : '还未设置'
                }
              >
                API Key
              </Label>
              <div className="flex gap-2">
                <Input
                  aria-label="API Key"
                  type="password"
                  value={apiKey}
                  onChange={(e) => onApiKeyChange(e.target.value)}
                  placeholder={clearAiKey ? '保存后清除' : form.ai.hasKey ? '已保存（留空不改）' : 'sk-…'}
                />
                <Button
                  type="button"
                  variant="secondary"
                  className="shrink-0"
                  onClick={handleScanAiModels}
                  disabled={aiScanning || !form.ai.baseUrl.trim()}
                >
                  {aiScanning ? '扫描中…' : '自动扫描模型'}
                </Button>
                {form.ai.hasKey && onToggleClearAiKey ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="shrink-0"
                    onClick={onToggleClearAiKey}
                  >
                    {clearAiKey ? '撤销清除' : '清除密钥'}
                  </Button>
                ) : null}
              </div>
              {clearAiKey ? (
                <p className="mt-1 text-[10.5px] text-warning">保存后将从本地 secrets.json 移除该 API Key。</p>
              ) : null}
            </div>

            {aiScanError ? <ErrorNote error={aiScanError} /> : null}

            {aiScanMeta ? (
              <div className="rounded-xl border border-line bg-surface-2 p-2.5 text-[11.5px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-success">
                    已连通 · 扫描到 {aiScanMeta.count} 个可用模型（{aiScanMeta.latencyMs}ms）
                  </span>
                  {aiScanMeta.fixedUrl ? (
                    <span className="text-[10.5px] text-muted">
                      已自动修正地址为 {aiScanMeta.fixedUrl}
                    </span>
                  ) : null}
                </div>

                {aiModels.length > 0 ? (
                  <div className="mt-2 grid gap-2">
                    {aiModels.length > 8 ? (
                      <Input
                        aria-label="筛选扫描到的模型"
                        value={aiModelFilter}
                        onChange={(e) => setAiModelFilter(e.target.value)}
                        placeholder={`搜索模型名（共 ${aiModels.length} 个）…`}
                      />
                    ) : null}
                    <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto pr-1">
                      {filteredAiModels.map((m) => {
                        const selected = form.ai.model === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => onPatch('ai', { model: m.id })}
                            className={`rounded-lg border px-2 py-1 text-[11px] transition-colors ${
                              selected
                                ? 'border-accent bg-accent font-medium text-surface'
                                : 'border-line bg-surface text-ink hover:border-accent hover:bg-accent-soft/60'
                            }`}
                          >
                            {m.id}
                          </button>
                        );
                      })}
                      {filteredAiModels.length === 0 ? (
                        <span className="text-[11px] text-faint">没有匹配的模型名</span>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <p className="mt-1 text-[11px] text-muted">
                    接口已连通但未返回模型清单，请在下方手动填写模型名。
                  </p>
                )}
              </div>
            ) : null}

            <div>
              <Label hint="可点击上方扫描结果自由选择，或手动输入">模型</Label>
              <Input
                aria-label="模型"
                value={form.ai.model}
                onChange={(e) => onPatch('ai', { model: e.target.value })}
                placeholder="如 gpt-4o-mini / deepseek-chat / claude-sonnet-4"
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
              <Label
                hint={
                  clearAccountToken
                    ? '保存后将清除已保存令牌'
                    : form.account.hasToken
                      ? '已保存；留空表示不改'
                      : '还未设置'
                }
              >
                激活码 / 令牌
              </Label>
              <div className="flex gap-2">
                <Input
                  type="password"
                  value={accountToken}
                  onChange={(e) => onAccountTokenChange(e.target.value)}
                  placeholder={clearAccountToken ? '保存后清除' : form.account.hasToken ? '已保存（留空不改）' : ''}
                />
                {form.account.hasToken && onToggleClearAccountToken ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="shrink-0"
                    onClick={onToggleClearAccountToken}
                  >
                    {clearAccountToken ? '撤销清除' : '清除令牌'}
                  </Button>
                ) : null}
              </div>
            </div>
          </>
        ) : null}

        <div className="grid gap-1.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div>
              <Label hint="0 严谨 · 0.7 均衡 · 2 发散">温度</Label>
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
              <Label hint="默认 30000 ms">超时（ms）</Label>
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
              <Label hint="建议 1200–4096">最大 tokens</Label>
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
          {isCustomParams ? (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => onPatch('ai', { temperature: 0.7, timeoutMs: 30000, maxTokens: 1200 })}
                className="text-[11px] text-muted hover:text-ink hover:underline"
              >
                恢复推荐参数（0.7 / 30000 / 1200）
              </button>
            </div>
          ) : null}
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
                <Label
                  hint={
                    clearImageGenKey
                      ? '保存后将清除已保存密钥'
                      : imageGen.hasKey
                        ? '已保存；留空表示不改'
                        : '独立密钥，保存在本地 secrets.json'
                  }
                >
                  生图 API Key
                </Label>
                <div className="flex gap-2">
                  <Input
                    aria-label="生图 API Key"
                    type="password"
                    value={imageGenApiKey}
                    onChange={(e) => onImageGenApiKeyChange(e.target.value)}
                    placeholder={
                      clearImageGenKey ? '保存后清除' : imageGen.hasKey ? '已保存（留空不改）' : 'sk-… / AIza…'
                    }
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    className="shrink-0"
                    onClick={handleScanImageModels}
                    disabled={imgScanning || !imageGen.baseUrl.trim()}
                  >
                    {imgScanning ? '扫描中…' : '扫描模型'}
                  </Button>
                  {imageGen.hasKey && onToggleClearImageGenKey ? (
                    <Button
                      type="button"
                      variant="ghost"
                      className="shrink-0"
                      onClick={onToggleClearImageGenKey}
                    >
                      {clearImageGenKey ? '撤销清除' : '清除'}
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>

            {imgScanError ? <ErrorNote error={imgScanError} /> : null}

            {imgScanMeta && imgModels.length > 0 ? (
              <div className="grid gap-2 rounded-xl border border-line bg-surface-2 p-2.5 text-[11.5px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-success">
                    已扫描到 {imgScanMeta.count} 个模型（{imgScanMeta.latencyMs}ms）
                  </span>
                  {imgScanMeta.fixedUrl ? (
                    <span className="text-[10.5px] text-muted">
                      已自动修正地址为 {imgScanMeta.fixedUrl}
                    </span>
                  ) : null}
                </div>
                {imgModels.length > 8 ? (
                  <Input
                    aria-label="筛选扫描到的生图模型"
                    value={imgModelFilter}
                    onChange={(e) => setImgModelFilter(e.target.value)}
                    placeholder={`搜索生图模型名（共 ${imgModels.length} 个）…`}
                  />
                ) : null}
                <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto pr-1">
                  {filteredImgModels.map((m) => {
                    const selected = imageGen.model === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onPatch('imageGen', { model: m.id })}
                        className={`rounded-lg border px-2 py-1 text-[11px] transition-colors ${
                          selected
                            ? 'border-accent bg-accent font-medium text-surface'
                            : 'border-line bg-surface text-ink hover:border-accent hover:bg-accent-soft/60'
                        }`}
                      >
                        {m.id}
                      </button>
                    );
                  })}
                  {filteredImgModels.length === 0 ? (
                    <span className="text-[11px] text-faint">没有匹配的生图模型名</span>
                  ) : null}
                </div>
              </div>
            ) : null}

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
        actions={
          <span
            className={`rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${
              form.gateway.useGatewayKey
                ? 'border-success/35 bg-success-soft text-success'
                : 'border-line bg-surface-2 text-muted'
            }`}
          >
            {form.gateway.useGatewayKey ? '已启用' : '未启用'}
          </span>
        }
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
          <div className="flex gap-2">
            <Input
              aria-label="网关地址"
              value={form.gateway.baseUrl}
              onChange={(e) => onPatch('gateway', { baseUrl: e.target.value })}
            />
            {form.gateway.baseUrl !== DEFAULT_GATEWAY_URL ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="shrink-0"
                onClick={() => onPatch('gateway', { baseUrl: DEFAULT_GATEWAY_URL })}
              >
                恢复默认
              </Button>
            ) : null}
          </div>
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

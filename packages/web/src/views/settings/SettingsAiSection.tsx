import { Pane } from '../../components/AdaptiveLayout.js';
import { Callout } from '../../components/Callout.js';
import { Input, Label, Select } from '../../components/Field.js';
import type { PublicSettings } from '../../lib/types.js';

export function SettingsAiSection({
  form,
  apiKey,
  accountToken,
  onApiKeyChange,
  onAccountTokenChange,
  onPatch,
}: {
  form: PublicSettings;
  apiKey: string;
  accountToken: string;
  onApiKeyChange: (value: string) => void;
  onAccountTokenChange: (value: string) => void;
  onPatch: (sectionKey: keyof PublicSettings, value: Record<string, unknown>) => void;
}) {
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

import { useState } from 'react';
import { Button } from '../../../components/Button.js';
import { Input } from '../../../components/Field.js';
import type { DebateRoleSpec } from '../../../lib/types.js';
import { EXTRA_ROLES } from './debate-helpers.js';

interface RoleRosterPanelProps {
  roles: DebateRoleSpec[];
  onChange: (next: DebateRoleSpec[]) => void;
}

/** 评审角色配置面板：支持增删预设专业评委、调整 1~5 权重，以及自由添加自定义角色。 */
export function RoleRosterPanel({ roles, onChange }: RoleRosterPanelProps) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [dimension, setDimension] = useState('');
  const [persona, setPersona] = useState('');
  const [weight, setWeight] = useState(4);

  const activeIds = new Set(roles.map((r) => r.id));

  const toggleExtra = (preset: DebateRoleSpec) => {
    if (activeIds.has(preset.id)) {
      if (roles.length <= 2) return;
      onChange(roles.filter((r) => r.id !== preset.id));
    } else if (roles.length < 8) {
      onChange([...roles, { ...preset }]);
    }
  };

  const updateWeight = (id: string, nextWeight: number) => {
    onChange(roles.map((r) => (r.id === id ? { ...r, weight: nextWeight } : r)));
  };

  const removeRole = (id: string) => {
    if (roles.length <= 2) return;
    onChange(roles.filter((r) => r.id !== id));
  };

  const addCustom = () => {
    const cleanName = name.trim();
    if (!cleanName || roles.length >= 8) return;
    const cleanDim = dimension.trim() || cleanName;
    const cleanPersona = persona.trim() || `从「${cleanName}」的专业立场审视方案利弊与落地风险`;
    onChange([
      ...roles,
      {
        id: `custom-${Date.now().toString(36)}`,
        name: cleanName.slice(0, 24),
        dimension: cleanDim.slice(0, 24),
        persona: cleanPersona.slice(0, 160),
        weight,
        custom: true,
      },
    ]);
    setName('');
    setDimension('');
    setPersona('');
    setWeight(4);
    setAdding(false);
  };

  return (
    <div className="grid gap-2.5 rounded-xl border border-line bg-surface-2/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="eyebrow">参会评委与自定义角色</span>
          <span className="num rounded bg-surface px-1.5 py-0.5 text-[10.5px] text-muted">
            {roles.length}/8 位
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {EXTRA_ROLES.map((preset) => {
            const active = activeIds.has(preset.id);
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => toggleExtra(preset)}
                className={`rounded-full border px-2 py-0.5 text-[10.5px] transition-colors ${
                  active
                    ? 'border-accent bg-accent-soft text-accent-strong font-medium'
                    : 'border-line bg-surface text-muted hover:border-line-strong hover:text-ink'
                }`}
              >
                {active ? '✓ ' : '+ '}
                {preset.name}
              </button>
            );
          })}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setAdding((v) => !v)}
            disabled={roles.length >= 8 && !adding}
          >
            {adding ? '取消新增' : '+ 自定义角色'}
          </Button>
        </div>
      </div>

      {/* 当前参会角色卡片 */}
      <div className="grid gap-2 sm:grid-cols-2">
        {roles.map((r) => (
          <div
            key={r.id}
            className="flex items-start justify-between gap-2 rounded-lg border border-line bg-surface px-2.5 py-2"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-ink">{r.name}</span>
                <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] text-muted">
                  {r.dimension}
                </span>
                {r.custom ? (
                  <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[9.5px] font-medium text-accent-strong">
                    自定义
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-muted">{r.persona}</p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <label className="flex items-center gap-1 text-[10.5px] text-muted">
                <span>权重</span>
                <select
                  aria-label={`${r.name}权重`}
                  value={r.weight}
                  onChange={(e) => updateWeight(r.id, Number(e.target.value))}
                  className="num rounded border border-line bg-surface-2 px-1 py-0.5 text-[10.5px] text-ink"
                >
                  {[1, 2, 3, 4, 5].map((w) => (
                    <option key={w} value={w}>
                      {w}/5
                    </option>
                  ))}
                </select>
              </label>
              {roles.length > 2 ? (
                <button
                  type="button"
                  onClick={() => removeRole(r.id)}
                  className="text-[10.5px] text-faint hover:text-danger"
                >
                  移除
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>

      {/* 新增自定义角色表单 */}
      {adding ? (
        <div className="grid gap-2 rounded-lg border border-accent/40 bg-surface p-3">
          <div className="grid gap-2 sm:grid-cols-3">
            <Input
              aria-label="自定义角色名称"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="角色名，如：古建保护专家"
              maxLength={24}
            />
            <Input
              aria-label="自定义评审维度"
              value={dimension}
              onChange={(e) => setDimension(e.target.value)}
              placeholder="维度，如：历史风貌保护"
              maxLength={24}
            />
            <label className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface-2/60 px-2.5 text-xs text-muted">
              <span>发言权重</span>
              <select
                aria-label="新角色权重"
                value={weight}
                onChange={(e) => setWeight(Number(e.target.value))}
                className="num bg-transparent font-medium text-ink outline-none"
              >
                {[1, 2, 3, 4, 5].map((w) => (
                  <option key={w} value={w}>
                    {w} / 5
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex gap-2">
            <Input
              aria-label="自定义角色关注点"
              value={persona}
              onChange={(e) => setPersona(e.target.value)}
              placeholder="人设与关注重点，如：严控旧砖墙改动幅度，优先采用可逆钢木轻构介入"
              maxLength={160}
              onKeyDown={(e) => {
                if (e.key === 'Enter') addCustom();
              }}
            />
            <Button size="sm" variant="primary" onClick={addCustom} disabled={!name.trim()}>
              加入评委席
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

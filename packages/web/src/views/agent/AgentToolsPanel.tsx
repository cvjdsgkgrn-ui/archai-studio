import { Pane } from '../../components/AdaptiveLayout.js';
import type { AgentToolsResponse } from '../../lib/types.js';

const TIER_LABEL: Record<string, string> = {
  read: '只读',
  compute: '只算不改',
  'write-data': '写库',
};

const TIER_TONE: Record<string, string> = {
  read: 'bg-surface-2 text-muted',
  compute: 'bg-accent-soft text-ink',
  'write-data': 'bg-warning-soft text-warning',
};

export function AgentToolsPanel({ data }: { data?: AgentToolsResponse }) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Pane
        role="supporting"
        eyebrow="TOOL CONTRACT"
        title="Agent 可调用工具"
        note={`${data?.tools.length ?? 0} 个确定性工具`}
      >
        <ul className="grid max-h-56 gap-1 overflow-auto p-3 sm:grid-cols-2">
          {(data?.tools ?? []).map((t) => (
            <li key={t.name} className="rounded-lg border border-line bg-surface p-2">
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-[11px] font-semibold text-ink">{t.name}</span>
                <span className={`rounded px-1 text-[9.5px] leading-4 ${TIER_TONE[t.tier] ?? ''}`}>
                  {TIER_LABEL[t.tier] ?? t.tier}
                </span>
              </div>
              <p className="mt-0.5 line-clamp-2 text-[10.5px] text-muted">{t.description}</p>
            </li>
          ))}
        </ul>
      </Pane>
      <Pane
        role="supporting"
        eyebrow="BOUNDARIES"
        title="明确排除的能力边界"
        note="保证 Agent 只操作业务产物，不改写算法常量与源码"
      >
        <ul className="divide-y divide-line">
          {(data?.forbidden ?? []).map((f) => (
            <li key={f.what} className="px-3 py-2 text-[11px]">
              <div className="font-medium text-ink">{f.what}</div>
              <div className="text-muted">{f.reason}</div>
            </li>
          ))}
        </ul>
      </Pane>
    </div>
  );
}

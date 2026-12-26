import { Button } from '../../../components/Button.js';
import type { Case } from '../../../lib/types.js';
import { normalizeCaseMeta } from './case-workbench.js';

export interface CaseComparePanelProps {
  cases: Case[];
  syncing: boolean;
  onSyncStrategies: (selected: Case[]) => void;
  onClearCompare: () => void;
}

export function CaseComparePanel({
  cases,
  syncing,
  onSyncStrategies,
  onClearCompare,
}: CaseComparePanelProps) {
  if (cases.length < 2) return null;

  return (
    <div className="grid gap-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="eyebrow">横向对比与策略转译</span>
          <h3 className="text-sm font-semibold text-ink">
            已选 {cases.length} 个案例并排对照
          </h3>
          <p className="text-[11px] text-muted">
            核对体量、流线、立面与可借鉴点，一键沉淀为下游设计策略并写入阶段 2 任务书待办表
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="ghost" onClick={onClearCompare}>
            取消对比
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={syncing}
            onClick={() => onSyncStrategies(cases)}
          >
            {syncing ? '沉淀中…' : '沉淀为下游策略并写入待办'}
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-line">
        <table className="w-full min-w-[620px] border-collapse text-left text-[11.5px]">
          <thead>
            <tr className="border-b border-line bg-surface-2/70 text-ink">
              <th className="w-24 px-3 py-2 font-semibold">对比维度</th>
              {cases.map((c) => (
                <th key={c.id} className="px-3 py-2 font-semibold">
                  {c.title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line/70 text-muted">
            <tr>
              <td className="bg-surface-2/40 px-3 py-2 font-medium text-ink">外形 / 功能</td>
              {cases.map((c) => (
                <td key={c.id} className="px-3 py-2">
                  {c.category_shape || '待定'} · {c.category_function || '待定'}
                </td>
              ))}
            </tr>
            <tr>
              <td className="bg-surface-2/40 px-3 py-2 font-medium text-ink">建筑档案</td>
              {cases.map((c) => {
                const m = normalizeCaseMeta(c.external_meta);
                const info = [m.architect, m.location, m.area, m.year].filter(Boolean).join(' · ');
                return (
                  <td key={c.id} className="px-3 py-2">
                    {info || c.source || '—'}
                  </td>
                );
              })}
            </tr>
            <tr>
              <td className="bg-surface-2/40 px-3 py-2 font-medium text-ink">体量原型</td>
              {cases.map((c) => {
                const m = normalizeCaseMeta(c.external_meta);
                return (
                  <td key={c.id} className="px-3 py-2">
                    {m.massingStrategy || '（点击案例卡「编辑拆解」补充）'}
                  </td>
                );
              })}
            </tr>
            <tr>
              <td className="bg-surface-2/40 px-3 py-2 font-medium text-ink">流线组织</td>
              {cases.map((c) => {
                const m = normalizeCaseMeta(c.external_meta);
                return (
                  <td key={c.id} className="px-3 py-2">
                    {m.circulationStrategy || '—'}
                  </td>
                );
              })}
            </tr>
            <tr>
              <td className="bg-surface-2/40 px-3 py-2 font-medium text-ink">立面材质</td>
              {cases.map((c) => {
                const m = normalizeCaseMeta(c.external_meta);
                return (
                  <td key={c.id} className="px-3 py-2">
                    {m.facadeStrategy || '—'}
                  </td>
                );
              })}
            </tr>
            <tr>
              <td className="bg-surface-2/40 px-3 py-2 font-medium text-ink">本案可借鉴点</td>
              {cases.map((c) => {
                const m = normalizeCaseMeta(c.external_meta);
                return (
                  <td key={c.id} className="px-3 py-2 text-ink">
                    {m.takeaways || c.note || '—'}
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

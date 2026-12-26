import type { Project, Zoning } from '../../../lib/types.js';

interface BriefProgramEntry {
  name: string;
  area: number;
  count?: number;
}

interface DebateDecisionRecord {
  debateId?: number;
  direction?: string;
  chosenOption?: string;
  resolution?: string;
  spacePrinciples?: string[];
  hardConstraints?: string[];
}

interface AreaBudgetPanelProps {
  project: Project | undefined;
  zoning: Zoning | null;
}

function normalizeLabel(s: string): string {
  return s.replace(/[×xX]\d+$/, '').replace(/\s+/g, '').toLowerCase();
}

/**
 * 右侧常驻检视面板：
 * 1. 规划指标速览（占地面积、建筑密度、预估总建面 GFA、预估容积率 FAR vs 上限）
 * 2. 阶段 2 任务书目标面积 vs 阶段 5 实际分区面积逐项对账表
 * 3. 阶段 4 已锁定设计决策单（空间原则 / 硬性红线约束）对照核查
 */
export function AreaBudgetPanel({ project, zoning }: AreaBudgetPanelProps) {
  const siteData = (project?.site_data ?? {}) as Record<string, unknown>;
  const briefSpec = (siteData.brief_spec ?? {}) as Record<string, unknown>;
  const programs: BriefProgramEntry[] = Array.isArray(briefSpec.programs)
    ? (briefSpec.programs as Record<string, unknown>[])
        .map((p) => ({
          name: String(p?.name ?? '').trim(),
          area: Number(p?.area) || 0,
          count: Number(p?.count) || 1,
        }))
        .filter((p) => p.name.length > 0)
    : [];

  const decisions: DebateDecisionRecord[] = Array.isArray(siteData.debateDecisions)
    ? (siteData.debateDecisions as DebateDecisionRecord[]).slice(0, 3)
    : [];

  const farLimit = Number(siteData.far ?? siteData.plotRatio) || 0;

  if (!zoning) {
    return (
      <div className="grid gap-3 rounded-xl border border-line bg-surface-2/60 p-4 text-xs leading-relaxed text-muted">
        <div className="eyebrow text-ink">平面分区工作台</div>
        <p>1. 左侧切换不同布局策略与历史方案，中间画布直接查看或拖拽编辑功能区块。</p>
        <p>2. 选择策略（如中庭串联 / 院落围合 / 沿街带状）或点「对比 3 方案」一次生成多版布局。</p>
        <p>3. 右侧实时核对第 2 阶段任务书目标面积、预估容积率与第 4 阶段锁定决策约束。</p>
      </div>
    );
  }

  const siteArea = Math.max(1, zoning.site_area || zoning.site_w * zoning.site_d || 1);
  const buildingZones = zoning.zones.filter((z) => z.kind !== 'plaza' && z.kind !== 'landscape');
  const footprint = buildingZones.reduce((s, z) => s + z.area, 0);
  const gfa = buildingZones.reduce((s, z) => s + z.area * Math.max(1, z.floors || 1), 0);
  const coveragePct = Math.round((footprint / siteArea) * 1000) / 10;
  const estFar = Math.round((gfa / siteArea) * 100) / 100;
  const farExceeded = farLimit > 0 && estFar > farLimit;

  // 逐项匹配阶段 2 任务书功能与当前分区
  const rows = programs.map((prog) => {
    const key = normalizeLabel(prog.name);
    const matched = zoning.zones.filter((z) => {
      const zKey = normalizeLabel(z.label);
      return zKey === key || zKey.includes(key) || key.includes(zKey);
    });
    const actualGfa = matched.reduce((s, z) => s + z.area * Math.max(1, z.floors || 1), 0);
    const actualFootprint = matched.reduce((s, z) => s + z.area, 0);
    const actual = actualGfa > 0 ? actualGfa : actualFootprint;
    const diff = prog.area > 0 ? Math.round(actual - prog.area) : 0;
    const ratio = prog.area > 0 ? actual / prog.area : 1;
    const status: 'missing' | 'ok' | 'over' | 'under' =
      matched.length === 0
        ? 'missing'
        : ratio > 1.2
          ? 'over'
          : ratio < 0.8
            ? 'under'
            : 'ok';
    return {
      name: prog.name,
      target: Math.round(prog.area),
      actual: Math.round(actual),
      diff,
      status,
    };
  });

  const targetTotal = Math.round(programs.reduce((s, p) => s + p.area, 0));

  return (
    <div className="grid gap-3">
      {/* 规划指标速览 */}
      <div className="grid gap-2.5 rounded-xl border border-line bg-surface p-3.5 shadow-card">
        <div className="flex items-center justify-between">
          <span className="eyebrow">规划指标估算</span>
          <span className="text-[10px] text-faint">几何估算 · 非规范判定</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-line bg-surface-2/50 px-2.5 py-2">
            <div className="text-[10px] text-muted">建筑占地</div>
            <div className="num mt-0.5 text-sm font-semibold text-ink">
              {Math.round(footprint)} <span className="text-[10px] font-normal text-muted">㎡</span>
            </div>
            <div className="num text-[10px] text-faint">密度 {coveragePct}%</div>
          </div>
          <div
            className={`rounded-lg border px-2.5 py-2 ${
              farExceeded
                ? 'border-danger/40 bg-danger-soft/40'
                : 'border-line bg-surface-2/50'
            }`}
          >
            <div className="text-[10px] text-muted">预估总建面 / FAR</div>
            <div className="num mt-0.5 text-sm font-semibold text-ink">
              {Math.round(gfa)} <span className="text-[10px] font-normal text-muted">㎡</span>
            </div>
            <div className={`num text-[10px] ${farExceeded ? 'font-medium text-danger' : 'text-faint'}`}>
              FAR {estFar}
              {farLimit > 0 ? ` / 上限 ${farLimit}` : ''}
            </div>
          </div>
        </div>
      </div>

      {/* 阶段 2 任务书面积对账 */}
      <div className="grid gap-2 rounded-xl border border-line bg-surface p-3.5 shadow-card">
        <div className="flex items-center justify-between gap-2">
          <span className="eyebrow">任务书面积对账</span>
          {targetTotal > 0 ? (
            <span className="num text-[10.5px] text-muted">
              目标 {targetTotal} ㎡
            </span>
          ) : null}
        </div>

        {rows.length === 0 ? (
          <p className="rounded-lg bg-surface-2/50 px-2.5 py-2 text-[11px] leading-relaxed text-muted">
            第 2 阶段暂未录入结构化功能面积清单；可在「任务书」补充房间与面积后自动对账。
          </p>
        ) : (
          <div className="grid gap-1.5">
            {rows.map((r) => (
              <div
                key={r.name}
                className="flex items-center justify-between gap-2 rounded-lg border border-line/80 bg-surface-2/35 px-2.5 py-1.5 text-[11px]"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-ink">{r.name}</div>
                  <div className="num text-[10px] text-faint">
                    目标 {r.target > 0 ? `${r.target}㎡` : '—'} · 现 {r.actual}㎡
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                    r.status === 'ok'
                      ? 'bg-success-soft text-success'
                      : r.status === 'missing'
                        ? 'bg-danger-soft text-danger'
                        : 'bg-warning-soft text-warning'
                  }`}
                >
                  {r.status === 'missing'
                    ? '未落位'
                    : r.status === 'ok'
                      ? '达标'
                      : `${r.diff > 0 ? '+' : ''}${r.diff}㎡`}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 阶段 4 已锁定设计决策单核查 */}
      {decisions.length > 0 ? (
        <div className="grid gap-2 rounded-xl border border-accent/35 bg-accent-soft/30 p-3.5 shadow-card">
          <div className="flex items-center justify-between gap-2">
            <span className="eyebrow text-accent-strong">第 4 阶段决策约束</span>
            <span className="num text-[10px] text-muted">{decisions.length} 份已锁</span>
          </div>
          <div className="grid gap-2">
            {decisions.map((dec, idx) => (
              <div
                key={dec.debateId ?? idx}
                className="grid gap-1 rounded-lg border border-accent/20 bg-surface/80 px-2.5 py-2 text-[11px]"
              >
                <div className="font-medium text-ink">
                  {dec.direction || '已锁定决策'}
                  {dec.chosenOption ? (
                    <span className="ml-1.5 rounded bg-accent-soft px-1 py-0.5 text-[9.5px] text-accent-strong">
                      {dec.chosenOption === 'hybrid' ? '折中融合' : `方案 ${dec.chosenOption}`}
                    </span>
                  ) : null}
                </div>
                {dec.resolution ? (
                  <p className="line-clamp-2 text-[10.5px] leading-relaxed text-muted">
                    {dec.resolution}
                  </p>
                ) : null}
                {(dec.spacePrinciples?.length ?? 0) > 0 ? (
                  <div className="text-[10.5px] text-ink/85">
                    <span className="text-faint">原则：</span>
                    {dec.spacePrinciples!.join('；')}
                  </div>
                ) : null}
                {(dec.hardConstraints?.length ?? 0) > 0 ? (
                  <div className="text-[10.5px] text-warning">
                    <span className="text-faint">红线：</span>
                    {dec.hardConstraints!.join('；')}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

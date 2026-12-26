import type { AgentStep } from '../../lib/types.js';

interface ArtifactCardData {
  key: string;
  stage?: string;
  eyebrow: string;
  title: string;
  badge?: { label: string; tone: 'ok' | 'warn' | 'muted' };
  metrics: { label: string; value: string }[];
  bars?: { label: string; score: number; max: number }[];
}

function asObj(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/** 从 Agent 成功执行的工具轨迹中提炼专业建筑指标卡片，只展示工具实测返回的数字。 */
export function extractArtifactCards(steps: AgentStep[]): ArtifactCardData[] {
  const map = new Map<string, ArtifactCardData>();

  for (const step of steps) {
    if (!step.ok || step.blocked) continue;
    const obj = asObj(step.result);
    if (!obj) continue;

    // 1. 场地红线
    if (step.tool === 'get_site' || ('area' in obj && 'vertices' in obj)) {
      const area = num(obj.area);
      const vertices = num(obj.vertices);
      if (area !== null || vertices !== null) {
        const metrics: { label: string; value: string }[] = [];
        if (area !== null) metrics.push({ label: '净用地', value: `${round1(area)} ㎡` });
        if (vertices !== null) metrics.push({ label: '红线顶点', value: `${vertices} 点` });
        const holes = Array.isArray(obj.holes) ? obj.holes.length : num(obj.holeCount);
        if (holes !== null && holes > 0) metrics.push({ label: '内洞', value: `${holes} 处` });
        map.set('site', {
          key: 'site',
          stage: 'site',
          eyebrow: 'SITE · 红线核验',
          title: '场地指标',
          badge: { label: '已读取', tone: 'muted' },
          metrics,
        });
      }
      continue;
    }

    // 2. 平面分区
    if (
      step.tool === 'compute_zoning' ||
      step.tool === 'save_zoning' ||
      'zoningId' in obj ||
      Array.isArray(obj.zones)
    ) {
      const zones = Array.isArray(obj.zones) ? obj.zones : [];
      const count = zones.length || num(obj.zoneCount) || num(obj.zone_count) || num(obj.zones) || 0;
      const footprint = zones.reduce((sum, z) => {
        const zObj = asObj(z);
        return sum + (num(zObj?.area) ?? 0);
      }, 0);
      const siteArea = num(obj.siteArea) ?? num(obj.site_area) ?? num(asObj(obj.site)?.area);
      const saved = obj.saved === true || 'zoningId' in obj || step.tool === 'save_zoning';
      const metrics: { label: string; value: string }[] = [{ label: '分区数', value: `${count} 块` }];
      if (footprint > 0) metrics.push({ label: '占地合计', value: `${round1(footprint)} ㎡` });
      if (siteArea && siteArea > 0 && footprint > 0) {
        metrics.push({ label: '覆盖率', value: `${round1((footprint / siteArea) * 100)}%` });
      }
      map.set('zoning', {
        key: 'zoning',
        stage: 'zoning',
        eyebrow: 'ZONING · 平面分区',
        title: typeof obj.name === 'string' && obj.name ? obj.name : '功能分区结果',
        badge: saved ? { label: '已落库', tone: 'ok' } : { label: '预演', tone: 'muted' },
        metrics,
      });
      continue;
    }

    // 3. 三维体块
    if (
      step.tool === 'compute_massing' ||
      step.tool === 'save_massing' ||
      step.tool === 'save_massing_form' ||
      'massingId' in obj ||
      Array.isArray(obj.blocks)
    ) {
      const blocks = Array.isArray(obj.blocks) ? obj.blocks : [];
      const summary = asObj(obj.summary);
      const blockCount =
        num(summary?.blocks) ??
        num(obj.blocks) ??
        num(obj.blockCount) ??
        num(obj.block_count) ??
        (blocks.length > 0 ? blocks.length : null);
      const gfa =
        num(summary?.gfa) ??
        num(obj.totalFloorArea) ??
        num(obj.total_floor_area) ??
        num(obj.gfa);
      const maxH =
        num(summary?.maxHeight) ??
        num(obj.maxHeight) ??
        num(obj.max_height) ??
        (blocks.length
          ? Math.max(...blocks.map((b) => num(asObj(b)?.mH) ?? 0))
          : null);
      const far = num(summary?.far) ?? num(obj.far);
      const saved =
        obj.saved === true ||
        'massingId' in obj ||
        step.tool === 'save_massing' ||
        step.tool === 'save_massing_form';

      const metrics: { label: string; value: string }[] = [];
      if (blockCount !== null && blockCount > 0) {
        metrics.push({ label: '体块', value: `${blockCount} 块` });
      }
      const updatedBlocks = num(obj.updatedBlocks);
      if (step.tool === 'save_massing_form' && updatedBlocks !== null && updatedBlocks > 0) {
        metrics.push({ label: '已调体块', value: `${updatedBlocks} 块` });
      }
      if (gfa !== null) metrics.push({ label: 'GFA', value: `${Math.round(gfa)} ㎡` });
      if (maxH !== null && maxH > 0) metrics.push({ label: '最高', value: `${round1(maxH)} m` });
      if (far !== null) metrics.push({ label: 'FAR', value: `${round2(far)}` });
      if (step.tool === 'save_massing_form' && blocks.length > 0) {
        const roofCount = blocks.filter((b) => {
          const roof = asObj(asObj(b)?.roof);
          return roof && typeof roof.type === 'string' && roof.type !== 'flat';
        }).length;
        const rotCount = blocks.filter((b) => Math.abs(num(asObj(b)?.rotDeg) ?? 0) >= 0.01).length;
        const setbackCount = blocks.filter((b) => asObj(b)?.hasSetback === true).length;
        const formTags = [
          roofCount > 0 ? `坡屋顶×${roofCount}` : '',
          rotCount > 0 ? `旋转×${rotCount}` : '',
          setbackCount > 0 ? `退台×${setbackCount}` : '',
        ].filter(Boolean);
        if (formTags.length > 0) {
          metrics.push({ label: '形态特征', value: formTags.join(' · ') });
        }
      }
      if (metrics.length === 0) {
        metrics.push({ label: '体块', value: '0 块' });
      }

      map.set('massing', {
        key: 'massing',
        stage: 'massing',
        eyebrow: step.tool === 'save_massing_form' ? 'MASSING · 形态精调' : 'MASSING · 三维体块',
        title:
          typeof obj.name === 'string' && obj.name
            ? obj.name
            : step.tool === 'save_massing_form'
              ? '体块形态已更新'
              : '米制体块结果',
        badge: saved ? { label: '已落库', tone: 'ok' } : { label: '预演', tone: 'muted' },
        metrics,
      });
      continue;
    }

    // 4. 红线与指标校核
    if (step.tool === 'check_constraints') {
      const violations = Array.isArray(obj.violations) ? obj.violations.length : 0;
      const warnings = Array.isArray(obj.warnings) ? obj.warnings.length : 0;
      const conflicts = Array.isArray(obj.conflicts) ? obj.conflicts.length : 0;
      const outside =
        num(obj.movedOut) ??
        num(obj.outsideCount) ??
        (Array.isArray(obj.blocksOutOfBounds) ? obj.blocksOutOfBounds.length : 0);
      const totalIssues = violations + warnings + conflicts + outside;
      const failedFlag = obj.ok === false && totalIssues === 0;
      const effectiveIssues = failedFlag ? 1 : totalIssues;
      const metrics: { label: string; value: string }[] = [
        { label: '异常项', value: `${effectiveIssues} 处` },
      ];
      if (outside > 0) metrics.push({ label: '越界体块', value: `${outside} 块` });
      const far = num(obj.far);
      const cov = num(obj.coverage);
      if (far !== null) metrics.push({ label: 'FAR', value: `${round2(far)}` });
      if (cov !== null) metrics.push({ label: '覆盖率', value: `${round1(cov * 100)}%` });

      map.set('constraints', {
        key: 'constraints',
        stage: 'massing',
        eyebrow: 'CHECK · 合规与红线',
        title: effectiveIssues === 0 ? '红线与指标校核通过' : `发现 ${effectiveIssues} 处风险`,
        badge:
          effectiveIssues === 0
            ? { label: '通过', tone: 'ok' }
            : { label: `${effectiveIssues} 告警`, tone: 'warn' },
        metrics,
      });
      continue;
    }

    // 5. 日照影长核算
    if ('shadowLength' in obj) {
      const shadowLength = num(obj.shadowLength);
      if (shadowLength !== null) {
        const metrics: { label: string; value: string }[] = [
          { label: '影长', value: `${round1(shadowLength)} m` },
        ];
        const ratio = num(obj.ratio) ?? num(obj.spacingRatio) ?? num(obj.shadowFactor);
        const altitude = num(obj.altitude) ?? num(obj.solarAltitude);
        if (ratio !== null) metrics.push({ label: '日照系数', value: `${round2(ratio)}` });
        if (altitude !== null) metrics.push({ label: '高度角', value: `${round1(altitude)}°` });
        map.set('solar', {
          key: 'solar',
          stage: 'massing',
          eyebrow: 'SOLAR · 日照核算',
          title: '冬至日照影长',
          badge: { label: '确定性计算', tone: 'muted' },
          metrics,
        });
      }
      continue;
    }

    // 6. 六维风格评估
    if (
      step.tool === 'compute_style' ||
      step.tool === 'save_style' ||
      ('leading' in obj && Array.isArray(obj.dims))
    ) {
      const leading = Array.isArray(obj.leading)
        ? obj.leading.filter((x): x is string => typeof x === 'string')
        : [];
      const dims = Array.isArray(obj.dims)
        ? obj.dims
            .map((d) => {
              const dObj = asObj(d);
              const label = typeof dObj?.label === 'string' ? dObj.label : '';
              const score = num(dObj?.score) ?? 0;
              return { label, score };
            })
            .filter((d) => d.label)
        : [];
      const maxScore = Math.max(...dims.map((d) => d.score), 1);
      const topBars = [...dims]
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
        .map((d) => ({ label: d.label, score: d.score, max: maxScore }));
      const saved = obj.saved === true || 'styleId' in obj || step.tool === 'save_style';

      map.set('style', {
        key: 'style',
        stage: 'style',
        eyebrow: 'STYLE · 风格谱系',
        title: leading.length ? leading.join(' · ') : '中性风格倾向',
        badge: saved
          ? { label: '已落库', tone: 'ok' }
          : { label: `${dims.length} 维评分`, tone: 'muted' },
        metrics: [],
        bars: topBars,
      });
      continue;
    }

    // 7. 人机辩论
    if (step.tool === 'get_debate' || step.tool === 'save_debate' || 'debateId' in obj) {
      const debateId = num(obj.debateId);
      if (debateId !== null) {
        const rounds = num(obj.rounds);
        const confidence = num(obj.confidence);
        const saved = obj.saved === true || step.tool === 'save_debate';
        const direction = typeof obj.direction === 'string' && obj.direction.trim()
          ? obj.direction.trim()
          : `人机辩论 #${debateId}`;
        const metrics: { label: string; value: string }[] = [];
        if (rounds !== null) metrics.push({ label: '交锋维度', value: `${rounds} 维` });
        if (confidence !== null && confidence > 0) {
          metrics.push({ label: '置信度', value: `${Math.round(confidence * 100)}%` });
        }
        if (typeof obj.model === 'string' && obj.model) {
          metrics.push({ label: '来源', value: obj.model === 'offline' ? '离线模板' : obj.model });
        }
        map.set('debate', {
          key: 'debate',
          stage: 'debate',
          eyebrow: 'DEBATE · 人机辩论',
          title: direction,
          badge: saved ? { label: '已落库', tone: 'ok' } : { label: '已读取', tone: 'muted' },
          metrics,
        });
      }
      continue;
    }

    // 8. 深化回校复核
    if (
      step.tool === 'save_deepen_check' ||
      ('summary' in obj && Array.isArray(obj.rows) && Array.isArray(obj.unanswered))
    ) {
      if (obj.ok === false) continue;
      const summary = asObj(obj.summary);
      const total = num(summary?.total);
      const pass = num(summary?.pass);
      const fail = num(summary?.fail);
      const unansweredCount =
        num(summary?.unanswered) ?? (Array.isArray(obj.unanswered) ? obj.unanswered.length : null);
      if (total !== null && pass !== null && fail !== null) {
        const metrics: { label: string; value: string }[] = [
          { label: '通过', value: `${pass}/${total}` },
          { label: '未过', value: `${fail} 项` },
        ];
        if (unansweredCount !== null) {
          metrics.push({ label: '未实测', value: `${unansweredCount} 项` });
        }
        const badge: { label: string; tone: 'ok' | 'warn' | 'muted' } =
          fail > 0
            ? { label: `${fail} 项未过`, tone: 'warn' }
            : total > 0
              ? { label: '全部通过', tone: 'ok' }
              : { label: '待补实测', tone: 'muted' };
        map.set('deepen-check', {
          key: 'deepen-check',
          stage: 'deepen',
          eyebrow: 'DEEPEN · 回校复核',
          title: fail > 0 ? `回校发现 ${fail} 项偏差` : total > 0 ? '回校实测复核通过' : '尚未提交有效实测',
          badge,
          metrics,
        });
      }
      continue;
    }

    // 9. 深化指令与回校清单
    if (step.tool === 'get_deepen' || 'checklistCount' in obj) {
      if (obj.ok === false) continue;
      const totalComponents = num(obj.totalComponents);
      const checklistCount = num(obj.checklistCount);
      const floors = num(obj.floors);
      const blocksCount = num(obj.blocks);
      const metrics: { label: string; value: string }[] = [];
      if (blocksCount !== null) metrics.push({ label: '体块', value: `${blocksCount} 栋` });
      if (floors !== null) metrics.push({ label: '楼层', value: `${floors} 层` });
      if (totalComponents !== null) metrics.push({ label: '构件', value: `${totalComponents} 个` });
      if (checklistCount !== null) metrics.push({ label: '回校项', value: `${checklistCount} 条` });
      if (metrics.length > 0) {
        map.set('deepen', {
          key: 'deepen',
          stage: 'deepen',
          eyebrow: 'DEEPEN · 深化交付',
          title: '深化作业单与回校清单',
          badge: { label: '已就绪', tone: 'ok' },
          metrics,
        });
      }
    }
  }

  return Array.from(map.values());
}

export function AgentArtifactCards({
  steps,
  canOpenStage,
  onOpenStage,
}: {
  steps: AgentStep[];
  canOpenStage: boolean;
  onOpenStage: (stageKey: string) => void;
}) {
  const cards = extractArtifactCards(steps);
  if (!cards.length) return null;

  return (
    <div
      aria-label="本轮建筑指标卡片"
      className="mt-3 grid items-stretch gap-2 sm:grid-cols-2"
    >
      {cards.map((card) => {
        const badgeCls =
          card.badge?.tone === 'ok'
            ? 'bg-success-soft text-success'
            : card.badge?.tone === 'warn'
              ? 'bg-warning-soft text-warning'
              : 'bg-surface-2 text-muted';
        const clickable = canOpenStage && Boolean(card.stage);

        return (
          <div
            key={card.key}
            className="flex h-full flex-col justify-between rounded-xl border border-line bg-surface-2/55 p-3"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[9.5px] font-semibold tracking-wider text-faint">
                  {card.eyebrow}
                </span>
                {card.badge ? (
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${badgeCls}`}>
                    {card.badge.label}
                  </span>
                ) : null}
              </div>
              <div className="mt-1 truncate text-[12.5px] font-semibold text-ink">{card.title}</div>

              {card.metrics.length > 0 ? (
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5">
                  {card.metrics.map((m) => (
                    <div key={m.label} className="min-w-0">
                      <dt className="text-[10px] text-faint">{m.label}</dt>
                      <dd className="num truncate text-[12.5px] font-semibold text-ink">
                        {m.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : null}

              {card.bars && card.bars.length > 0 ? (
                <div className="mt-2 grid gap-1">
                  {card.bars.map((b) => (
                    <div key={b.label} className="flex items-center gap-2 text-[11px]">
                      <span className="w-14 shrink-0 truncate text-muted">{b.label}</span>
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${Math.round((b.score / b.max) * 100)}%` }}
                        />
                      </div>
                      <span className="num w-6 shrink-0 text-right text-[10.5px] text-muted">
                        {b.score}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            {clickable && card.stage ? (
              <div className="mt-2.5 flex justify-end border-t border-line/70 pt-1.5">
                <button
                  type="button"
                  onClick={() => onOpenStage(card.stage!)}
                  className="text-[11px] font-medium text-accent hover:underline"
                >
                  展开精调 ↗
                </button>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

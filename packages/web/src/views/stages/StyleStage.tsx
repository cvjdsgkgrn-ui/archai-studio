import { Pane, SinglePaneLayout } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { Empty } from '../../components/Card.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { useWorkspaceUi } from '../../components/Notifications.js';
import { openAgentDrawerWithPrompt } from '../../lib/agent-stage-prompts.js';
import type { FacadeMaterialSpec } from '../../lib/facade-elevation.js';
import {
  useCreateStyle,
  useDeleteStyle,
  useMassings,
  useProject,
  useStyles,
  useUpdateProject,
} from '../../lib/queries.js';
import { FacadeElevationStudio } from './style/FacadeElevationStudio.js';

interface StyleDimItem {
  label: string;
  score: number;
  hits?: string[];
}

/** 建筑线稿风六维雷达图（纯 SVG，复用主题语义色，零外部依赖）。 */
function StyleRadar({ dims }: { dims: StyleDimItem[] }) {
  if (dims.length < 3) return null;
  const cx = 120;
  const cy = 112;
  const radius = 74;
  const maxScore = Math.max(...dims.map((d) => d.score), 1);
  const count = dims.length;

  const pointAt = (index: number, ratio: number) => {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / count;
    return {
      x: cx + Math.cos(angle) * radius * ratio,
      y: cy + Math.sin(angle) * radius * ratio,
    };
  };

  const ringPolygons = [0.33, 0.66, 1].map((r) =>
    dims
      .map((_, i) => {
        const p = pointAt(i, r);
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      })
      .join(' '),
  );

  const dataPoints = dims.map((d, i) => pointAt(i, Math.max(0.08, d.score / maxScore)));
  const dataPolygon = dataPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-line bg-surface-2/45 p-3">
      <svg
        viewBox="0 0 240 224"
        className="h-52 w-full max-w-[240px] text-accent"
        role="img"
        aria-label="风格维度雷达图"
      >
        {ringPolygons.map((pts, i) => (
          <polygon
            key={i}
            points={pts}
            fill="none"
            stroke="currentColor"
            strokeOpacity={i === 2 ? 0.24 : 0.12}
            strokeWidth={1}
          />
        ))}
        {dims.map((_, i) => {
          const outer = pointAt(i, 1);
          return (
            <line
              key={i}
              x1={cx}
              y1={cy}
              x2={outer.x}
              y2={outer.y}
              stroke="currentColor"
              strokeOpacity={0.14}
              strokeWidth={1}
            />
          );
        })}
        <polygon
          points={dataPolygon}
          fill="currentColor"
          fillOpacity={0.14}
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinejoin="round"
        />
        {dataPoints.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={3} fill="currentColor" />
        ))}
        {dims.map((d, i) => {
          const labelPt = pointAt(i, 1.24);
          return (
            <text
              key={d.label}
              x={labelPt.x}
              y={labelPt.y}
              textAnchor="middle"
              dominantBaseline="middle"
              className="fill-muted text-[9.5px] font-medium"
            >
              {d.label}
            </text>
          );
        })}
      </svg>
      <span className="eyebrow mt-1">六维语义分布</span>
    </div>
  );
}

/** 风格评估：分数只是提示，用来确认主调；支持一键交给 Agent 转译立面与材质控制项。 */
export function StyleStage({ projectId }: { projectId: number }) {
  const { notify } = useWorkspaceUi();
  const project = useProject(projectId);
  const massings = useMassings(projectId);
  const updateProject = useUpdateProject();
  const styles = useStyles(projectId);
  const create = useCreateStyle(projectId);
  const remove = useDeleteStyle(projectId);
  const { askConfirm, dialog } = useConfirmDialog();

  const latestMassing = massings.data?.[0] ?? null;
  const latestStyle = styles.data?.[0] ?? null;

  const handleSaveFacadeSpec = async (facadeSpec: FacadeMaterialSpec) => {
    const nextSiteData = {
      ...(project.data?.site_data ?? {}),
      facadeSpec,
    };
    await updateProject.mutateAsync({ id: projectId, patch: { site_data: nextSiteData } });
    notify({ tone: 'ok', title: '已保存立面与材质方案' });
  };

  const askAgentEvaluate = () => {
    openAgentDrawerWithPrompt(
      '结合当前任务书与已录案例执行一次六维风格评估，解释主导风格倾向，并给出立面比例、主材与细部控制建议',
      { autoRun: true },
    );
  };

  return (
    <SinglePaneLayout>
      <Pane
        role="toolbar"
        eyebrow="阶段 07 · 风格谱系"
        title="评估风格倾向"
        note="按任务书与案例关键词做确定性六维打分，帮助收敛立面与材质主调"
        actions={
          <Button size="sm" variant="secondary" onClick={askAgentEvaluate}>
            让 Agent 深度评估
          </Button>
        }
        bodyClassName="grid gap-3 p-4"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="primary"
            size="sm"
            onClick={() =>
              create.mutate(
                {},
                {
                  onSuccess: () => notify({ tone: 'ok', title: '已完成六维风格评估' }),
                },
              )
            }
            disabled={create.isPending}
          >
            {create.isPending ? '评估中…' : '评估一次'}
          </Button>
          <span className="text-xs text-faint">同一份任务书与案例库每次规则打分结果一致。</span>
        </div>
        {create.error ? <ErrorNote error={create.error} /> : null}
      </Pane>

      {updateProject.error ? <ErrorNote error={updateProject.error} /> : null}

      <FacadeElevationStudio
        project={project.data}
        latestMassing={latestMassing}
        latestStyle={latestStyle}
        saving={updateProject.isPending}
        onSaveFacadeSpec={handleSaveFacadeSpec}
      />

      {styles.isPending ? (
        <p className="py-8 text-center text-sm text-faint">读取中…</p>
      ) : styles.error ? (
        <ErrorNote error={styles.error} />
      ) : styles.data.length === 0 ? (
        <Pane role="primary" bodyClassName="grid gap-3 p-6">
          <Empty>还没有评估。</Empty>
          <p className="mx-auto max-w-md text-center text-xs leading-relaxed text-muted">
            点击上方「评估一次」生成六维语义谱系与关键词依据，或交给 Agent 直接推导出立面材质与开窗控制项。
          </p>
          <div className="flex justify-center pt-1">
            <Button size="sm" variant="secondary" onClick={askAgentEvaluate}>
              让 Agent 执行风格评估
            </Button>
          </div>
        </Pane>
      ) : (
        styles.data.map((s) => {
          const maxScore = Math.max(...s.dims.map((x) => x.score), 1);
          const leadingSet = new Set(s.leading);
          const showRadar = s.dims.length >= 3;
          const askAgentTranslate = () => {
            const leadingText = s.leading.join('、') || '中性';
            openAgentDrawerWithPrompt(
              `当前主导风格倾向为「${leadingText}」（建议：${s.suggestion || '待深化'}）。请结合当前三维体块比例，输出一套可直接执行的立面分格、主材搭配、窗墙比与细部控制要点`,
              { autoRun: true },
            );
          };

          return (
            <Pane
              key={s.id}
              role="primary"
              eyebrow="风格谱系报告"
              title={`倾向：${s.leading.join('、') || '中性'}`}
              note={`${s.mode === 'ai' ? 'AI 评分' : '规则评分'} · ${new Date(s.created_at).toLocaleString('zh-CN')}`}
              actions={
                <>
                  <Button size="sm" variant="secondary" onClick={askAgentTranslate}>
                    生成立面与材质控制项 →
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    title="复制评估"
                    onClick={async () => {
                      const lines = [
                        `风格倾向：${s.leading.join('，') || '中性'}（${s.mode} 评分）`,
                        ...s.dims.map(
                          (d) =>
                            `${d.label} ${d.score} 分${d.hits && d.hits.length > 0 ? `：${d.hits.slice(0, 3).join('，')}` : ''}`,
                        ),
                        '',
                        `深化建议：${s.suggestion || '（没有建议）'}`,
                      ];
                      try {
                        await navigator.clipboard.writeText(lines.join('\n'));
                        notify({ tone: 'ok', title: '已复制风格评估' });
                      } catch {
                        // 剪贴板不可用（无权限或非安全上下文）时静默失败
                      }
                    }}
                  >
                    复制
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={async () => {
                      const ok = await askConfirm({
                        title: '删除风格评估',
                        message: '删除这条评估？',
                        confirmLabel: '删除',
                      });
                      if (ok) {
                        remove.mutate(s.id, {
                          onSuccess: () => notify({ tone: 'ok', title: '已删除风格评估' }),
                        });
                      }
                    }}
                  >
                    删除
                  </Button>
                </>
              }
              bodyClassName="grid gap-4 p-4"
            >
              <div className={showRadar ? 'grid items-stretch gap-4 md:grid-cols-[240px_1fr]' : 'grid gap-3'}>
                {showRadar ? <StyleRadar dims={s.dims} /> : null}
                <div className="grid content-center gap-2.5 rounded-xl border border-line bg-surface-2/35 p-3.5">
                  {s.dims.map((d) => {
                    const isLeading = leadingSet.has(d.label);
                    const pct = Math.round((d.score / maxScore) * 100);
                    return (
                      <div key={d.label} className="grid gap-1">
                        <div className="flex items-center gap-2.5 text-xs">
                          <span
                            className={`w-20 shrink-0 truncate ${isLeading ? 'font-semibold text-ink' : 'text-muted'}`}
                          >
                            {d.label}
                          </span>
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface">
                            <div
                              className={`h-full rounded-full transition-[width] duration-300 ${isLeading ? 'bg-accent' : 'bg-line-strong'}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span
                            className={`num w-8 shrink-0 text-right ${isLeading ? 'font-semibold text-ink' : 'text-muted'}`}
                          >
                            {d.score}
                          </span>
                        </div>
                        {d.hits && d.hits.length > 0 ? (
                          <div className="flex flex-wrap gap-1 pl-[90px]">
                            {d.hits.slice(0, 4).map((hit) => (
                              <span
                                key={hit}
                                className="rounded border border-line/80 bg-surface px-1.5 py-0.5 text-[10px] text-faint"
                              >
                                {hit}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-line-strong bg-surface-2/65 px-4 py-3">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="eyebrow">深化建议 · 立面与材质转译</span>
                  <span className="text-[10.5px] text-faint">点击右上角按钮可直接交由 Agent 深化</span>
                </div>
                <p className="text-xs leading-relaxed text-ink">{s.suggestion || '（没有建议）'}</p>
              </div>
            </Pane>
          );
        })
      )}
      {remove.error ? <ErrorNote error={remove.error} /> : null}
      {dialog}
    </SinglePaneLayout>
  );
}

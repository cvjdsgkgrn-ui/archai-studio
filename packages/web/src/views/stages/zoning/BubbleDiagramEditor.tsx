import { useEffect, useMemo, useRef, useState } from 'react';
import { Pane } from '../../../components/AdaptiveLayout.js';
import { Button } from '../../../components/Button.js';
import { Input } from '../../../components/Field.js';
import {
  BUBBLE_KIND_LABELS,
  BUBBLE_PALETTE,
  BUBBLE_RELATION_META,
  bubbleVisualRadius,
  relaxBubbleTopology,
  seedBubblesFromContext,
  solveBubblesToZones,
  type BubbleDiagramState,
  type BubbleEdge,
  type BubbleKind,
  type BubbleNode,
  type BubbleRelation,
} from '../../../lib/bubble-diagram.js';
import type { Project, Zone, Zoning } from '../../../lib/types.js';

export interface BubbleDiagramEditorProps {
  project: Project | undefined;
  activeZoning: Zoning | null;
  siteW: number;
  siteD: number;
  siteArea: number;
  siteBoundary?: { x: number; y: number }[];
  generating: boolean;
  onGenerateFromBubbles: (payload: {
    zones: Zone[];
    programBindings: Record<string, string[]>;
    analysis: string;
    bubbleDiagram: BubbleDiagramState;
  }) => void;
}

export function BubbleDiagramEditor({
  project,
  activeZoning,
  siteW,
  siteD,
  siteArea,
  siteBoundary,
  generating,
  onGenerateFromBubbles,
}: BubbleDiagramEditorProps) {
  const initial = useMemo(
    () => seedBubblesFromContext(project, activeZoning),
    [project?.id],
  );

  const [nodes, setNodes] = useState<BubbleNode[]>(initial.nodes);
  const [edges, setEdges] = useState<BubbleEdge[]>(initial.edges);
  const [selectedId, setSelectedId] = useState<string | null>(initial.nodes[0]?.id ?? null);
  const hydratedKeyRef = useRef(`${project?.id ?? 0}:${activeZoning?.id ?? 0}`);

  // 异步项目/分区数据到达时水合已保存的泡泡图或任务书清单，避免首帧空数据锁死
  useEffect(() => {
    const nextKey = `${project?.id ?? 0}:${activeZoning?.id ?? 0}`;
    if (nextKey === hydratedKeyRef.current) return;
    const seeded = seedBubblesFromContext(project, activeZoning);
    setNodes(seeded.nodes);
    setEdges(seeded.edges);
    setSelectedId(seeded.nodes[0]?.id ?? null);
    hydratedKeyRef.current = nextKey;
  }, [project, activeZoning]);

  // 交互模式：拖拽排布 vs 点击两个泡泡连线
  const [mode, setMode] = useState<'drag' | 'link'>('drag');
  const [solveMode, setSolveMode] = useState<'organic' | 'packed'>('organic');
  const [activeRelation, setActiveRelation] = useState<BubbleRelation>('strong');
  const [linkFromId, setLinkFromId] = useState<string | null>(null);

  // 添加泡泡快捷表单
  const [newLabel, setNewLabel] = useState('');
  const [newArea, setNewArea] = useState('');
  const [newKind, setNewKind] = useState<BubbleKind>('volume');
  const [newFloors, setNewFloors] = useState('2');

  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef<{ id: string; dx: number; dy: number } | null>(null);

  const selectedNode = nodes.find((n) => n.id === selectedId) ?? null;

  const clientToSvgCoord = (clientX: number, clientY: number) => {
    const el = svgRef.current;
    if (!el) return { x: 50, y: 50 };
    const rect = el.getBoundingClientRect();
    const x = ((clientX - rect.left) / Math.max(1, rect.width)) * 100;
    const y = ((clientY - rect.top) / Math.max(1, rect.height)) * 100;
    return {
      x: Math.round(Math.min(93, Math.max(7, x)) * 10) / 10,
      y: Math.round(Math.min(93, Math.max(7, y)) * 10) / 10,
    };
  };

  const handleAddBubble = () => {
    const label = newLabel.trim();
    if (!label) return;
    const parsedArea = Number(newArea);
    const area = newArea.trim() !== '' && Number.isFinite(parsedArea) && parsedArea > 0
      ? Math.round(parsedArea)
      : null;
    const floors =
      newKind === 'plaza'
        ? 0
        : Math.max(1, Math.min(20, Math.round(Number(newFloors) || 2)));
    const idx = nodes.length;
    const angle = (idx * 2.39996) % (Math.PI * 2);
    const node: BubbleNode = {
      id: `b_${Date.now().toString(36)}_${idx + 1}`,
      label: label.slice(0, 24),
      area,
      kind: newKind,
      floors,
      x: Math.round((50 + Math.cos(angle) * 20) * 10) / 10,
      y: Math.round((50 + Math.sin(angle) * 18) * 10) / 10,
      color: BUBBLE_PALETTE[idx % BUBBLE_PALETTE.length]!,
    };
    setNodes((prev) => [...prev, node]);
    setSelectedId(node.id);
    setNewLabel('');
    setNewArea('');
  };

  const handleImportFromBrief = () => {
    const seeded = seedBubblesFromContext(project, null);
    setNodes(seeded.nodes);
    setEdges(seeded.edges);
    setSelectedId(seeded.nodes[0]?.id ?? null);
    setLinkFromId(null);
  };

  const handleBubbleClick = (node: BubbleNode) => {
    setSelectedId(node.id);
    if (mode !== 'link') return;
    if (!linkFromId) {
      setLinkFromId(node.id);
      return;
    }
    if (linkFromId === node.id) {
      setLinkFromId(null);
      return;
    }
    setEdges((prev) => {
      const existing = prev.find(
        (e) =>
          (e.fromId === linkFromId && e.toId === node.id) ||
          (e.fromId === node.id && e.toId === linkFromId),
      );
      if (existing) {
        if (existing.relation === activeRelation) {
          return prev.filter((e) => e.id !== existing.id);
        }
        return prev.map((e) =>
          e.id === existing.id ? { ...e, relation: activeRelation } : e,
        );
      }
      return [
        ...prev,
        {
          id: `e_${Date.now().toString(36)}`,
          fromId: linkFromId,
          toId: node.id,
          relation: activeRelation,
        },
      ];
    });
    setLinkFromId(null);
  };

  const handlePointerDown = (e: React.PointerEvent<SVGGElement>, node: BubbleNode) => {
    if (mode === 'link') return;
    e.stopPropagation();
    const pt = clientToSvgCoord(e.clientX, e.clientY);
    draggingRef.current = { id: node.id, dx: node.x - pt.x, dy: node.y - pt.y };
    setSelectedId(node.id);
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = draggingRef.current;
    if (!drag) return;
    const pt = clientToSvgCoord(e.clientX, e.clientY);
    const nx = Math.round(Math.min(93, Math.max(7, pt.x + drag.dx)) * 10) / 10;
    const ny = Math.round(Math.min(93, Math.max(7, pt.y + drag.dy)) * 10) / 10;
    setNodes((prev) => prev.map((n) => (n.id === drag.id ? { ...n, x: nx, y: ny } : n)));
  };

  const handlePointerUp = () => {
    draggingRef.current = null;
  };

  const handleRelax = () => {
    setNodes((prev) => relaxBubbleTopology(prev, edges, 65));
  };

  const handleConvertToZoning = () => {
    if (nodes.length === 0) return;
    const relaxed = relaxBubbleTopology(nodes, edges, 25);
    setNodes(relaxed);
    const solved = solveBubblesToZones(relaxed, edges, siteArea, { mode: solveMode });
    onGenerateFromBubbles({
      zones: solved.zones,
      programBindings: solved.programBindings,
      analysis: solved.analysis,
      bubbleDiagram: { nodes: relaxed, edges },
    });
  };

  const patchSelected = (patch: Partial<BubbleNode>) => {
    if (!selectedNode) return;
    setNodes((prev) => prev.map((n) => (n.id === selectedNode.id ? { ...n, ...patch } : n)));
  };

  const removeSelected = () => {
    if (!selectedNode) return;
    setNodes((prev) => prev.filter((n) => n.id !== selectedNode.id));
    setEdges((prev) =>
      prev.filter((e) => e.fromId !== selectedNode.id && e.toId !== selectedNode.id),
    );
    setSelectedId(null);
    if (linkFromId === selectedNode.id) setLinkFromId(null);
  };

  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  // 若场地有不规则边界，映射到 0..100 参考底图
  const sitePolyPoints = useMemo(() => {
    if (!siteBoundary || siteBoundary.length < 3 || siteW <= 0 || siteD <= 0) return null;
    return siteBoundary
      .map((p) => `${((p.x / siteW) * 100).toFixed(1)},${((p.y / siteD) * 100).toFixed(1)}`)
      .join(' ');
  }, [siteBoundary, siteW, siteD]);

  return (
    <Pane
      role="primary"
      eyebrow="BUBBLE DIAGRAM · 功能泡泡图"
      title="功能关系泡泡图 → 平面分区"
      note={`共 ${nodes.length} 个功能泡泡 · ${edges.length} 条关系连线 · 面积可留空自动均衡 · 基地 ${siteW}×${siteD} m`}
      actions={
        <>
          <Button size="sm" variant="secondary" onClick={handleImportFromBrief}>
            从任务书导入
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={handleRelax}
            disabled={nodes.length < 2}
          >
            ✦ 理顺泡泡关系
          </Button>
          <div className="flex items-center rounded-md border border-line bg-surface-2 p-0.5 text-[10.5px]">
            <button
              type="button"
              onClick={() => setSolveMode('organic')}
              className={`rounded px-2 py-0.5 font-medium transition-colors ${
                solveMode === 'organic' ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink'
              }`}
            >
              留白自由落位
            </button>
            <button
              type="button"
              onClick={() => setSolveMode('packed')}
              className={`rounded px-2 py-0.5 font-medium transition-colors ${
                solveMode === 'packed' ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink'
              }`}
            >
              铺满划分
            </button>
          </div>
          <Button
            size="sm"
            variant="primary"
            onClick={handleConvertToZoning}
            disabled={nodes.length === 0 || generating}
          >
            {generating ? '生成分区中…' : '按泡泡生成平面分区 →'}
          </Button>
        </>
      }
      bodyClassName="grid gap-3.5 p-4"
    >
      {/* 1. 添加功能泡泡条 */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface-2/55 p-2.5">
        <Input
          aria-label="泡泡功能名称"
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleAddBubble();
          }}
          placeholder="功能名称（如 展厅 / 咖啡厅 / 阅览室）"
          className="min-w-[160px] flex-1"
        />
        <Input
          aria-label="泡泡目标面积"
          type="number"
          min={10}
          step={20}
          value={newArea}
          onChange={(e) => setNewArea(e.target.value)}
          placeholder="面积 ㎡（可不填）"
          className="num w-36"
        />
        <select
          aria-label="泡泡功能类型"
          value={newKind}
          onChange={(e) => setNewKind(e.target.value as BubbleKind)}
          className="h-8 rounded-lg border border-line bg-surface px-2 text-xs text-ink outline-none focus:border-accent"
        >
          {(['volume', 'circulation', 'support', 'plaza'] as BubbleKind[]).map((k) => (
            <option key={k} value={k}>
              {BUBBLE_KIND_LABELS[k]}
            </option>
          ))}
        </select>
        {newKind !== 'plaza' ? (
          <Input
            aria-label="泡泡层数"
            type="number"
            min={1}
            max={20}
            value={newFloors}
            onChange={(e) => setNewFloors(e.target.value)}
            className="num w-16"
            title="预设层数"
          />
        ) : null}
        <Button size="sm" variant="primary" onClick={handleAddBubble} disabled={!newLabel.trim()}>
          + 添加泡泡
        </Button>
      </div>

      {/* 2. 交互模式切换（拖拽 vs 连线） */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center rounded-md border border-line bg-surface-2 p-0.5">
            <button
              type="button"
              onClick={() => {
                setMode('drag');
                setLinkFromId(null);
              }}
              className={`rounded px-2.5 py-1 font-medium transition-colors ${
                mode === 'drag' ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink'
              }`}
            >
              拖拽排布
            </button>
            <button
              type="button"
              onClick={() => setMode('link')}
              className={`rounded px-2.5 py-1 font-medium transition-colors ${
                mode === 'link' ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink'
              }`}
            >
              连线建关系
            </button>
          </div>

          {mode === 'link' ? (
            <div className="flex items-center gap-1 rounded-md border border-line bg-surface p-0.5">
              {(['strong', 'flow', 'avoid'] as BubbleRelation[]).map((rel) => {
                const meta = BUBBLE_RELATION_META[rel];
                return (
                  <button
                    key={rel}
                    type="button"
                    onClick={() => setActiveRelation(rel)}
                    className={`rounded px-2 py-0.5 font-medium transition-colors ${
                      activeRelation === rel
                        ? 'bg-accent-soft text-ink'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    <span
                      className="mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle"
                      style={{ backgroundColor: meta.color }}
                    />
                    {meta.label}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        <span className="text-muted">
          {mode === 'link'
            ? linkFromId
              ? `已选起点「${nodeById.get(linkFromId)?.label ?? ''}」，再点另一个泡泡完成连线`
              : '依次点击两个泡泡建立关系，点击连线可删除'
            : '拖动泡泡调整东南西北方位，点击泡泡修改面积与层数'}
        </span>
      </div>

      {/* 3. SVG 泡泡交互画布 */}
      <div className="relative overflow-hidden rounded-xl border border-line bg-surface-2/40">
        <svg
          ref={svgRef}
          viewBox="0 0 100 100"
          preserveAspectRatio="xMidYMid meet"
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          className="h-[420px] w-full select-none touch-none"
          role="img"
          aria-label="功能泡泡图画布"
        >
          {/* 辅助网格 */}
          <defs>
            <pattern id="bubble-grid" width="10" height="10" patternUnits="userSpaceOnUse">
              <path
                d="M 10 0 L 0 0 0 10"
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.08"
                strokeWidth="0.25"
              />
            </pattern>
          </defs>
          <rect x="0" y="0" width="100" height="100" fill="url(#bubble-grid)" />

          {/* 场地边界参考 */}
          {sitePolyPoints ? (
            <polygon
              points={sitePolyPoints}
              fill="none"
              stroke="#94a3b8"
              strokeWidth="0.45"
              strokeDasharray="1.5 1"
            />
          ) : (
            <rect
              x="5"
              y="5"
              width="90"
              height="90"
              rx="1.5"
              fill="none"
              stroke="#94a3b8"
              strokeWidth="0.4"
              strokeDasharray="1.5 1"
            />
          )}

          {/* 东南西北方位标 */}
          <text x="50" y="3.5" textAnchor="middle" fontSize="2.6" fill="#64748b">N 北</text>
          <text x="50" y="98.5" textAnchor="middle" fontSize="2.6" fill="#64748b">S 南（主入口侧）</text>
          <text x="2.5" y="50" textAnchor="middle" fontSize="2.6" fill="#64748b">W</text>
          <text x="97.5" y="50" textAnchor="middle" fontSize="2.6" fill="#64748b">E</text>

          {/* 关系连线 */}
          {edges.map((edge) => {
            const a = nodeById.get(edge.fromId);
            const b = nodeById.get(edge.toId);
            if (!a || !b) return null;
            const meta = BUBBLE_RELATION_META[edge.relation];
            const mx = (a.x + b.x) / 2;
            const my = (a.y + b.y) / 2;
            return (
              <g
                key={edge.id}
                className="cursor-pointer"
                onClick={() => setEdges((prev) => prev.filter((item) => item.id !== edge.id))}
              >
                <line
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={meta.color}
                  strokeWidth={edge.relation === 'strong' ? 0.9 : 0.65}
                  strokeDasharray={meta.dash}
                  strokeOpacity="0.75"
                />
                <rect
                  x={mx - 4.8}
                  y={my - 2.1}
                  width="9.6"
                  height="4.2"
                  rx="1"
                  fill="#ffffff"
                  fillOpacity="0.9"
                  stroke={meta.color}
                  strokeWidth="0.25"
                />
                <text
                  x={mx}
                  y={my + 0.9}
                  textAnchor="middle"
                  fontSize="2.1"
                  fontWeight="600"
                  fill={meta.color}
                >
                  {meta.label}
                </text>
              </g>
            );
          })}

          {/* 功能泡泡节点 */}
          {nodes.map((node) => {
            const r = bubbleVisualRadius(node, nodes);
            const isSelected = node.id === selectedId;
            const isLinkSource = node.id === linkFromId;
            return (
              <g
                key={node.id}
                transform={`translate(${node.x}, ${node.y})`}
                onPointerDown={(e) => handlePointerDown(e, node)}
                onClick={(e) => {
                  e.stopPropagation();
                  handleBubbleClick(node);
                }}
                className={mode === 'drag' ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}
              >
                <circle
                  r={r}
                  fill={node.color}
                  fillOpacity="0.78"
                  stroke={isLinkSource ? '#2563eb' : isSelected ? '#0f172a' : '#475569'}
                  strokeWidth={isLinkSource || isSelected ? 0.85 : 0.35}
                />
                <text
                  y={-0.6}
                  textAnchor="middle"
                  fontSize="2.8"
                  fontWeight="700"
                  fill="#0f172a"
                >
                  {node.label.length > 7 ? `${node.label.slice(0, 7)}…` : node.label}
                </text>
                <text y={2.8} textAnchor="middle" fontSize="2.1" fill="#334155">
                  {node.area !== null ? `${node.area}㎡` : '自动面积'}
                  {node.floors > 0 ? ` · ${node.floors}F` : ''}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* 4. 选中泡泡属性微调条 */}
      {selectedNode ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface-2/50 px-3 py-2 text-xs">
          <span className="font-semibold text-ink">选中泡泡：</span>
          <Input
            aria-label="编辑泡泡名称"
            value={selectedNode.label}
            onChange={(e) => patchSelected({ label: e.target.value })}
            className="w-36"
          />
          <Input
            aria-label="编辑泡泡面积"
            type="number"
            min={0}
            step={20}
            value={selectedNode.area ?? ''}
            onChange={(e) => {
              const raw = e.target.value.trim();
              patchSelected({ area: raw === '' ? null : Math.max(10, Number(raw) || 0) });
            }}
            placeholder="自动面积"
            className="num w-28"
          />
          <select
            aria-label="编辑泡泡类型"
            value={selectedNode.kind}
            onChange={(e) => {
              const nextKind = e.target.value as BubbleKind;
              patchSelected({
                kind: nextKind,
                floors: nextKind === 'plaza' ? 0 : Math.max(1, selectedNode.floors || 2),
              });
            }}
            className="h-8 rounded-lg border border-line bg-surface px-2 text-xs text-ink"
          >
            {(['volume', 'circulation', 'support', 'plaza'] as BubbleKind[]).map((k) => (
              <option key={k} value={k}>
                {BUBBLE_KIND_LABELS[k]}
              </option>
            ))}
          </select>
          {selectedNode.kind !== 'plaza' ? (
            <label className="flex items-center gap-1 text-[11px] text-muted">
              <span>层数</span>
              <Input
                aria-label="编辑泡泡层数"
                type="number"
                min={1}
                max={20}
                value={selectedNode.floors}
                onChange={(e) =>
                  patchSelected({
                    floors: Math.max(1, Math.min(20, Math.round(Number(e.target.value) || 1))),
                  })
                }
                className="num w-14"
              />
            </label>
          ) : null}
          <Button
            size="sm"
            variant="danger"
            onClick={removeSelected}
            disabled={nodes.length <= 1}
            className="ml-auto"
          >
            删除泡泡
          </Button>
        </div>
      ) : null}
    </Pane>
  );
}

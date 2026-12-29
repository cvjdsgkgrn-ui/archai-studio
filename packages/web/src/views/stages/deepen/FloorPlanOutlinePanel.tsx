// 深化平面工作台构件清单与本层面积指标统计面板（适配右侧检视坞竖向排布）
import {
  OPENING_KIND_META,
  WALL_KIND_META,
  evaluateRoomVisible,
  evaluateStairFloorMode,
  evaluateWallCutStatus,
  roomAreaSqm,
  wallLengthM,
  type FloorLevelInfo,
  type FloorPlanModel,
  type FloorPlanSelection,
  type FloorPlanStats,
} from '../../../lib/floor-plan-model.js';

export interface FloorPlanOutlinePanelProps {
  model: FloorPlanModel;
  levels: FloorLevelInfo[];
  currentFloor: number;
  stats: FloorPlanStats;
  selection: FloorPlanSelection;
  onSelect: (sel: NonNullable<FloorPlanSelection>) => void;
  compact?: boolean;
}

export function FloorPlanOutlinePanel({
  model,
  levels,
  currentFloor,
  stats,
  selection,
  onSelect,
  compact = true,
}: FloorPlanOutlinePanelProps) {
  const floorWalls = model.walls.filter(
    (w) => evaluateWallCutStatus(w, currentFloor, model.cutOffsetM, levels) !== 'hidden',
  );
  const floorWallIds = new Set(floorWalls.map((w) => w.id));
  const floorOpenings = (model.openings ?? []).filter((o) => floorWallIds.has(o.wallId));
  const floorRooms = (model.rooms ?? []).filter((r) => evaluateRoomVisible(r, currentFloor));
  const floorStairs = model.stairs.filter(
    (s) => evaluateStairFloorMode(s, currentFloor) !== 'hidden',
  );
  const floorVoids = (model.slabVoids ?? []).filter(
    (sv) => currentFloor >= sv.startFloor && currentFloor <= sv.endFloor,
  );

  const isSelected = (type: NonNullable<FloorPlanSelection>['type'], id: string) =>
    selection?.type === type && selection.id === id;

  return (
    <div className="grid gap-2.5 text-xs">
      {/* 指标统计卡片 */}
      <div className="grid gap-1.5 rounded-lg border border-line bg-surface-2/60 p-2.5 text-[11px]">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-ink">{currentFloor}F 统计：</span>
          <span className="num font-semibold text-success">WWR {stats.wwrPct}%</span>
        </div>
        <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-muted">
          <span className="num">
            墙 <b className="text-ink">{stats.wallTotalLengthM}m</b>（{stats.wallCount}）
          </span>
          <span className="num">
            门窗 <b className="text-ink">{stats.openingCount}</b> · {stats.openingAreaSqm}㎡
          </span>
          <span className="num">
            房间 <b className="text-ink">{stats.roomCount}</b> · {stats.roomTotalAreaSqm}㎡
          </span>
          <span className="num">
            柱 {stats.columnCount} · 梁 {stats.beamCount} · 梯 {stats.stairCount} · 挑空{' '}
            {stats.slabVoidCount}
          </span>
        </div>
      </div>

      {/* 可点击反向选中的构件列表 */}
      <div className={compact ? 'grid gap-2' : 'grid gap-2 md:grid-cols-2 lg:grid-cols-4'}>
        <div className="rounded-lg border border-line bg-surface-2/35 p-2">
          <div className="mb-1.5 flex items-center justify-between text-[10.5px] font-semibold text-muted">
            <span>房间</span>
            <span className="num">{floorRooms.length}</span>
          </div>
          {floorRooms.length === 0 ? (
            <div className="text-[10.5px] text-faint">暂无房间标注</div>
          ) : (
            <div className="flex max-h-32 flex-col gap-0.5 overflow-y-auto">
              {floorRooms.map((rm) => (
                <button
                  key={rm.id}
                  type="button"
                  onClick={() => onSelect({ type: 'room', id: rm.id })}
                  className={`flex items-center justify-between rounded px-2 py-1 text-left text-[11px] transition-colors ${
                    isSelected('room', rm.id)
                      ? 'bg-accent font-medium text-surface'
                      : 'text-ink hover:bg-surface-2'
                  }`}
                >
                  <span className="truncate">{rm.name || '未命名'}</span>
                  <span className="num ml-1.5 shrink-0 opacity-80">{roomAreaSqm(rm)}㎡</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-lg border border-line bg-surface-2/35 p-2">
          <div className="mb-1.5 flex items-center justify-between text-[10.5px] font-semibold text-muted">
            <span>楼梯与挑空</span>
            <span className="num">{floorStairs.length + floorVoids.length}</span>
          </div>
          {floorStairs.length === 0 && floorVoids.length === 0 ? (
            <div className="text-[10.5px] text-faint">暂无楼梯或挑空</div>
          ) : (
            <div className="flex max-h-32 flex-col gap-0.5 overflow-y-auto">
              {floorStairs.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onSelect({ type: 'stair', id: st.id })}
                  className={`flex items-center justify-between rounded px-2 py-1 text-left text-[11px] transition-colors ${
                    isSelected('stair', st.id)
                      ? 'bg-accent font-medium text-surface'
                      : 'text-ink hover:bg-surface-2'
                  }`}
                >
                  <span className="truncate">{st.label}</span>
                  <span className="num ml-1.5 shrink-0 opacity-80">
                    {st.startFloor}–{st.endFloor}F
                  </span>
                </button>
              ))}
              {floorVoids.map((sv) => (
                <button
                  key={sv.id}
                  type="button"
                  onClick={() => onSelect({ type: 'slab-void', id: sv.id })}
                  className={`flex items-center justify-between rounded px-2 py-1 text-left text-[11px] transition-colors ${
                    isSelected('slab-void', sv.id)
                      ? 'bg-accent font-medium text-surface'
                      : 'text-ink hover:bg-surface-2'
                  }`}
                >
                  <span className="truncate">{sv.label}</span>
                  <span className="num ml-1.5 shrink-0 opacity-80">
                    {sv.width}×{sv.depth}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-lg border border-line bg-surface-2/35 p-2">
          <div className="mb-1.5 flex items-center justify-between text-[10.5px] font-semibold text-muted">
            <span>墙体</span>
            <span className="num">{floorWalls.length}</span>
          </div>
          {floorWalls.length === 0 ? (
            <div className="text-[10.5px] text-faint">暂无墙体，可在「快速建模」生成</div>
          ) : (
            <div className="flex max-h-36 flex-col gap-0.5 overflow-y-auto">
              {floorWalls.map((w, idx) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => onSelect({ type: 'wall', id: w.id })}
                  className={`flex items-center justify-between rounded px-2 py-1 text-left text-[11px] transition-colors ${
                    isSelected('wall', w.id)
                      ? 'bg-accent font-medium text-surface'
                      : 'text-ink hover:bg-surface-2'
                  }`}
                >
                  <span className="truncate">
                    W{idx + 1} · {WALL_KIND_META[w.kind].label}
                  </span>
                  <span className="num ml-1.5 shrink-0 opacity-80">{wallLengthM(w)}m</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-lg border border-line bg-surface-2/35 p-2">
          <div className="mb-1.5 flex items-center justify-between text-[10.5px] font-semibold text-muted">
            <span>门窗</span>
            <span className="num">{floorOpenings.length}</span>
          </div>
          {floorOpenings.length === 0 ? (
            <div className="text-[10.5px] text-faint">暂无门窗洞口</div>
          ) : (
            <div className="flex max-h-36 flex-col gap-0.5 overflow-y-auto">
              {floorOpenings.map((op, idx) => (
                <button
                  key={op.id}
                  type="button"
                  onClick={() => onSelect({ type: 'opening', id: op.id })}
                  className={`flex items-center justify-between rounded px-2 py-1 text-left text-[11px] transition-colors ${
                    isSelected('opening', op.id)
                      ? 'bg-accent font-medium text-surface'
                      : 'text-ink hover:bg-surface-2'
                  }`}
                >
                  <span className="truncate">
                    {idx + 1} · {OPENING_KIND_META[op.kind].label}
                  </span>
                  <span className="num ml-1.5 shrink-0 opacity-80">
                    {op.widthM}×{op.heightM}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

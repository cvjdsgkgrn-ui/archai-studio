import { useState } from 'react';
import { Button } from '../../../components/Button.js';
import { Input } from '../../../components/Field.js';
import {
  BRIEF_FORMATS,
  FORMAT_BY_ID,
  ZONE_KIND_LABELS,
  nextRoomId,
  type BriefFormatId,
  type BriefMetrics,
  type BriefRoomItem,
  type BriefZoneKind,
} from './brief-spec.js';

export interface BriefProgramEditorProps {
  rooms: BriefRoomItem[];
  activeFormats: BriefFormatId[];
  metrics: BriefMetrics;
  onChangeRooms: (next: BriefRoomItem[]) => void;
  onSyncToText: () => void;
  onExtractFromText: () => void;
}

export function BriefProgramEditor({
  rooms,
  activeFormats,
  metrics,
  onChangeRooms,
  onSyncToText,
  onExtractFromText,
}: BriefProgramEditorProps) {
  const [filterFormat, setFilterFormat] = useState<BriefFormatId | 'all'>('all');

  const visibleRooms =
    filterFormat === 'all' ? rooms : rooms.filter((r) => r.format === filterFormat);

  const updateRoom = (id: string, patch: Partial<BriefRoomItem>) => {
    onChangeRooms(rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const removeRoom = (id: string) => {
    onChangeRooms(rooms.filter((r) => r.id !== id));
  };

  const duplicateRoom = (room: BriefRoomItem) => {
    const idx = rooms.findIndex((r) => r.id === room.id);
    const copy: BriefRoomItem = {
      ...room,
      id: nextRoomId('copy'),
      name: `${room.name}（副本）`.slice(0, 32),
    };
    const next = [...rooms];
    next.splice(idx + 1, 0, copy);
    onChangeRooms(next);
  };

  const addBlankRoom = () => {
    const defaultFormat: BriefFormatId =
      filterFormat !== 'all' ? filterFormat : activeFormats[0] ?? 'culture';
    onChangeRooms([
      ...rooms,
      {
        id: nextRoomId('custom'),
        name: '新功能空间',
        format: defaultFormat,
        kind: 'volume',
        count: 1,
        unitArea: 120,
        floors: 1,
        note: '',
      },
    ]);
  };

  return (
    <div className="grid gap-3">
      {/* 多业态面积占比堆叠条 */}
      {metrics.formatShares.length > 0 ? (
        <div className="grid gap-1.5 rounded-lg border border-line bg-surface-2/50 px-3 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-medium text-ink">
              多业态面积构成（共 {metrics.totalRoomsCount} 间/处 · 建面 {metrics.buildingGfa} ㎡
              {metrics.openSpaceArea > 0 ? ` + 开放场地 ${metrics.openSpaceArea} ㎡` : ''}）
            </span>
            <span className="text-muted">
              {metrics.estimatedFar !== null ? `预估 FAR ${metrics.estimatedFar}` : ''}
              {metrics.estimatedCoveragePct !== null
                ? ` · 密度约 ${metrics.estimatedCoveragePct}%`
                : ''}
            </span>
          </div>
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-line/60">
            {metrics.formatShares.map((s) => (
              <div
                key={s.format}
                title={`${s.label}：${s.area}㎡（${s.pct}%）`}
                style={{ width: `${Math.max(2, s.pct)}%`, backgroundColor: s.color }}
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-muted">
            {metrics.formatShares.map((s) => (
              <span key={s.format} className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
                <span>{s.label}</span>
                <span className="num text-ink">{s.area}㎡</span>
                <span className="num">({s.pct}%)</span>
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {/* 超限或余量提示 */}
      {metrics.warnings.length > 0 ? (
        <div className="grid gap-1 rounded-lg border border-warning/30 bg-warning-soft/40 px-3 py-2 text-[11px] text-warning">
          {metrics.warnings.map((w, i) => (
            <div key={i}>• {w}</div>
          ))}
        </div>
      ) : null}

      {/* 工具条：按业态筛选 + 双向同步 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 text-[11px]">
          <button
            type="button"
            onClick={() => setFilterFormat('all')}
            className={`rounded-full border px-2.5 py-0.5 transition-colors ${
              filterFormat === 'all'
                ? 'border-accent bg-accent-soft font-medium text-accent-strong'
                : 'border-line bg-surface-2 text-muted hover:text-ink'
            }`}
          >
            全部 ({rooms.length})
          </button>
          {BRIEF_FORMATS.filter((f) => rooms.some((r) => r.format === f.id)).map((fmt) => {
            const count = rooms.filter((r) => r.format === fmt.id).length;
            return (
              <button
                key={fmt.id}
                type="button"
                onClick={() => setFilterFormat(fmt.id)}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 transition-colors ${
                  filterFormat === fmt.id
                    ? 'border-accent bg-accent-soft font-medium text-accent-strong'
                    : 'border-line bg-surface-2 text-muted hover:text-ink'
                }`}
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: fmt.color }} />
                <span>{fmt.short}</span>
                <span className="num">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="ghost" onClick={onExtractFromText}>
            从正文提取清单
          </Button>
          <Button size="sm" onClick={onSyncToText} disabled={rooms.length === 0}>
            同步写入任务书正文
          </Button>
          <Button size="sm" variant="primary" onClick={addBlankRoom}>
            + 添加房间 / 空间
          </Button>
        </div>
      </div>

      {/* 房间清单表 */}
      {visibleRooms.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line-strong bg-surface-2/40 px-4 py-6 text-center text-xs text-muted">
          还没有结构化功能房间。你可以从上方一键套用或叠加多业态模板、粘贴导入设计要求，或点击「+ 添加房间 / 空间」逐步完善。
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-[680px] border-collapse text-left text-[11.5px]">
            <thead>
              <tr className="border-b border-line bg-surface-2/80 text-[10.5px] font-medium text-muted">
                <th className="px-2.5 py-2">房间 / 功能空间</th>
                <th className="px-2 py-2">所属业态</th>
                <th className="px-2 py-2">空间类型</th>
                <th className="w-[68px] px-2 py-2">数量(间)</th>
                <th className="w-[82px] px-2 py-2">单间(㎡)</th>
                <th className="w-[74px] px-2 py-2">合计(㎡)</th>
                <th className="w-[60px] px-2 py-2">层数</th>
                <th className="px-2 py-2">要求备注</th>
                <th className="w-[76px] px-2 py-2 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line bg-surface">
              {visibleRooms.map((room) => {
                const total = Math.round(room.count * room.unitArea * 10) / 10;
                const fmtMeta = FORMAT_BY_ID[room.format];
                return (
                  <tr key={room.id} className="hover:bg-surface-2/40">
                    <td className="px-2 py-1.5">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: fmtMeta?.color ?? '#64748b' }}
                        />
                        <Input
                          aria-label={`房间名称-${room.id}`}
                          className="h-7 px-2 text-[11.5px]"
                          value={room.name}
                          maxLength={32}
                          onChange={(e) => updateRoom(room.id, { name: e.target.value })}
                        />
                      </div>
                    </td>
                    <td className="px-1.5 py-1.5">
                      <select
                        aria-label={`业态-${room.id}`}
                        value={room.format}
                        onChange={(e) =>
                          updateRoom(room.id, { format: e.target.value as BriefFormatId })
                        }
                        className="h-7 w-full rounded-md border border-line bg-surface px-1.5 text-[11px] text-ink"
                      >
                        {BRIEF_FORMATS.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-1.5 py-1.5">
                      <select
                        aria-label={`类型-${room.id}`}
                        value={room.kind}
                        onChange={(e) => {
                          const nextKind = e.target.value as BriefZoneKind;
                          updateRoom(room.id, {
                            kind: nextKind,
                            floors:
                              nextKind === 'plaza' || nextKind === 'landscape'
                                ? 0
                                : Math.max(1, room.floors),
                          });
                        }}
                        className="h-7 w-full rounded-md border border-line bg-surface px-1.5 text-[11px] text-ink"
                      >
                        {(Object.entries(ZONE_KIND_LABELS) as [BriefZoneKind, string][]).map(
                          ([k, label]) => (
                            <option key={k} value={k}>
                              {label}
                            </option>
                          ),
                        )}
                      </select>
                    </td>
                    <td className="px-1.5 py-1.5">
                      <Input
                        type="number"
                        min={1}
                        max={200}
                        aria-label={`数量-${room.id}`}
                        className="num h-7 px-1.5 text-[11.5px]"
                        value={room.count}
                        onChange={(e) =>
                          updateRoom(room.id, {
                            count: Math.max(1, Math.min(200, Math.round(Number(e.target.value) || 1))),
                          })
                        }
                      />
                    </td>
                    <td className="px-1.5 py-1.5">
                      <Input
                        type="number"
                        min={1}
                        step={5}
                        aria-label={`单间面积-${room.id}`}
                        className="num h-7 px-1.5 text-[11.5px]"
                        value={room.unitArea}
                        onChange={(e) =>
                          updateRoom(room.id, {
                            unitArea: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                      />
                    </td>
                    <td className="num px-2 py-1.5 font-medium text-ink">{total}</td>
                    <td className="px-1.5 py-1.5">
                      <Input
                        type="number"
                        min={0}
                        max={40}
                        aria-label={`层数-${room.id}`}
                        className="num h-7 px-1.5 text-[11.5px]"
                        value={room.floors}
                        onChange={(e) =>
                          updateRoom(room.id, {
                            floors: Math.max(0, Math.min(40, Math.round(Number(e.target.value) || 0))),
                          })
                        }
                      />
                    </td>
                    <td className="px-1.5 py-1.5">
                      <Input
                        aria-label={`备注-${room.id}`}
                        className="h-7 px-2 text-[11px]"
                        placeholder="层高 / 动静 / 衔接…"
                        value={room.note}
                        maxLength={140}
                        onChange={(e) => updateRoom(room.id, { note: e.target.value })}
                      />
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => duplicateRoom(room)}
                          className="rounded px-1.5 py-0.5 text-[10.5px] text-muted hover:bg-surface-2 hover:text-ink"
                        >
                          复制
                        </button>
                        <button
                          type="button"
                          onClick={() => removeRoom(room.id)}
                          className="rounded px-1.5 py-0.5 text-[10.5px] text-danger/80 hover:bg-danger/10 hover:text-danger"
                        >
                          删
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

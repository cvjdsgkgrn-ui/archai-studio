import { useMemo, useState } from 'react';
import { Button } from '../../../components/Button.js';
import { Input } from '../../../components/Field.js';
import { IconPlus, IconSparkles, IconTrash } from '../../../components/Icons.js';
import {
  BRIEF_CHECKLIST_CATEGORY_LABELS,
  BRIEF_CHECKLIST_STAGE_LABELS,
  nextRoomId,
  type BriefChecklistItem,
  type BriefChecklistStage,
} from './brief-spec.js';

export interface BriefChecklistPanelProps {
  items: BriefChecklistItem[];
  onChange: (next: BriefChecklistItem[]) => void;
  onSyncFromSpec: () => void;
}

type FilterMode = 'all' | 'todo' | 'done';

export function BriefChecklistPanel({
  items,
  onChange,
  onSyncFromSpec,
}: BriefChecklistPanelProps) {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [newTitle, setNewTitle] = useState('');
  const [newStage, setNewStage] = useState<BriefChecklistStage>('zoning');

  const doneCount = useMemo(() => items.filter((i) => i.done).length, [items]);
  const pct = items.length > 0 ? Math.round((doneCount / items.length) * 100) : 0;

  const visible = useMemo(() => {
    if (filter === 'todo') return items.filter((i) => !i.done);
    if (filter === 'done') return items.filter((i) => i.done);
    return items;
  }, [items, filter]);

  const addItem = () => {
    const clean = newTitle.trim().slice(0, 140);
    if (!clean) return;
    onChange([
      ...items,
      {
        id: nextRoomId('todo'),
        title: clean,
        done: false,
        stage: newStage,
        category: 'custom',
      },
    ]);
    setNewTitle('');
  };

  const toggleItem = (id: string) => {
    onChange(items.map((item) => (item.id === id ? { ...item, done: !item.done } : item)));
  };

  const updateStage = (id: string, stage: BriefChecklistStage) => {
    onChange(items.map((item) => (item.id === id ? { ...item, stage } : item)));
  };

  const removeItem = (id: string) => {
    onChange(items.filter((item) => item.id !== id));
  };

  return (
    <div className="grid gap-3">
      {/* 顶部进度与一键沉淀 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
          <span className="font-medium text-ink">
            完成进度 <strong className="num text-accent-strong">{doneCount}</strong> /{' '}
            <strong className="num">{items.length}</strong>（{pct}%）
          </span>
          <div className="h-2 w-28 overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-accent transition-all"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center rounded-md border border-line bg-surface-2 p-0.5 text-[11px]">
            {(
              [
                ['all', `全部 (${items.length})`],
                ['todo', `未完成 (${items.length - doneCount})`],
                ['done', `已完成 (${doneCount})`],
              ] as [FilterMode, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded px-2 py-0.5 transition-colors ${
                  filter === key ? 'bg-surface font-medium text-ink shadow-xs' : 'text-muted'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <Button size="sm" variant="primary" onClick={onSyncFromSpec}>
            <IconSparkles size={12} />
            <span>从任务书一键生成/同步待办</span>
          </Button>
        </div>
      </div>

      {/* 逐行可打钩待办表 */}
      <div className="overflow-x-auto rounded-lg border border-line bg-surface">
        <table className="w-full min-w-[540px] border-collapse text-left text-[11.5px]">
          <thead>
            <tr className="border-b border-line bg-surface-2/70 text-[10.5px] font-medium text-muted">
              <th className="w-10 px-2.5 py-2 text-center">完成</th>
              <th className="px-2 py-2">待办事项</th>
              <th className="w-24 px-2 py-2">来源</th>
              <th className="w-32 px-2 py-2">落位阶段</th>
              <th className="w-10 px-2 py-2 text-right">删</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-5 text-center text-[11.5px] text-faint">
                  {items.length === 0
                    ? '暂无待办事项；可点击上方「从任务书一键生成/同步待办」，把创新想法、待补充项和场地保留策略自动汇成逐条可打钩的待办表。'
                    : '当前筛选条件下没有待办事项。'}
                </td>
              </tr>
            ) : (
              visible.map((item) => (
                <tr
                  key={item.id}
                  className={`border-b border-line/70 last:border-b-0 ${
                    item.done ? 'bg-surface-2/40' : ''
                  }`}
                >
                  <td className="px-2.5 py-2 text-center">
                    <input
                      type="checkbox"
                      aria-label={`勾选待办-${item.title}`}
                      checked={item.done}
                      onChange={() => toggleItem(item.id)}
                      className="h-4 w-4 cursor-pointer accent-accent"
                    />
                  </td>
                  <td className="px-2 py-2">
                    <span
                      className={
                        item.done ? 'text-faint line-through' : 'font-medium text-ink'
                      }
                    >
                      {item.title}
                    </span>
                  </td>
                  <td className="px-2 py-2">
                    <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[10px] text-muted">
                      {BRIEF_CHECKLIST_CATEGORY_LABELS[item.category]}
                    </span>
                  </td>
                  <td className="px-2 py-2">
                    <select
                      aria-label={`落位阶段-${item.id}`}
                      value={item.stage}
                      onChange={(e) =>
                        updateStage(item.id, e.target.value as BriefChecklistStage)
                      }
                      className="h-7 w-full rounded-md border border-line bg-surface px-1.5 text-[11px] text-ink"
                    >
                      {(
                        Object.entries(BRIEF_CHECKLIST_STAGE_LABELS) as [
                          BriefChecklistStage,
                          string,
                        ][]
                      ).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-2 text-right">
                    <button
                      type="button"
                      aria-label={`删除待办-${item.title}`}
                      onClick={() => removeItem(item.id)}
                      className="rounded p-1 text-faint hover:bg-danger-soft hover:text-danger"
                    >
                      <IconTrash size={12} />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* 手动添加待办 */}
      <div className="grid gap-1.5 sm:grid-cols-[minmax(0,1fr)_130px_auto]">
        <Input
          aria-label="手动新增待办"
          placeholder="手动补充一条待办（例如：核对剧场疏散门净宽、对比 3 个老厂房改造案例）…"
          value={newTitle}
          maxLength={140}
          onChange={(e) => setNewTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addItem();
            }
          }}
        />
        <select
          aria-label="新增待办落位阶段"
          value={newStage}
          onChange={(e) => setNewStage(e.target.value as BriefChecklistStage)}
          className="h-9 rounded-md border border-line bg-surface px-2 text-[11.5px] text-ink"
        >
          {(
            Object.entries(BRIEF_CHECKLIST_STAGE_LABELS) as [BriefChecklistStage, string][]
          ).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <Button size="sm" onClick={addItem}>
          <IconPlus size={12} />
          <span>添加待办</span>
        </Button>
      </div>
    </div>
  );
}

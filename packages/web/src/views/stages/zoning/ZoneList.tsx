import type { MouseEvent } from 'react';
import { zoneStyle } from '../../../components/ZoneCanvas.js';
import type { Zone } from '../../../lib/types.js';

function ZoneRow({
  zone,
  active,
  onClick,
}: {
  zone: Zone;
  active: boolean;
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
}) {
  const st = zoneStyle(zone.kind);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex w-full items-center gap-2 border-b border-line px-3 py-1.5 text-left transition-colors hover:bg-surface-2 ${
        active ? 'bg-accent-soft' : ''
      }`}
    >
      <span
        className="size-2.5 shrink-0 rounded-[3px] border"
        style={{ background: st.fill, borderColor: st.line }}
      />
      <span className="min-w-0 flex-1 truncate text-[12px] text-ink">{zone.label}</span>
      <span className="num shrink-0 text-[11px] text-muted">{zone.area} ㎡</span>
    </button>
  );
}

interface ZoneListProps {
  zones: Zone[];
  selectedIds: string[];
  onSelect: (ids: string[]) => void;
}

export function ZoneList({ zones, selectedIds, onSelect }: ZoneListProps) {
  return (
    <div className="min-h-0 max-h-[520px] flex-1 overflow-auto">
      {zones.map((z) => (
        <ZoneRow
          key={z.id}
          zone={z}
          active={selectedIds.includes(z.id)}
          onClick={(e) => {
            if (e.shiftKey || e.metaKey || e.ctrlKey) {
              onSelect(
                selectedIds.includes(z.id)
                  ? selectedIds.filter((id) => id !== z.id)
                  : [...selectedIds, z.id],
              );
            } else {
              onSelect([z.id]);
            }
          }}
        />
      ))}
      {zones.length === 0 ? (
        <p className="px-3 py-6 text-center text-[11px] text-faint">画布上还没有分区</p>
      ) : null}
    </div>
  );
}

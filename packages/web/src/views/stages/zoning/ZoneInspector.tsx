import { Button } from '../../../components/Button.js';
import { Input, Label, Select, Textarea } from '../../../components/Field.js';
import { MIN_M, clamp, zoneArea } from '../../../lib/zone-geometry.js';
import type { Zone } from '../../../lib/types.js';

export function isBuildable(kind: string) {
  return kind === 'volume' || kind === 'support';
}

interface ZoneInspectorProps {
  zone: Zone;
  siteW: number;
  siteD: number;
  siteArea: number;
  kindOptions: { key: string; label: string }[];
  onChange: (zone: Zone) => void;
  onDelete: () => void;
  onClose: () => void;
}

export function ZoneInspector({
  zone,
  siteW,
  siteD,
  siteArea,
  kindOptions,
  onChange,
  onDelete,
  onClose,
}: ZoneInspectorProps) {
  const rect = {
    x: (zone.x / 100) * siteW,
    y: (zone.y / 100) * siteD,
    w: (zone.w / 100) * siteW,
    h: (zone.h / 100) * siteD,
  };

  // 实时占地：跟着宽/深输入走，不等保存回填 zone.area。
  const liveArea = Math.round(rect.w * rect.h * 10) / 10;

  const setRect = (patch: Partial<typeof rect>) => {
    let x = patch.x ?? rect.x;
    let y = patch.y ?? rect.y;
    const w = Math.max(MIN_M, patch.w ?? rect.w);
    const h = Math.max(MIN_M, patch.h ?? rect.h);
    x = clamp(x, 0, Math.max(0, siteW - w));
    y = clamp(y, 0, Math.max(0, siteD - h));
    const xPct = Math.round((x / siteW) * 100 * 100) / 100;
    const yPct = Math.round((y / siteD) * 100 * 100) / 100;
    const wPct = Math.round((w / siteW) * 100 * 100) / 100;
    const hPct = Math.round((h / siteD) * 100 * 100) / 100;
    onChange({ ...zone, x: xPct, y: yPct, w: wPct, h: hPct, area: zoneArea(wPct, hPct, siteArea) });
  };

  const gross = isBuildable(zone.kind)
    ? Math.round(liveArea * Math.max(1, zone.floors) * 10) / 10
    : 0;

  return (
    <div className="grid flex-1 content-start gap-3 overflow-auto p-3.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onClose}
          className="text-[11px] font-medium text-accent hover:underline"
        >
          ← 全部分区
        </button>
        <span className="num text-[10px] text-faint">{zone.id}</span>
      </div>

      <div>
        <Label htmlFor="zone-label">名称</Label>
        <Input
          id="zone-label"
          value={zone.label}
          maxLength={30}
          onChange={(e) => onChange({ ...zone, label: e.target.value })}
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label htmlFor="zone-kind">类型</Label>
          <Select
            id="zone-kind"
            value={zone.kind}
            options={kindOptions.map((k) => ({ value: k.key, label: k.label }))}
            onChange={(e) => onChange({ ...zone, kind: e.target.value })}
          />
        </div>
        <div>
          <Label htmlFor="zone-floors" hint="0–30">
            层数
          </Label>
          <Input
            id="zone-floors"
            type="number"
            min={0}
            max={30}
            step={1}
            className="num"
            value={zone.floors}
            onChange={(e) =>
              onChange({ ...zone, floors: clamp(Number(e.target.value) || 0, 0, 30) })
            }
          />
        </div>
      </div>

      <div>
        <Label hint="米">位置 X / Y</Label>
        <div className="grid grid-cols-2 gap-2">
          <Input
            aria-label="位置 X"
            type="number"
            step={0.5}
            className="num"
            value={Math.round(rect.x * 10) / 10}
            onChange={(e) => setRect({ x: Number(e.target.value) })}
          />
          <Input
            aria-label="位置 Y"
            type="number"
            step={0.5}
            className="num"
            value={Math.round(rect.y * 10) / 10}
            onChange={(e) => setRect({ y: Number(e.target.value) })}
          />
        </div>
      </div>

      <div>
        <Label hint="米 · 最小 1 m">宽 / 深</Label>
        <div className="grid grid-cols-2 gap-2">
          <Input
            aria-label="宽度"
            type="number"
            step={0.5}
            min={MIN_M}
            className="num"
            value={Math.round(rect.w * 10) / 10}
            onChange={(e) => setRect({ w: Number(e.target.value) })}
          />
          <Input
            aria-label="深度"
            type="number"
            step={0.5}
            min={MIN_M}
            className="num"
            value={Math.round(rect.h * 10) / 10}
            onChange={(e) => setRect({ h: Number(e.target.value) })}
          />
        </div>
      </div>

      <div className="rounded-lg border border-line bg-surface-2/60 px-2.5 py-2">
        <div className="flex items-baseline justify-between">
          <span className="text-[11px] text-muted">占地</span>
          <span className="num text-[13px] font-semibold text-ink">{liveArea} ㎡</span>
        </div>
        {isBuildable(zone.kind) ? (
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-[11px] text-muted">楼层面积 × {Math.max(1, zone.floors)}</span>
            <span className="num text-[12px] text-ink">{gross} ㎡</span>
          </div>
        ) : null}
      </div>

      <div>
        <Label htmlFor="zone-note" hint="最多 200 字">
          备注
        </Label>
        <Textarea
          id="zone-note"
          rows={3}
          maxLength={200}
          value={zone.note ?? ''}
          onChange={(e) => onChange({ ...zone, note: e.target.value })}
          placeholder="这块干什么用、有什么限制"
        />
      </div>

      <Button variant="danger" size="sm" onClick={onDelete}>
        删除这块
      </Button>
    </div>
  );
}

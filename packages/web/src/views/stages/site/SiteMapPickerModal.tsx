import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent, PointerEvent as ReactPointerEvent } from 'react';
import type { SiteLocation } from '@archai/core';
import { Button } from '../../../components/Button.js';
import { Input, Label } from '../../../components/Field.js';
import { IconCamera, IconClose, IconMapPin, IconSearch } from '../../../components/Icons.js';
import { ModalPortal } from '../../../components/ModalPortal.js';
import {
  fileUrl,
  getSiteMapConfig,
  saveSiteMapConfig,
  searchSiteMap,
  testSiteMapTile,
  type SiteMapSearchItem,
} from '../../../lib/api.js';
import {
  latLngToTile,
  mercatorMetersPerPixel,
  tileToLatLng,
} from './site-analysis.js';

type PickerRoute = 'online' | 'local';
type TileStyle = 'osm' | 'satellite' | 'custom';

const CUSTOM_TILE_STORAGE_KEY = 'archai_custom_map_tile_url';
const ADMIN_TOKEN_SESSION_KEY = 'archai_admin_token';
const TILE_SIZE = 256;
const VIEW_W = 540;
const VIEW_H = 320;

const QUICK_CITIES: Array<{ label: string; lat: number; lng: number }> = [
  { label: '上海外滩', lat: 31.2397, lng: 121.4905 },
  { label: '北京国贸', lat: 39.9087, lng: 116.4605 },
  { label: '深圳福田', lat: 22.5431, lng: 114.0579 },
  { label: '杭州西湖', lat: 30.259, lng: 120.149 },
  { label: '成都太古里', lat: 30.653, lng: 104.0815 },
];

function readSavedCustomTileUrl(): string {
  try {
    return window.localStorage.getItem(CUSTOM_TILE_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function saveCustomTileUrl(value: string): void {
  try {
    const trimmed = value.trim();
    if (trimmed) window.localStorage.setItem(CUSTOM_TILE_STORAGE_KEY, trimmed);
    else window.localStorage.removeItem(CUSTOM_TILE_STORAGE_KEY);
  } catch {
    /* 忽略隐私模式存储限制 */
  }
}

function readSessionAdminToken(): string {
  try {
    return window.sessionStorage.getItem(ADMIN_TOKEN_SESSION_KEY) ?? '';
  } catch {
    return '';
  }
}

function writeSessionAdminToken(value: string): void {
  try {
    const trimmed = value.trim();
    if (trimmed) window.sessionStorage.setItem(ADMIN_TOKEN_SESSION_KEY, trimmed);
    else window.sessionStorage.removeItem(ADMIN_TOKEN_SESSION_KEY);
  } catch {
    /* 忽略隐私模式存储限制 */
  }
}

function tileUrl(
  style: TileStyle,
  z: number,
  x: number,
  y: number,
  customTemplate: string,
): string {
  const n = 2 ** z;
  const wx = ((x % n) + n) % n;
  const wy = Math.max(0, Math.min(n - 1, y));
  // 走服务端同源代理接口，彻底避免浏览器 Canvas 截屏的 CORS 污染，并复用服务端瓦片缓存。
  return fileUrl.siteMapTile(style, z, wx, wy, customTemplate);
}

export interface SiteMapPickerModalProps {
  open: boolean;
  initialLocation?: SiteLocation | null;
  busy?: boolean;
  onClose: () => void;
  onSaveLocationOnly: (location: SiteLocation) => void;
  onCaptureMapLayer: (payload: {
    location: SiteLocation;
    file: File;
    metersPerPixel: number;
  }) => Promise<void> | void;
}

export function SiteMapPickerModal({
  open,
  initialLocation,
  busy = false,
  onClose,
  onSaveLocationOnly,
  onCaptureMapLayer,
}: SiteMapPickerModalProps) {
  const [route, setRoute] = useState<PickerRoute>('online');
  const [lat, setLat] = useState(initialLocation?.lat ?? 31.2397);
  const [lng, setLng] = useState(initialLocation?.lng ?? 121.4905);
  const [zoom, setZoom] = useState(initialLocation?.zoom ?? 17);
  const [address, setAddress] = useState(initialLocation?.address ?? '');
  const [style, setStyle] = useState<TileStyle>('osm');
  const [customTileDraft, setCustomTileDraft] = useState(readSavedCustomTileUrl);
  const [customTileActive, setCustomTileActive] = useState(readSavedCustomTileUrl);
  const [customTileRevision, setCustomTileRevision] = useState(0);
  const [serverTileSource, setServerTileSource] = useState<'settings' | 'env' | 'none'>('none');
  const [adminRequired, setAdminRequired] = useState(false);
  const [adminToken, setAdminToken] = useState(readSessionAdminToken);
  const [savingCustomTile, setSavingCustomTile] = useState(false);
  const [testingCustomTile, setTestingCustomTile] = useState(false);
  const [localFile, setLocalFile] = useState<File | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SiteMapSearchItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const localFileInputRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; startTileX: number; startTileY: number } | null>(null);
  const draggedRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    if (initialLocation) {
      setLat(initialLocation.lat);
      setLng(initialLocation.lng);
      setZoom(initialLocation.zoom ?? 17);
      setAddress(initialLocation.address ?? '');
    }
    setSearchResults([]);
    setStatusMsg(null);
    let active = true;
    void getSiteMapConfig()
      .then((cfg) => {
        if (!active) return;
        setServerTileSource(cfg.activeSource);
        setAdminRequired(Boolean(cfg.adminRequired));
        if (cfg.customTileUrl) {
          setCustomTileDraft(cfg.customTileUrl);
          setCustomTileActive('');
        }
      })
      .catch(() => {
        /* 测试环境或离线时忽略 */
      });
    return () => {
      active = false;
    };
  }, [initialLocation, open]);

  useEffect(() => {
    if (!localFile) {
      setLocalPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(localFile);
    setLocalPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [localFile]);

  const centerTile = useMemo(() => latLngToTile(lat, lng, zoom), [lat, lng, zoom]);
  const metersPerPx = useMemo(() => mercatorMetersPerPixel(lat, zoom), [lat, zoom]);

  const tiles = useMemo(() => {
    const cx = Math.floor(centerTile.x);
    const cy = Math.floor(centerTile.y);
    const offsetX = VIEW_W / 2 - (centerTile.x - cx) * TILE_SIZE;
    const offsetY = VIEW_H / 2 - (centerTile.y - cy) * TILE_SIZE;
    const list: Array<{ key: string; url: string; left: number; top: number; tx: number; ty: number }> = [];
    for (let dx = -2; dx <= 2; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        const tx = cx + dx;
        const ty = cy + dy;
        const left = offsetX + dx * TILE_SIZE;
        const top = offsetY + dy * TILE_SIZE;
        if (left + TILE_SIZE < 0 || left > VIEW_W || top + TILE_SIZE < 0 || top > VIEW_H) continue;
        list.push({
          key: `${style}-${customTileActive}-${customTileRevision}-${zoom}-${tx}-${ty}`,
          url: tileUrl(style, zoom, tx, ty, customTileActive),
          left,
          top,
          tx,
          ty,
        });
      }
    }
    return list;
  }, [centerTile.x, centerTile.y, customTileActive, customTileRevision, style, zoom]);

  if (!open) return null;

  const currentLocation: SiteLocation = {
    lat: Math.round(lat * 100000) / 100000,
    lng: Math.round(lng * 100000) / 100000,
    zoom,
    address: address.trim() || undefined,
  };

  const applySearchItem = (item: SiteMapSearchItem) => {
    setLat(item.lat);
    setLng(item.lng);
    setAddress(item.displayName);
    setSearchResults([]);
    setStatusMsg(
      item.source === 'builtin'
        ? '在线地理编码超时，已通过内置城市地标索引定位。'
        : null,
    );
  };

  const handleSearch = async () => {
    const q = searchQuery.trim();
    if (!q) return;
    setSearching(true);
    setStatusMsg(null);
    setSearchResults([]);
    try {
      const { results } = await searchSiteMap(q);
      if (results.length === 0) {
        setStatusMsg('未找到匹配地点，可直接输入经纬度、选快捷城市或在地图上点击定位。');
        return;
      }
      if (results.length === 1) {
        applySearchItem(results[0]!);
      } else {
        applySearchItem(results[0]!);
        setSearchResults(results);
      }
    } catch {
      setStatusMsg('地名搜索服务暂不可用，可直接输入经纬度、选快捷城市或切换到“本地地图截图导入”。');
    } finally {
      setSearching(false);
    }
  };

  const handleSaveCustomTile = async () => {
    const next = customTileDraft.trim();
    if (next && (!next.includes('{z}') || !next.includes('{x}') || !next.includes('{y}'))) {
      setStatusMsg('自定义瓦片模板需包含 {z}、{x}、{y} 占位符，留空则恢复使用服务端 .env 配置。');
      return;
    }
    setSavingCustomTile(true);
    setStatusMsg(null);
    try {
      writeSessionAdminToken(adminToken);
      const cfg = await saveSiteMapConfig(next, adminToken);
      setServerTileSource(cfg.activeSource);
      setAdminRequired(Boolean(cfg.adminRequired));
      saveCustomTileUrl('');
      setCustomTileActive('');
      setCustomTileRevision((v) => v + 1);
      setStatusMsg(
        next
          ? '已保存为本机图源（写入 settings.json，支持公网 HTTPS 及内网 HTTP 自建瓦片服务）。'
          : '已清空本机自定义图源。',
      );
    } catch (err) {
      if (err && typeof err === 'object' && 'status' in err && (err.status === 401 || err.status === 403)) {
        setAdminRequired(true);
      }
      setStatusMsg(err instanceof Error ? err.message : '保存本机图源失败');
    } finally {
      setSavingCustomTile(false);
    }
  };

  const handleTestCustomTile = async () => {
    setTestingCustomTile(true);
    setStatusMsg(null);
    try {
      writeSessionAdminToken(adminToken);
      const res = await testSiteMapTile('custom', customTileActive || undefined, adminToken);
      if (res.ok) {
        setStatusMsg(
          `图源连通正常（耗时 ${res.latencyMs} ms，样本瓦片 ${Math.round(((res.bytes ?? 0) / 1024) * 10) / 10} KB）。`,
        );
      } else {
        setStatusMsg(`图源连通失败：${res.error || '无法读取样本瓦片'}`);
      }
    } catch (err) {
      if (err && typeof err === 'object' && 'status' in err && (err.status === 401 || err.status === 403)) {
        setAdminRequired(true);
      }
      setStatusMsg(err instanceof Error ? err.message : '连通测试失败');
    } finally {
      setTestingCustomTile(false);
    }
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    draggedRef.current = false;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startTileX: centerTile.x,
      startTileY: centerTile.y,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.hypot(dx, dy) > 4) draggedRef.current = true;
    const next = tileToLatLng(
      drag.startTileX - dx / TILE_SIZE,
      drag.startTileY - dy / TILE_SIZE,
      zoom,
    );
    setLat(next.lat);
    setLng(next.lng);
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const wasDragged = draggedRef.current;
    dragRef.current = null;
    if (!wasDragged) {
      const rect = e.currentTarget.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const next = tileToLatLng(
        centerTile.x + (px - VIEW_W / 2) / TILE_SIZE,
        centerTile.y + (py - VIEW_H / 2) / TILE_SIZE,
        zoom,
      );
      setLat(next.lat);
      setLng(next.lng);
    }
  };

  const handleSelectLocalFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    e.target.value = '';
    if (file) {
      setLocalFile(file);
      setStatusMsg(null);
    }
  };

  const handleDropLocalFile = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      setLocalFile(file);
      setStatusMsg(null);
    }
  };

  const handleConfirmLocalImport = async () => {
    if (!localFile) {
      setStatusMsg('请先选择或拖入一张本地地图/卫星截图（PNG / JPG / WebP）。');
      return;
    }
    setCapturing(true);
    setStatusMsg(null);
    try {
      await onCaptureMapLayer({
        location: currentLocation,
        file: localFile,
        metersPerPixel: metersPerPx,
      });
      setLocalFile(null);
      onClose();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : '本地截图导入失败');
    } finally {
      setCapturing(false);
    }
  };

  const handleCaptureOnline = async () => {
    setCapturing(true);
    setStatusMsg(null);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = VIEW_W;
      canvas.height = VIEW_H;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('浏览器不支持 Canvas 截屏');
      ctx.fillStyle = '#f3efe6';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);

      let loadedCount = 0;
      await Promise.all(
        tiles.map(
          (tile) =>
            new Promise<void>((resolve) => {
              const img = new Image();
              img.onload = () => {
                ctx.drawImage(img, tile.left, tile.top, TILE_SIZE, TILE_SIZE);
                loadedCount += 1;
                resolve();
              };
              img.onerror = () => resolve();
              img.src = tile.url;
            }),
        ),
      );

      if (loadedCount === 0) {
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1;
        for (let x = 0; x <= VIEW_W; x += 45) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, VIEW_H);
          ctx.stroke();
        }
        for (let y = 0; y <= VIEW_H; y += 45) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(VIEW_W, y);
          ctx.stroke();
        }
        ctx.fillStyle = '#475569';
        ctx.font = '12px sans-serif';
        ctx.fillText(
          `${address || '选址定位底图'} (${currentLocation.lat}, ${currentLocation.lng}) · Z${zoom}`,
          16,
          28,
        );
      }

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png'),
      );
      if (!blob) throw new Error('地图截图生成失败');
      const file = new File(
        [blob],
        `map-${currentLocation.lat.toFixed(4)}-${currentLocation.lng.toFixed(4)}-z${zoom}.png`,
        { type: 'image/png' },
      );
      await onCaptureMapLayer({
        location: currentLocation,
        file,
        metersPerPixel: metersPerPx,
      });
      onClose();
    } catch (err) {
      setStatusMsg(
        err instanceof Error
          ? `${err.message}；可切换到“本地地图截图导入”或点击“仅保存选址坐标”。`
          : '地图截图生成失败，可切换到“本地地图截图导入”或点击“仅保存选址坐标”。',
      );
    } finally {
      setCapturing(false);
    }
  };

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[100] flex items-center justify-center bg-ink/40 p-4 backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        aria-label="地图选址与底图截取"
      >
        <div className="flex max-h-[92vh] w-full max-w-[640px] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl">
          <div className="flex shrink-0 items-center justify-between border-b border-line bg-surface-2/70 px-4 py-3">
            <div className="flex items-center gap-2">
              <IconMapPin size={15} className="text-accent" />
              <div>
                <h2 className="text-[13.5px] font-semibold text-ink">地图选址与底图导入</h2>
                <p className="text-[11px] text-muted">
                  提供在线地图选点截屏（含自定义高速图源）与本地高清截图导入双路径，按需任选
                </p>
              </div>
            </div>
            <Button size="sm" variant="ghost" aria-label="关闭地图选址" onClick={onClose}>
              <IconClose size={14} />
            </Button>
          </div>

          <div className="grid gap-3 overflow-y-auto p-4">
          {/* 双路径主切换 */}
          <div
            className="grid grid-cols-2 gap-1.5 rounded-[10px] border border-line bg-surface-2/70 p-1"
            role="tablist"
            aria-label="底图获取方式"
          >
            <button
              type="button"
              role="tab"
              aria-selected={route === 'online'}
              onClick={() => {
                setRoute('online');
                setStatusMsg(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-[7px] px-3 py-1.5 text-[11.5px] font-medium transition-colors ${
                route === 'online'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-muted hover:text-ink'
              }`}
            >
              <IconMapPin size={13} />
              <span>路线 1：在线地图选点截屏</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={route === 'local'}
              onClick={() => {
                setRoute('local');
                setStatusMsg(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-[7px] px-3 py-1.5 text-[11.5px] font-medium transition-colors ${
                route === 'local'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-muted hover:text-ink'
              }`}
            >
              <IconCamera size={13} />
              <span>路线 2：本地地图截图导入</span>
            </button>
          </div>

          {/* 公共地名定位与快捷城市 */}
          <div className="flex flex-wrap items-center gap-1.5">
            <Input
              className="min-w-[200px] flex-1"
              placeholder="输入地名或路名搜索，例如：上海西岸艺术中心"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSearch();
              }}
            />
            <Button size="sm" onClick={() => void handleSearch()} disabled={searching}>
              <IconSearch size={13} />
              <span>{searching ? '搜索中…' : '定位'}</span>
            </Button>
            {route === 'online' ? (
              <div className="flex rounded-[8px] border border-line bg-surface-2 p-0.5 text-[11px]">
                {(
                  [
                    ['osm', '标准地图'],
                    ['satellite', '卫星影像'],
                    ['custom', '自定义图源'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setStyle(key);
                      setStatusMsg(null);
                    }}
                    className={`rounded-[6px] px-2 py-0.5 ${
                      style === key ? 'bg-surface font-medium text-ink shadow-xs' : 'text-muted'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {searchResults.length > 1 ? (
            <div className="flex flex-wrap gap-1 text-[10.5px]">
              {searchResults.map((item, idx) => (
                <button
                  key={`${item.lat}-${item.lng}-${idx}`}
                  type="button"
                  onClick={() => applySearchItem(item)}
                  className="max-w-[260px] truncate rounded-md border border-line bg-surface-2 px-2 py-0.5 text-muted hover:border-accent hover:text-ink"
                >
                  {item.displayName}
                </button>
              ))}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-1 text-[10.5px] text-muted">
            <span>快捷锚点：</span>
            {QUICK_CITIES.map((city) => (
              <button
                key={city.label}
                type="button"
                onClick={() => {
                  setLat(city.lat);
                  setLng(city.lng);
                  setAddress(city.label);
                }}
                className="rounded-full border border-line bg-surface-2 px-2 py-0.5 hover:border-accent hover:text-ink"
              >
                {city.label}
              </button>
            ))}
          </div>

          {route === 'online' ? (
            <>
              {style === 'custom' ? (
                <div className="grid gap-1.5 rounded-[8px] border border-line bg-surface-2/60 p-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Input
                      aria-label="自定义瓦片模板"
                      className="min-w-[240px] flex-1 text-[11px]"
                      placeholder="支持公网 https:// 或内网 http:// 自建瓦片模板，含 {z}/{x}/{y}"
                      value={customTileDraft}
                      onChange={(e) => setCustomTileDraft(e.target.value)}
                    />
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={savingCustomTile}
                      onClick={() => void handleSaveCustomTile()}
                    >
                      {savingCustomTile ? '保存中…' : '保存为本机图源'}
                    </Button>
                    <Button
                      size="sm"
                      disabled={testingCustomTile}
                      onClick={() => void handleTestCustomTile()}
                    >
                      {testingCustomTile ? '测试中…' : '测试连通'}
                    </Button>
                  </div>
                  {adminRequired ? (
                    <div className="flex items-center gap-1.5">
                      <Input
                        type="password"
                        aria-label="管理员令牌"
                        className="flex-1 text-[11px]"
                        placeholder="服务端已启用管理员鉴权，请输入 ARCHAI_ADMIN_TOKEN（仅当前标签页有效）"
                        value={adminToken}
                        onChange={(e) => setAdminToken(e.target.value)}
                      />
                    </div>
                  ) : null}
                  <p className="text-[10px] text-faint">
                    当前生效：{
                      serverTileSource === 'settings'
                        ? '本机已保存图源（支持内网/HTTP，无需改 .env）'
                        : serverTileSource === 'env'
                          ? '服务端 .env（ARCHAI_MAP_TILE_URL）'
                          : '尚未配置自定义图源'
                    }
                    {adminRequired ? ' · 已启用管理员鉴权' : ''}
                  </p>
                </div>
              ) : null}

              <div
                className="relative mx-auto overflow-hidden rounded-lg border border-line bg-surface-2 select-none touch-none cursor-crosshair"
                style={{ width: VIEW_W, height: VIEW_H, maxWidth: '100%' }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
              >
                {tiles.map((tile) => (
                  <img
                    key={tile.key}
                    src={tile.url}
                    alt=""
                    draggable={false}
                    className="pointer-events-none absolute max-w-none"
                    style={{ left: tile.left, top: tile.top, width: TILE_SIZE, height: TILE_SIZE }}
                  />
                ))}
                {/* 中心准星 */}
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="relative h-8 w-8">
                    <span className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-accent" />
                    <span className="absolute left-0 top-1/2 h-px w-full -translate-y-1/2 bg-accent" />
                    <span className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-accent shadow" />
                  </div>
                </div>
                {/* 缩放按钮 */}
                <div
                  className="absolute right-2 top-2 flex flex-col gap-1"
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <Button
                    size="sm"
                    className="h-7 w-7 px-0"
                    onClick={() => setZoom((z) => Math.min(19, z + 1))}
                    aria-label="放大地图"
                  >
                    +
                  </Button>
                  <Button
                    size="sm"
                    className="h-7 w-7 px-0"
                    onClick={() => setZoom((z) => Math.max(13, z - 1))}
                    aria-label="缩小地图"
                  >
                    −
                  </Button>
                </div>
                <div className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-surface/90 px-2 py-0.5 text-[10.5px] text-ink shadow-xs backdrop-blur">
                  Z{zoom} · 比例 {Math.round(metersPerPx * 1000) / 1000} m/px · 视野约{' '}
                  {Math.round(VIEW_W * metersPerPx)}×{Math.round(VIEW_H * metersPerPx)} m
                </div>
              </div>
            </>
          ) : (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleDropLocalFile}
              className="grid gap-2.5 rounded-lg border border-dashed border-line-strong bg-surface-2/50 p-4 text-center"
            >
              <input
                ref={localFileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={handleSelectLocalFile}
              />
              {localPreviewUrl && localFile ? (
                <div className="grid gap-2">
                  <img
                    src={localPreviewUrl}
                    alt="本地地图截图预览"
                    className="mx-auto max-h-[210px] rounded-md border border-line object-contain"
                  />
                  <div className="flex items-center justify-center gap-2 text-[11px] text-muted">
                    <span className="truncate font-medium text-ink">{localFile.name}</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => localFileInputRef.current?.click()}
                    >
                      重新选择
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="grid justify-items-center gap-2 py-6">
                  <IconCamera size={22} className="text-accent" />
                  <p className="text-[12px] font-medium text-ink">
                    拖放本地高清地图/卫星截图到此处，或点击选择文件
                  </p>
                  <p className="max-w-[420px] text-[10.5px] leading-relaxed text-muted">
                    适用于离线环境或你已用百度/高德/天地图/Google Earth 截好的高清图。导入后会自动记录下方经纬度（用于日照分析），也可在画布用「两点校准」精校比例尺。
                  </p>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => localFileInputRef.current?.click()}
                  >
                    选择本地截图（PNG / JPG / WebP）
                  </Button>
                </div>
              )}
              <div className="flex items-center justify-center gap-2 text-[10.5px] text-muted">
                <span>参考缩放级别（估算初始比例）：</span>
                <select
                  aria-label="本地截图参考缩放级别"
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  className="rounded border border-line bg-surface px-1.5 py-0.5 text-[11px] text-ink"
                >
                  {[14, 15, 16, 17, 18, 19].map((z) => (
                    <option key={z} value={z}>
                      Z{z}（约 {Math.round(mercatorMetersPerPixel(lat, z) * 100) / 100} m/px）
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label htmlFor="map-lat">纬度（°N）</Label>
              <Input
                id="map-lat"
                type="number"
                step="0.0001"
                value={lat}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v >= -85 && v <= 85) setLat(v);
                }}
              />
            </div>
            <div>
              <Label htmlFor="map-lng">经度（°E）</Label>
              <Input
                id="map-lng"
                type="number"
                step="0.0001"
                value={lng}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v >= -180 && v <= 180) setLng(v);
                }}
              />
            </div>
            <div>
              <Label htmlFor="map-address">地点名称</Label>
              <Input
                id="map-address"
                placeholder="例如：滨江南侧地块"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </div>
          </div>

          {statusMsg ? (
            <p className="rounded-[8px] bg-warning-soft/50 px-2.5 py-1.5 text-[11px] text-warning">
              {statusMsg}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
            <Button size="sm" variant="ghost" onClick={onClose}>
              取消
            </Button>
            <Button
              size="sm"
              disabled={busy || capturing}
              onClick={() => {
                onSaveLocationOnly(currentLocation);
                onClose();
              }}
            >
              仅保存选址坐标
            </Button>
            {route === 'online' ? (
              <Button
                size="sm"
                variant="primary"
                disabled={busy || capturing}
                onClick={() => void handleCaptureOnline()}
              >
                {capturing ? '截取并配准中…' : '保存选址并截取为底图'}
              </Button>
            ) : (
              <Button
                size="sm"
                variant="primary"
                disabled={busy || capturing || !localFile}
                onClick={() => void handleConfirmLocalImport()}
              >
                {capturing ? '导入配准中…' : '导入截图并保存选址'}
              </Button>
            )}
          </div>
        </div>
      </div>
      </div>
    </ModalPortal>
  );
}

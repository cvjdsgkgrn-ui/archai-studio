// 场地地图瓦片与地名搜索同源代理服务：
// 1. 瓦片走服务端同源转发 + 内存 LRU 缓存，彻底消除浏览器 Canvas 截屏的 CORS 污染风险；
// 2. 支持标准 OSM / Esri 卫星影像 / 自定义图源：
//    - 通过本机设置持久化保存（settings.json）或 .env ARCHAI_MAP_TILE_URL 配置的图源支持内网/HTTP 自建瓦片服务；
//    - GET 查询参数透传的临时模板仅允许公网 HTTPS，防止未授权 GET SSRF；
// 3. 地名搜索在 Nominatim 不可达或超时时自动降级到内置中国主要城市与地标索引。
import { HttpError, badRequest } from '../../common/http-error.js';
import { isAdminAuthRequired } from '../../common/admin-guard.js';

export type MapTileSource = 'osm' | 'satellite' | 'custom';

export interface MapTileResult {
  buffer: Buffer;
  contentType: string;
  cached: boolean;
}

export interface MapSearchResult {
  lat: number;
  lng: number;
  displayName: string;
  source: 'nominatim' | 'builtin';
}

export interface MapProxyConfigView {
  customTileUrl: string;
  hasEnvCustomTile: boolean;
  activeSource: 'settings' | 'env' | 'none';
  adminRequired: boolean;
}

export interface MapSettingsStore {
  all(): Record<string, unknown>;
  update(patch: Record<string, unknown>): Record<string, unknown>;
}

interface CacheEntry {
  buffer: Buffer;
  contentType: string;
  expiresAt: number;
}

const MAX_CACHE_ENTRIES = 256;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const TILE_TIMEOUT_MS = 6000;
const SEARCH_TIMEOUT_MS = 5000;
const USER_AGENT = 'ArchAI-Studio/1.2 (local-site-map-proxy)';

const ALLOWED_SOURCES = new Set<MapTileSource>(['osm', 'satellite', 'custom']);

const BUILTIN_PLACES: ReadonlyArray<{
  name: string;
  aliases: readonly string[];
  lat: number;
  lng: number;
}> = [
  { name: '上海 · 外滩', aliases: ['上海', '外滩', '黄浦', 'shanghai', 'bund'], lat: 31.2397, lng: 121.4905 },
  { name: '上海 · 陆家嘴', aliases: ['陆家嘴', '浦东', 'lujiazui'], lat: 31.2397, lng: 121.4998 },
  { name: '上海 · 西岸艺术中心', aliases: ['西岸', '徐汇滨江', 'west bund'], lat: 31.1636, lng: 121.4581 },
  { name: '北京 · 国贸 CBD', aliases: ['北京', '国贸', '朝阳', 'beijing', 'cbd'], lat: 39.9087, lng: 116.4605 },
  { name: '北京 · 中关村', aliases: ['中关村', '海淀', 'zhongguancun'], lat: 39.9834, lng: 116.3168 },
  { name: '北京 · 望京', aliases: ['望京', 'wangjing'], lat: 39.9968, lng: 116.4706 },
  { name: '深圳 · 福田中心区', aliases: ['深圳', '福田', 'shenzhen', 'futian'], lat: 22.5431, lng: 114.0579 },
  { name: '深圳 · 前海', aliases: ['前海', '南山', 'qianhai', 'nanshan'], lat: 22.5214, lng: 113.8981 },
  { name: '广州 · 珠江新城', aliases: ['广州', '珠江新城', '天河', 'guangzhou'], lat: 23.1192, lng: 113.3215 },
  { name: '杭州 · 西湖', aliases: ['杭州', '西湖', 'hangzhou', 'west lake'], lat: 30.259, lng: 120.149 },
  { name: '杭州 · 钱江新城', aliases: ['钱江新城', '滨江', 'qianjiang'], lat: 30.2462, lng: 120.2121 },
  { name: '成都 · 太古里', aliases: ['成都', '太古里', '春熙路', 'chengdu'], lat: 30.653, lng: 104.0815 },
  { name: '成都 · 天府新区', aliases: ['天府新区', '高新区', 'tianfu'], lat: 30.453, lng: 104.072 },
  { name: '南京 · 新街口', aliases: ['南京', '新街口', 'nanjing'], lat: 32.0415, lng: 118.7841 },
  { name: '武汉 · 汉口江滩', aliases: ['武汉', '汉口', '光谷', 'wuhan'], lat: 30.5928, lng: 114.3055 },
  { name: '西安 · 大雁塔 / 曲江', aliases: ['西安', '大雁塔', '曲江', 'xian'], lat: 34.2197, lng: 108.964 },
  { name: '苏州 · 金鸡湖', aliases: ['苏州', '金鸡湖', '工业园区', 'suzhou'], lat: 31.3168, lng: 120.7086 },
  { name: '重庆 · 解放碑', aliases: ['重庆', '解放碑', '渝中', 'chongqing'], lat: 29.5572, lng: 106.577 },
  { name: '天津 · 五大道', aliases: ['天津', '五大道', 'tianjin'], lat: 39.1124, lng: 117.2059 },
  { name: '青岛 · 五四广场', aliases: ['青岛', '五四广场', 'qingdao'], lat: 36.0662, lng: 120.3826 },
  { name: '厦门 · 鼓浪屿 / 鹭江', aliases: ['厦门', '鼓浪屿', 'xiamen'], lat: 24.4478, lng: 118.0672 },
  { name: '长沙 · 五一广场', aliases: ['长沙', '五一广场', 'changsha'], lat: 28.1965, lng: 112.9765 },
  { name: '郑州 · 郑东新区', aliases: ['郑州', '郑东新区', 'zhengzhou'], lat: 34.7732, lng: 113.7327 },
  { name: '合肥 · 政务区', aliases: ['合肥', '政务区', 'hefei'], lat: 31.8206, lng: 117.2272 },
  { name: '宁波 · 三江口', aliases: ['宁波', '三江口', 'ningbo'], lat: 29.8739, lng: 121.5594 },
  { name: '无锡 · 太湖新城', aliases: ['无锡', '太湖', 'wuxi'], lat: 31.4912, lng: 120.3119 },
  { name: '济南 · 泉城广场', aliases: ['济南', '泉城', 'jinan'], lat: 36.6612, lng: 117.0204 },
  { name: '福州 · 三坊七巷', aliases: ['福州', '三坊七巷', 'fuzhou'], lat: 26.0825, lng: 119.2965 },
  { name: '昆明 · 翠湖', aliases: ['昆明', '翠湖', 'kunming'], lat: 25.0488, lng: 102.7037 },
  { name: '大连 · 星海广场', aliases: ['大连', '星海广场', 'dalian'], lat: 38.8825, lng: 121.5868 },
  { name: '沈阳 · 青年大街', aliases: ['沈阳', 'shenyang'], lat: 41.7968, lng: 123.4315 },
  { name: '香港 · 中环', aliases: ['香港', '中环', 'hong kong'], lat: 22.2819, lng: 114.1581 },
];

function isBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 192 && b === 168) ||
      (a === 172 && b >= 16 && b <= 31)
    ) {
      return true;
    }
  }
  return false;
}

export function validateCustomTileTemplate(
  rawTemplate: string,
  allowLocalHttp = false,
): string {
  const tpl = rawTemplate.trim();
  if (!tpl) {
    throw badRequest('请先填写自定义瓦片 URL 模板，或在 .env 中配置 ARCHAI_MAP_TILE_URL');
  }
  if (tpl.length > 400) {
    throw badRequest('自定义瓦片 URL 模板过长');
  }
  if (!tpl.includes('{z}') || !tpl.includes('{x}') || !tpl.includes('{y}')) {
    throw badRequest('自定义瓦片模板必须包含 {z}、{x}、{y} 占位符');
  }
  const probe = tpl
    .replaceAll('{z}', '15')
    .replaceAll('{x}', '100')
    .replaceAll('{y}', '100');
  let parsed: URL;
  try {
    parsed = new URL(probe);
  } catch {
    throw badRequest('自定义瓦片 URL 模板格式不合法');
  }
  if (parsed.protocol !== 'https:' && !(allowLocalHttp && parsed.protocol === 'http:')) {
    throw badRequest('临时自定义瓦片仅支持 https://；内网/HTTP 自建图源请先点“保存为本机图源”');
  }
  if (!allowLocalHttp && isBlockedHost(parsed.hostname)) {
    throw badRequest('临时查询参数不允许指向本机或内网地址；内网图源请先点“保存为本机图源”');
  }
  return tpl;
}

export function buildUpstreamTileUrl(
  source: MapTileSource,
  z: number,
  x: number,
  y: number,
  options?: { queryTemplate?: string; savedTemplate?: string },
): string {
  if (source === 'custom') {
    const queryTpl = options?.queryTemplate?.trim();
    const savedTpl = options?.savedTemplate?.trim();
    const envTpl = process.env.ARCHAI_MAP_TILE_URL?.trim() || '';
    const validated = queryTpl
      ? validateCustomTileTemplate(queryTpl, false)
      : savedTpl
        ? validateCustomTileTemplate(savedTpl, true)
        : validateCustomTileTemplate(envTpl, true);
    return validated
      .replaceAll('{z}', String(z))
      .replaceAll('{x}', String(x))
      .replaceAll('{y}', String(y));
  }
  if (source === 'satellite') {
    return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
  }
  return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
}

export class SiteMapProxyService {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(
    private readonly fetchImpl: typeof fetch = globalThis.fetch,
    private readonly settings?: MapSettingsStore,
  ) {}

  private readSavedTemplate(): string {
    if (!this.settings) return '';
    const all = this.settings.all();
    const map = all.map as { customTileUrl?: unknown } | undefined;
    return typeof map?.customTileUrl === 'string' ? map.customTileUrl.trim() : '';
  }

  getConfig(): MapProxyConfigView {
    const saved = this.readSavedTemplate();
    const hasEnvCustomTile = Boolean(process.env.ARCHAI_MAP_TILE_URL?.trim());
    return {
      customTileUrl: saved,
      hasEnvCustomTile,
      activeSource: saved ? 'settings' : hasEnvCustomTile ? 'env' : 'none',
      adminRequired: isAdminAuthRequired(),
    };
  }

  saveConfig(rawTemplate: string | undefined): MapProxyConfigView {
    const trimmed = (rawTemplate ?? '').trim();
    if (trimmed) {
      validateCustomTileTemplate(trimmed, true);
    }
    if (this.settings) {
      this.settings.update({ map: { customTileUrl: trimmed } });
    }
    // 清理旧 custom 缓存，避免切图源后命中旧瓦片
    for (const key of Array.from(this.cache.keys())) {
      if (key.startsWith('custom:')) this.cache.delete(key);
    }
    return this.getConfig();
  }

  async testTile(
    sourceRaw: string | undefined,
    templateRaw?: string | undefined,
  ): Promise<{ ok: boolean; latencyMs: number; bytes?: number; contentType?: string; error?: string }> {
    const start = Date.now();
    try {
      const res = await this.fetchTile(sourceRaw ?? 'custom', '15', '27440', '13373', templateRaw);
      return {
        ok: true,
        latencyMs: Math.max(1, Date.now() - start),
        bytes: res.buffer.byteLength,
        contentType: res.contentType,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Math.max(1, Date.now() - start),
        error: err instanceof Error ? err.message : '瓦片连通性测试失败',
      };
    }
  }

  async fetchTile(
    sourceRaw: string | undefined,
    zRaw: string | undefined,
    xRaw: string | undefined,
    yRaw: string | undefined,
    templateRaw?: string | undefined,
  ): Promise<MapTileResult> {
    const source = (sourceRaw ?? 'osm') as MapTileSource;
    if (!ALLOWED_SOURCES.has(source)) {
      throw badRequest(`不支持的地图图源：${String(sourceRaw)}`);
    }
    const z = Number(zRaw);
    const x = Number(xRaw);
    const y = Number(yRaw);
    if (!Number.isInteger(z) || z < 0 || z > 19) {
      throw badRequest('缩放级别 z 必须是 0~19 的整数');
    }
    const maxTile = 2 ** z - 1;
    if (!Number.isInteger(x) || x < 0 || x > maxTile || !Number.isInteger(y) || y < 0 || y > maxTile) {
      throw badRequest(`瓦片坐标 (x, y) 超出 z=${z} 合法范围 [0, ${maxTile}]`);
    }

    const url = buildUpstreamTileUrl(source, z, x, y, {
      queryTemplate: templateRaw,
      savedTemplate: this.readSavedTemplate(),
    });
    const key = `${source}:${url}`;
    const now = Date.now();
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > now) {
      this.cache.delete(key);
      this.cache.set(key, cached);
      return { buffer: cached.buffer, contentType: cached.contentType, cached: true };
    }
    if (cached) this.cache.delete(key);

    let resp: Response;
    try {
      resp = await this.fetchImpl(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'image/png,image/jpeg,image/*,*/*;q=0.8',
        },
        signal: AbortSignal.timeout(TILE_TIMEOUT_MS),
      });
    } catch {
      throw new HttpError(
        502,
        `地图瓦片图源（${source}）暂不可达，请切换图源或使用本地底图导入`,
      );
    }

    if (!resp.ok) {
      throw new HttpError(502, `地图瓦片图源（${source}）返回 ${resp.status}`);
    }

    const contentType = resp.headers.get('content-type') || 'image/png';
    const arr = await resp.arrayBuffer();
    const buffer = Buffer.from(arr);
    if (buffer.byteLength === 0) {
      throw new HttpError(502, '地图瓦片响应为空');
    }

    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) this.cache.delete(oldestKey);
    }
    this.cache.set(key, {
      buffer,
      contentType,
      expiresAt: now + CACHE_TTL_MS,
    });

    return { buffer, contentType, cached: false };
  }

  async searchPlace(queryRaw: string | undefined): Promise<{ results: MapSearchResult[] }> {
    const query = (queryRaw ?? '').trim();
    if (!query) {
      throw badRequest('请输入要搜索的地名或路名');
    }
    if (query.length > 120) {
      throw badRequest('搜索词过长');
    }

    const builtinMatches = this.matchBuiltin(query);

    try {
      const resp = await this.fetchImpl(
        `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(query)}`,
        {
          headers: {
            'User-Agent': USER_AGENT,
            'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.5',
          },
          signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
        },
      );
      if (resp.ok) {
        const rows = (await resp.json()) as Array<{
          lat?: string;
          lon?: string;
          display_name?: string;
        }>;
        const parsed: MapSearchResult[] = [];
        for (const r of rows) {
          const lat = Number(r.lat);
          const lng = Number(r.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
          parsed.push({
            lat: Math.round(lat * 100000) / 100000,
            lng: Math.round(lng * 100000) / 100000,
            displayName: (r.display_name || query).slice(0, 120),
            source: 'nominatim',
          });
        }
        if (parsed.length > 0) {
          return { results: parsed };
        }
      }
    } catch {
      // 上游超时或断网时平滑降级到内置城市与地标索引
    }

    return { results: builtinMatches };
  }

  private matchBuiltin(query: string): MapSearchResult[] {
    const q = query.toLowerCase();
    const hits = BUILTIN_PLACES.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.aliases.some((alias) => alias.toLowerCase().includes(q) || q.includes(alias.toLowerCase())),
    );
    return hits.slice(0, 5).map((p) => ({
      lat: p.lat,
      lng: p.lng,
      displayName: p.name,
      source: 'builtin' as const,
    }));
  }
}

import { describe, expect, it, vi } from 'vitest';
import {
  SiteMapProxyService,
  buildUpstreamTileUrl,
  validateCustomTileTemplate,
} from '../../packages/api/src/modules/site/site-map-proxy.service.js';

describe('SiteMapProxyService', () => {
  it('校验图源白名单、瓦片坐标范围与自定义模板 SSRF 防护', async () => {
    const svc = new SiteMapProxyService();
    await expect(svc.fetchTile('evil', '15', '10', '10')).rejects.toMatchObject({ statusCode: 400 });
    await expect(svc.fetchTile('osm', '25', '0', '0')).rejects.toMatchObject({ statusCode: 400 });
    await expect(svc.fetchTile('osm', '2', '4', '0')).rejects.toMatchObject({ statusCode: 400 });
    await expect(svc.fetchTile('osm', '2', '-1', '0')).rejects.toMatchObject({ statusCode: 400 });
    expect(() => buildUpstreamTileUrl('custom', 15, 1, 1, '')).toThrow();
    expect(() => validateCustomTileTemplate(['https:', '', '127.0.0.1', '{z}', '{x}', '{y}.png'].join('/'), false)).toThrow();
    expect(() => validateCustomTileTemplate(['https:', '', 'localhost', '{z}', '{x}', '{y}.png'].join('/'), false)).toThrow();
    expect(() => validateCustomTileTemplate(['https:', '', '192.168.1.2', '{z}', '{x}', '{y}.png'].join('/'), false)).toThrow();
    expect(() => validateCustomTileTemplate(['http:', '', 'tile.openstreetmap.org', '{z}', '{x}', '{y}.png'].join('/'), false)).toThrow();
    expect(() => validateCustomTileTemplate(['https:', '', 'tile.openstreetmap.org', '{z}', '{x}.png'].join('/'), false)).toThrow();
    expect(buildUpstreamTileUrl('osm', 15, 1, 2)).toContain('/15/1/2.png');
    expect(buildUpstreamTileUrl('satellite', 15, 1, 2)).toContain('/15/2/1');
  });

  it('同源代理转发瓦片并命中内存 LRU 缓存，第二次请求不重复打上游', async () => {
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const fetchMock = vi.fn(async () =>
      new Response(pngBytes, {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      }),
    );
    const svc = new SiteMapProxyService(fetchMock as unknown as typeof fetch);

    const first = await svc.fetchTile('osm', '17', '109760', '53495');
    expect(first.cached).toBe(false);
    expect(first.contentType).toBe('image/png');
    expect(first.buffer.byteLength).toBe(8);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const second = await svc.fetchTile('osm', '17', '109760', '53495');
    expect(second.cached).toBe(true);
    expect(second.buffer.equals(first.buffer)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('上游瓦片不可达时返回 502 错误码而非未捕获异常', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('network down');
    });
    const svc = new SiteMapProxyService(fetchMock as unknown as typeof fetch);
    await expect(svc.fetchTile('satellite', '16', '100', '200')).rejects.toMatchObject({
      statusCode: 502,
    });
  });

  it('地名搜索在上游不可达时平滑降级到内置中国主要城市地标索引', async () => {
    const failingFetch = vi.fn(async () => {
      throw new Error('timeout');
    });
    const svc = new SiteMapProxyService(failingFetch as unknown as typeof fetch);

    const { results } = await svc.searchPlace('上海西岸');
    expect(results.length).toBeGreaterThan(0);
    expect(results[0]!.source).toBe('builtin');
    expect(results[0]!.lat).toBeGreaterThan(31);
    expect(results[0]!.lng).toBeGreaterThan(121);
  });

  it('地名搜索在 Nominatim 可达时返回在线精确结果', async () => {
    const okFetch = vi.fn(async () =>
      new Response(
        JSON.stringify([
          { lat: '31.16362', lon: '121.45814', display_name: '西岸艺术中心, 徐汇区, 上海市' },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const svc = new SiteMapProxyService(okFetch as unknown as typeof fetch);

    const { results } = await svc.searchPlace('西岸艺术中心');
    expect(results).toHaveLength(1);
    expect(results[0]!).toEqual({
      lat: 31.16362,
      lng: 121.45814,
      displayName: '西岸艺术中心, 徐汇区, 上海市',
      source: 'nominatim',
    });
  });

  it('通过本机设置保存的内网 HTTP 自定义图源可正常代理并通过连通性测试', async () => {
    const storeState: Record<string, unknown> = { map: { customTileUrl: '' } };
    const mockSettings = {
      all: () => storeState,
      update: (patch: Record<string, unknown>) => {
        storeState.map = { ...(storeState.map as Record<string, unknown>), ...(patch.map as Record<string, unknown>) };
        return storeState;
      },
    };
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const fetchMock = vi.fn(async () =>
      new Response(pngBytes, { status: 200, headers: { 'Content-Type': 'image/png' } }),
    );
    const svc = new SiteMapProxyService(fetchMock as unknown as typeof fetch, mockSettings);
    const lanTemplate = ['http:', '', '192.168.1.10:8080', 'tiles', '{z}', '{x}', '{y}.png'].join('/');

    // 显式保存到本机设置后允许内网 HTTP 自建图源
    const cfg = svc.saveConfig(lanTemplate);
    expect(cfg.activeSource).toBe('settings');
    expect(cfg.customTileUrl).toBe(lanTemplate);

    const probe = await svc.testTile('custom');
    expect(probe.ok).toBe(true);
    expect(probe.bytes).toBe(8);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 清空本机配置后恢复 none
    const cleared = svc.saveConfig('');
    expect(cleared.activeSource).toBe('none');
  });
});

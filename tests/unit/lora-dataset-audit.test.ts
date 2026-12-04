import { describe, expect, it } from 'vitest';
import {
  auditImages,
  MIN_IMAGE_SIDE,
  type ImageMeta,
} from '../../packages/core/src/lora/dataset-audit.js';

/** 构造一条图片元信息；bytes 不参与判定，给个默认值即可。 */
function img(path: string, width: number, height: number, bytes = 1024): ImageMeta {
  return { path, width, height, bytes };
}

/**
 * LoRA 数据集审计的判定口径。
 *
 * 这里的坑不在算法，而在「谁负责读盘」：core 是纯函数层，不会替调用方
 * 去猜文件尺寸。一旦把筛选挪到扫描侧，阈值就会散落两处，直方图和
 * total 也就对不上账。所以四条用例都只喂元信息，不碰文件系统。
 */
describe('auditImages（LoRA 数据集审计）', () => {
  it('空数组：全零，不产生重复也不产生直方图', () => {
    const result = auditImages([]);

    expect(result).toEqual({
      total: 0,
      ok: 0,
      tooSmall: 0,
      duplicatesByName: [],
      bySize: new Map(),
    });
  });

  it('全部合格：ok 等于 total，tooSmall 为 0', () => {
    const result = auditImages([
      img('/set/a.png', MIN_IMAGE_SIDE, MIN_IMAGE_SIDE),
      img('/set/b.png', 1024, 768),
      img('/set/c.png', 768, 1024),
    ]);

    expect(result.total).toBe(3);
    expect(result.ok).toBe(3);
    expect(result.tooSmall).toBe(0);
    expect(result.duplicatesByName).toEqual([]);
    expect(result.bySize).toEqual(
      new Map([
        ['512x512', 1],
        ['1024x768', 1],
        ['768x1024', 1],
      ]),
    );
  });

  it('任一边不足 512 就被筛掉（含 0 这类脏数据），直方图仍逐张记账', () => {
    const result = auditImages([
      img('/set/edge-ok.png', MIN_IMAGE_SIDE, MIN_IMAGE_SIDE),
      img('/set/wide-511.png', 511, 1024),
      img('/set/high-511.png', 1024, 511),
      img('/set/zero.png', 0, 0),
    ]);

    expect(result.total).toBe(4);
    expect(result.ok).toBe(1);
    expect(result.tooSmall).toBe(3);
    // 三个数恒等，调用方可以直接对账。
    expect(result.ok + result.tooSmall).toBe(result.total);
    // 不合格的张数不会从分辨率直方图里消失。
    expect(result.bySize.size).toBe(4);
    expect(result.bySize.get('511x1024')).toBe(1);
    expect(result.bySize.get('1024x511')).toBe(1);
  });

  it('同名（只看路径最后一段）且出现两次以上才计入，按码点升序', () => {
    const result = auditImages([
      img('/set/cat/001.png', 1024, 1024),
      img('/set/dog/001.png', 1024, 1024),
      // 反斜杠路径也要能取到最后一段，core 里没用 node:path。
      img('C:\\set\\bird\\001.png', 1024, 1024),
      img('/set/two/A.png', 1024, 1024),
      img('/set/other/A.png', 1024, 1024),
      img('/set/two/b.png', 1024, 1024),
      img('/set/other/b.png', 1024, 1024),
      // 只出现一次的名字不算重复。
      img('/set/two/unique.png', 1024, 1024),
    ]);

    expect(result.total).toBe(8);
    expect(result.ok).toBe(8);
    // '0'(48) < 'A'(65) < 'b'(98)，与 locale 无关。
    expect(result.duplicatesByName).toEqual(['001.png', 'A.png', 'b.png']);
  });
});

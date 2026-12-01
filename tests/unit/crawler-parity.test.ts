import { describe, expect, it } from 'vitest';
import { decodeEntities, htmlToText, extractTitle, extractContent, hostOf } from '@archai/core';
import fixture from '../fixtures/parity/crawler.json' with { type: 'json' };

/**
 * 网页抓取纯函数的对照基准快照。
 *
 * 这四个函数的结果直接决定抓到什么正文、什么标题。
 * 悄悄变了不会报错，只会让用户觉得「抓取质量变差了」——
 * 所以拿 legacy 的真实输出当基准逐条比对。
 */
type S = [string, string];
const F = fixture as { decode: S[]; text: S[]; title: S[]; content: S[]; host: S[] };

describe('网页抓取 · 对照基准', () => {
  it('decodeEntities 在每个样本上一致', () => {
    for (const [input, expected] of F.decode) {
      expect(decodeEntities(input), input.slice(0, 30)).toBe(expected);
    }
  });

  it('htmlToText 一致', () => {
    for (const [input, expected] of F.text) {
      expect(htmlToText(input), input.slice(0, 30)).toBe(expected);
    }
  });

  it('extractTitle 一致', () => {
    for (const [input, expected] of F.title) {
      expect(extractTitle(input), input.slice(0, 30)).toBe(expected);
    }
  });

  it('extractContent 一致', () => {
    for (const [input, expected] of F.content) {
      expect(extractContent(input), input.slice(0, 30)).toBe(expected);
    }
  });

  it('hostOf 一致（含大小写与端口）', () => {
    for (const [input, expected] of F.host) {
      expect(hostOf(input), input).toBe(expected);
    }
  });
});

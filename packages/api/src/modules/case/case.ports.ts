// 案例模块的两个外部端口：AI 打分、网页抓取。
//
// 都做成接口而不是直接 import 实现：
//   1. core 不碰 IO，这两个能力必须由 api 注入；
//   2. P5 接真实 AI、P4 后接抓取时，只换实现，不动服务结构；
//   3. 测试能注入假实现，不必起网络。
export interface CaseAiPort {
  isOffline(): boolean;
  classify(input: {
    source: string;
    shapeLabels: string[];
    functionLabels: string[];
  }): Promise<{ shape?: unknown; function?: unknown; confidence?: unknown; reason?: unknown } | null>;
}

export interface CaseCrawlerPort {
  fetchCase(url: string): Promise<{
    title: string;
    url: string;
    source: string;
    content: string;
    description?: string;
    images: { src: string; alt?: string; context?: string }[];
  }>;
}
/**
 * 图片入库端口：抓取到的图片交给 ImageService 处理。
 * 案例模块只管「有没有抓到」，去重/排序/归类是图片模块的事。
 */
export interface ImagePort {
  add(input: {
    projectId: number;
    caseId: number;
    src: string;
    alt?: string;
    context?: string;
  }): { duplicate: boolean };
}
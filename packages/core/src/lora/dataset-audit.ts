// LoRA 数据集审计的纯函数版本。
//
// 为什么不在这里读盘：core 是纯算法层，硬约束禁止 import Node IO（见 src/index.ts）。
// 扫描目录、取 width/height/bytes 都由调用方完成，本模块只做判定与聚合，
// 同样的输入永远得到同样的输出，可以直接单测。

/** 单张图片的元信息。由调用方扫描磁盘后填入，本模块不碰文件系统。 */
export interface ImageMeta {
  readonly path: string;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
}

/**
 * 审计结果。字段与调用方约定固定，不额外扩展。
 * total = ok + tooSmall，三个数恒等，方便调用方直接对账。
 */
export interface DatasetAudit {
  /** 参与审计的图片总数。 */
  readonly total: number;
  /** 合格张数：width >= 512 且 height >= 512。 */
  readonly ok: number;
  /** 不合格张数（含宽高为 NaN / 负数这类脏数据）。 */
  readonly tooSmall: number;
  /** 同名（只取路径最后一段）且出现两次以上的文件名，按码点升序排列。 */
  readonly duplicatesByName: readonly string[];
  /** 分辨率直方图，键为 "宽x高"，值为张数；按首次出现的顺序插入。 */
  readonly bySize: Map<string, number>;
}

/** 合格线：宽和高都不小于 512。 */
export const MIN_IMAGE_SIDE = 512;

/** 取路径最后一段作为文件名；同时兼容 / 与 \（core 不引 node:path）。 */
function baseName(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  const last = normalized.slice(normalized.lastIndexOf('/') + 1);
  // 以分隔符结尾的路径取不到名字时退回整串，避免多张图被当成同一个空名字。
  return last.length > 0 ? last : path;
}

/** 纯函数审计：只看入参的元信息，不读盘、不抛错、不改入参。 */
export function auditImages(images: readonly ImageMeta[]): DatasetAudit {
  let ok = 0;
  const nameCounts = new Map<string, number>();
  const bySize = new Map<string, number>();

  for (const image of images) {
    if (image.width >= MIN_IMAGE_SIDE && image.height >= MIN_IMAGE_SIDE) {
      ok += 1;
    }

    const name = baseName(image.path);
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);

    const sizeKey = `${image.width}x${image.height}`;
    bySize.set(sizeKey, (bySize.get(sizeKey) ?? 0) + 1);
  }

  // 用码点比较而不是 localeCompare：排序结果不随运行环境的语言设置变化。
  const duplicatesByName = [...nameCounts.entries()]
    .filter(([, count]) => count > 1)
    .map(([name]) => name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  return {
    total: images.length,
    ok,
    tooSmall: images.length - ok,
    duplicatesByName,
    bySize,
  };
}

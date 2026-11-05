// 建站专项图片提取预设（基于 2026-10-31 实测的站点结构快照）。
// HTML 结构会随站点改版变化；preset 用 pickTag 排除缩略图 + 域名过滤，规则集中在此便于维护。
//
// 已实测：
//  - ArchDaily 文章页：正文图 src 为 images.adsttc.com/.../medium_jpg|large_fr/xxx.jpg，
//    缩略图为 thumbs__img + thumb_jpg / newsletter 路径（需排除）。
//  - 谷德 gooood：正文图在 oss.gooood.cn/uploads/。
// 其余站点走通用启发式（排除缩略图关键词）。选择器均为快照，跨站点结构变化按通用降级。

export const PRESETS = {
  // 通用：排除缩略图/头像/图标，保留较大尺寸路径
  generic: {
    pickTag(tag) {
      const cls = /class="([^"]*)"/i.exec(tag)?.[1] || '';
      if (/avatar|thumb|logo|icon|emoji|sprite|spacer/i.test(cls)) return false;
      return true;
    },
  },
};

const URL_BY_HOST = {
  'www.archdaily.com': {
    others: ['images.adsttc.com'],
    pickTag(tag, src) {
      const cls = /class="([^"]*)"/i.exec(tag)?.[1] || '';
      const alt = /alt="([^"]*)"/i.exec(tag)?.[1] || '';
      // 排除缩略图：class 缩略 / URL 含 thumb_jpg / newsletter 小图 / logo
      if (/thumbs__img|b-lazy|avatar|logo/i.test(cls)) return false;
      if (/\/[a-z_]*(thumb|newsletter|small|smouse|crop)[a-z_]*\//i.test(src)) return false;
      // 有 data-nr-picture-id 或 alt 含“图像” 视为正文图（ArchDaily 特征）
      if (/data-nr-picture-id=/i.test(tag)) return true;
      return alt.length > 0;
    },
  },
  'www.archdaily.cn': {
    others: ['images.adsttc.com'],
    pickTag(tag, src) {
      const cls = /class="([^"]*)"/i.exec(tag)?.[1] || '';
      if (/thumbs__img|b-lazy|avatar|logo/i.test(cls)) return false;
      if (/\/[a-z_]*(thumb|newsletter|small|smouse|crop)[a-z_]*\//i.test(src)) return false;
      return true;
    },
  },
  'www.gooood.cn': {
    others: ['oss.gooood.cn'],
    pickTag(tag) {
      const cls = /class="([^"]*)"/i.exec(tag)?.[1] || '';
      if (/avatar|logo|icon/i.test(cls)) return false;
      return true;
    },
  },
};

export function presetFor(host) {
  if (!host) return PRESETS.generic;
  if (URL_BY_HOST[host]) {
    return { ...PRESETS.generic, ...URL_BY_HOST[host] };
  }
  return PRESETS.generic;
}

// 判断 src 是否属于该 host 允许的图片域名
export function allowedImageHosts(host) {
  if (!URL_BY_HOST[host]) return null;             // 通用：不做域名限制
  return ['*', ...(URL_BY_HOST[host].others || [])];
}
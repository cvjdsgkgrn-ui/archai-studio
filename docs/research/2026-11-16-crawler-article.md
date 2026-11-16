# 抓取先认文章：首页/列表页的保守拦截

- 日期：2026-11-16
- 对应 issue：[#15 抓取先认文章：贴首页不能抓回整站](https://github.com/cvjdsgkgrn-ui/archai-studio/issues/15)
- 实现：`server/src/services/crawler.mjs` `looksLikeIndexPage()`；测试 `test/crawler.test.mjs`

## 问题

演练里贴 gooood 首页，抓回标题「谷德设计网 - gooood」、正文 63 字、24 张站内 banner 与奖项图，全部进了案例图库。贴错一层就会把整站垃圾带进项目。

## 判定

只做保守判定，宁可放过，不误杀文章页：

```js
textLength < 500 && links >= 20 && (!hasArticle || genericTitle)
```

- `textLength`：`extractContent` 后的正文去空白长度；首页通常只有几十字。
- `links`：原始 HTML 里 `<a>` 的数量；首页/列表页通常 20+。
- `hasArticle`：HTML 里有 `<article>` 或 `<main>` 时，默认它是文章页（除非标题明显是站点名）。
- `genericTitle`：标题包含「首页 / 官网 / gooood / 谷德 / 设计网」。

命中后 `fetchCase` 直接抛出可操作提示，不落空案例、不抓图片：

> 这看起来是列表页/首页，不是单篇文章。请打开具体文章再复制链接（例如标题下的「阅读全文」）。

## 实测（2026-11-16）

- `https://www.gooood.cn/`：被拦截，提示如上（与演练现象一致）。
- `https://www.gooood.cn/jobs/job-bai-design-international`：通过，正文 14964 字、10 张图（招聘页也是文章级内容；项目文章同理）。
- `https://www.gooood.cn/en/`：被拦截（英文首页）。

## 边界

- **JS SPA / 需要登录的页面**：正文抓不到时也会命中「短正文」，提示「请给文章链接」是正确但不一定充分的反馈；后续可按站点 preset 增加选择器。
- **文章页里的 banner/广告图**：本票只保证「列表页不落库」；文章页图片仍走现有 `article/main` 主内容 + preset 过滤，没有做视觉模型判别。
- **短文章**：正文 <500 字且链接多的文章可能被误杀；阈值可随 preset 调整。
- **没有做**：自动从首页挑文章链接、正文密度算法、视觉识别。

## 测试

`test/crawler.test.mjs` 新增：

- 24 个导航链接 + 13 字正文 + 站点标题 → 识别为列表页；
- `<article>` + 800 字正文 → 不误杀。

## 下一步（若要继续）

1. 按站点 preset 提取「主内容容器 + 文章标题」选择器（gooood / ArchDaily 已有部分）；
2. 首页识别后返回 1–3 个候选文章链接，而不是只报错；
3. 文章页图片按「正文容器内 + 尺寸下限」过滤，替代全页 `<img>`。

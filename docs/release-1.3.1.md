# 1.3.1

1.3.0 把架子换掉之后，这一版是**第一个出安装包的版本**（1.3.0 只有源码）。
除了修复，它把 1.3.0 里只有源码的三块能力接了出来：回校、深化指令、统一错误信封。

---

## 新增

### 回校（POST /backcheck）

把现场复核值与设计值逐项对照，回答「这一层做出来跟图上差多少」。

两把尺子：

- **面积**：按比例判定（默认 5%），不看绝对值。
- **绝对偏差**：按毫米判定（默认 50 mm）。

判定全部在 `@archai/core`，控制器只做入参非空校验与响应包装。契约见
[docs/backcheck-api.md](backcheck-api.md)。

偏差文案有一个刻意的区分：**恰好相等写 `±0 mm`**（标称无偏差，方向不存在），
**取整后凑成 0 写 `0 mm`**（真有小偏差，只是没到显示精度）。绝不出现 `-0 mm`。
口径见 [docs/tolerance.md](tolerance.md)。

### 深化指令（archai-deepen/1）

交给建模软件的指令可以先过一遍 schema：

```bash
npm run deepen:export -- path/to/project.deepen.json          # 校验并输出规范化 JSON
npm run deepen:export -- path/to/project.deepen.json --check  # 只校验
```

通过时输出键序稳定的规范化 JSON（同样输入永远逐字节相同），失败时把 zod 错误打到
stderr 并退出 1。链路现状见 [docs/deepen-flow.md](deepen-flow.md)。

### 统一错误信封

API 的错误响应不再一处一个形状：`{ code, message, status, details? }`。
错误码对照与前端的处理方式见 [docs/api-error-codes.md](api-error-codes.md)。

---

## 修复

- **`formatDelta` 不再输出 `-0`**：原实现先取绝对值再补符号，恰好相等时会写出
  `-0 mm` 这种读起来像负偏差的东西。
- **阶段完成状态只有一处定义**：导航栏不再自己猜，`isComplete` / `countCompleted`
  只认 `done`，`needs-human` 不算完成。
- **文档区不再指向不存在的文件**：README 的文档索引改成只列与代码契约绑定的几篇。

---

## 测试

**442 项后端 + 14 项前端**（1.3.0 是 315 项）。新增的覆盖：

- 容差边界（正好等于阈值通过、超一点点不通过、负数阈值不算通过）
- 偏差文案（`±0` / `0` / 百分号贴数字 / 空单位不拖空格）
- 回校接口（一行不满足也返回 201，结论在行里，不是 HTTP 状态码）
- 深化 schema 往返（同样输入逐字节相同的输出）
- 错误信封（四个错误码到 HTTP 状态的映射）

---

## 已知限制

- **未签名**：两个包都没有代码签名。macOS 首次打开要右键「打开」，Windows 会弹
  SmartScreen，点「更多信息 → 仍要运行」。
- **macOS 只出 arm64**：Intel 机的 dmg 这一版没有出（1.1.2 那份还能下）。
- **在线账号仍没迁过来**：用自己填的 API Key。

### 窗口级验收做了什么

不只是「后端起得来」，而是把装好的 app 真的打开走了一遍：

- **装好的 app 双击启动**：Electron 起窗口、fork 出后端、写入 `server-info.json`，
  日志里 17 个模块与全部路由注册完成，无异常。
- **界面八阶段全部可进**：任务书 → 案例 → 辩论 → 分区 → 体块 → 风格 → 思维链 → 素材，
  每一页都渲染出真实内容，控制台 **0 个报错、0 个失败请求**。
- **真的算了一遍**：填任务书（观众厅 620㎡ / 门厅 320㎡ / 主舞台 400㎡ / 后台 180㎡，
  基地 60×40 m）→ 生成分区（6 个分区、面积与输入一致、未分配面积单列）→
  抬成体块（4 块、1 层、GFA 1518.8㎡、最高 3.6 m、FAR 0.63）。
- **导出逐个通了**：OBJ 1532 B、DXF 2219 B、IFC 5803 B、规则 6858 B、
  表皮 OBJ 155 KB（4 块共 1298 面）、导出摘要 534 B。
- **包与备份**：整库备份 132 KB zip、成果包 39 KB zip，都是可解压的真 zip。
- **更新检查**：`current 1.3.1 / latest 1.3.1 / hasUpdate false` —— 版本号读对了，
  不会再出现「开发版字符串导致永远显示已最新」。

![分区（打包产物内实测）](https://raw.githubusercontent.com/cvjdsgkgrn-ui/archai-studio/v1.3.1/docs/screenshots/23-zoning-131.png)

![体块（打包产物内实测）](https://raw.githubusercontent.com/cvjdsgkgrn-ui/archai-studio/v1.3.1/docs/screenshots/22-massing-131.png)

两张图都是在装好的 `.app` 里跑出来的，不是源码 dev server。

### 出包时修掉的两个问题

第一次打出来的 dmg 是坏的，实测才发现的，不是推断：

1. **后端起不来**：electron-builder 的 asar 只装 `main.mjs` 与 `package.json`，
   `extraResources` 只搬 `packages/*/dist` —— 没有 `node_modules`。
   fork 未打包的 `dist/main.js` 直接 `ERR_MODULE_NOT_FOUND: reflect-metadata`。
   现在 API 由 `scripts/bundle-api.mjs` 用 esbuild 打成 CJS 单文件，
   `better-sqlite3` 保持外部依赖（带 `.node`，靠 `__dirname` 找 prebuilds），
   由 `extraResources` 单独搬进 `Resources/node_modules`。
2. **版本号写死成 `2.0.0-dev`**：meta 与 update/check 报的都是这个字符串，
   发 1.3.1 的包也永远显示「已是最新」。现在 `packages/api/src/version.ts`
   运行时读根 `package.json`，一处可改。

验证方式：挂载 dmg、直接从 `.app` 里跑后端，以及在 Windows 上从
`win-unpacked\resources` 里跑同一份 bundle —— 两边都 `health=200`、
`meta.version=1.3.1`、首页返回真实 HTML。

---

## 从 1.1.2 / 1.3.0 升上来

覆盖安装即可。1.1.2 的用户第一次启动会自动把 `server/data/` 的库备份到
`data/backups/`，然后读旧库。1.3.0 源码版的数据目录不变。

# 桌面安装包

把 ArchAI Studio 打成双击即用的安装包：**macOS 出 `.dmg`，Windows 出 `.exe`（NSIS）**。

应用里内置本地服务与前端，用户不需要装 Node、不需要开终端。数据写到系统用户目录（`app.getPath('userData')/data`），不写进 app 包。

## 出包

**先构建、再打包。** 少一步就是一个装得上但起不来的包。

```bash
# 仓库根
npm ci
npm run build              # core / api / web 三份 dist
node scripts/bundle-api.mjs  # 把 API 打成 bundle.cjs（下一步要 fork 它）

# desktop
cd desktop
npm install

# macOS（Apple Silicon）
npx electron-builder --mac dmg --arm64

# Windows（x64），在 Windows 上跑
npx electron-builder --win nsis --x64

# 没有 Windows 机器时在 Mac 上交叉出包（同样必须写 --x64）
npm run dist:win
```

**为什么必须有 `bundle-api.mjs`**：asar 里只装 `main.mjs` 与 `package.json`，
`extraResources` 只搬 `packages/*/dist` —— 没有 `node_modules`。
直接 fork `dist/main.js` 会在用户机器上 `ERR_MODULE_NOT_FOUND: reflect-metadata`，
表现为「双击闪一下就没了」。1.3.1 第一次出包就是这么坏的，挂载 dmg 实测才发现。

唯一不进 bundle 的是 `better-sqlite3`：它带 `.node`，`lib/binding.js` 用 `__dirname`
找 `../prebuilds`，打进单文件就找不到。它由 `extraResources` 单独搬到
`Resources/node_modules/better-sqlite3`。

**出包后必须验这一步**（不是看退出码）：

```bash
hdiutil attach "dist/ArchAI Studio-<ver>-arm64.dmg" -nobrowse
"/Volumes/ArchAI Studio <ver>-arm64/ArchAI Studio.app/Contents/MacOS/ArchAI Studio"
# 另开一个终端
curl -s http://127.0.0.1:4399/api/v1/meta   # version 必须等于 package.json 里的版本
```

版本号由 `packages/api/src/version.ts` 运行时读根 `package.json`。
别在代码里再写一份字面量 —— 1.3.1 之前四处写着 `'2.0.0-dev'`，
发出去的包永远显示「已是最新」。

**`--x64` 不能省。** 在 Apple Silicon 上不写架构，electron-builder 会按宿主默认出 **win32-arm64**：包能装，装完双击报「此应用无法在你的电脑上运行」。早期 1.1.0 那个 exe 就是这么来的。

产物在 `desktop/dist/`。`dist/` 已在 `.gitignore` 里，不进仓库。

国内网络下两条命令都要走镜像，否则 `electron` 二进制拉不下来：

```bash
export ELECTRON_MIRROR=https://registry.npmmirror.com/-/binary/electron/
npm config set registry https://registry.npmmirror.com
```

## 已验证（2026-12-11，1.3.1）

| 平台 | 产物 | 大小 | 怎么验的 |
|---|---|---|---|
| macOS arm64 | `ArchAI Studio-1.3.1-arm64.dmg` | 129 MB | 挂载 dmg，**把 `.app` 双击启动**（Electron 窗口 + fork 后端），再在同一个 4399 上走完八阶段 |
| Windows x64 | `ArchAI Studio Setup 1.3.1-x64.exe` | 122 MB | 从 `win-unpacked\\resources` 跑同一份 bundle：health 200 / meta 1.3.1 / index 200；PE machine `0x8664` |

1.3.1 的窗口级验收做到哪一步（都在装好的 `.app` 里跑，不是 dev server）：

- 八阶段全部能进，控制台 0 报错、0 失败请求
- 填任务书 → 生成分区（6 个分区，面积与输入一致）→ 抬成体块（4 块 / GFA 1518.8㎡ / FAR 0.63）
- 导出逐个通了：OBJ 1532 B、DXF 2219 B、IFC 5803 B、规则 6858 B、表皮 OBJ 155 KB、导出摘要 534 B
- 整库备份 132 KB zip、成果包 39 KB zip，均可解压
- `/api/v1/meta` 与 `/update/check` 都报 `1.3.1`

## 历史验证（2026-11-28）

| 平台 | 产物 | 大小 | 怎么验的 |
|---|---|---|---|
| macOS arm64 | `ArchAI Studio-1.0.0-arm64.dmg` | 115 MB | 挂载 dmg 检查包结构；包内 `Resources/server` 直接起服务，health 200 / index 3606 B |
| Windows x64 | `ArchAI Studio Setup 1.1.0.exe` | 111 MB | 在 Windows 工作站跑 `win-unpacked` 版，`ARCHAI_SMOKE=1` 自检通过（health 200 / index 200 / 3606 B） |

2026-11-30 复查：1.1.0 的 exe 是 **arm64 误包**（包内 `ArchAI Studio.exe` 的 PE machine 为 `0xAA64`），在 x64 Windows 上装完只剩卸载器。已在 Mac 上用 `--x64` 重出，包内 exe 为 `0x8664`，`resources/package.json`、`resources/server/src/app.mjs` 齐全，服务能起：health 200 / 首页 4098 B。另附免安装的 `ArchAI Studio-1.1.0-win-x64.zip`，解压双击即可跑。

两个包都**未签名**。macOS 首次打开要走「右键 → 打开」或用 `xattr -dr com.apple.quarantine`；Windows 会弹 SmartScreen，点「更多信息 → 仍要运行」。

## 冒烟自检

`ARCHAI_SMOKE=1` 时不建窗口：只把本地服务拉起来、请求一次 `/api/v1/health` 与首页，内容不对就退出码非零。打包前后都用它验，不用人盯窗口。

```bash
ARCHAI_SMOKE=1 ARCHAI_DATA_DIR=/tmp/archai-test ./dist/mac-arm64/ArchAI\ Studio.app/Contents/MacOS/ArchAI\ Studio --user-data-dir=/tmp/archai-profile
```

## 已知限制

- **macOS 窗口已验收，Windows 窗口没有。** Windows 只验到「包内后端与首页能跑、架构是 x64」，
  没在 Windows 桌面上双击看过窗口。
- 沙箱环境里 Electron 的 GPU 进程会失败（`GPU process isn't usable`），要在正常桌面会话里跑；打包产物本身没问题。
- 未做代码签名与公证。要发分发版得先有 Apple Developer ID 与 Windows 代码签名证书，本机都没有。
- 图标仍是 Electron 默认图标（`electron.icns`），没有做品牌图标。
- 1.3.1 只出 arm64 dmg 与 x64 exe；Intel dmg、arm64 exe、免安装 zip 都没有。

## CI

`.github/workflows/build-installers.yml`：push tag `v*` 或手动触发，两个平台各出一个包，存进 workflow artifacts。两个构建都设 `CSC_IDENTITY_AUTO_DISCOVERY=false`，跳过签名。

**CI 前的状态是坏的**（2026-12-11 修）：workflow 只 `npm ci` 了 desktop 就 `electron-builder`，
从没跑过根目录 `npm ci` / `npm run build` / `bundle-api.mjs` —— 就算跑通也是缺依赖的坏包；
mac job 还把 `npm test` 放在 `npm ci` 之前。现在按本地实测的顺序补齐了。

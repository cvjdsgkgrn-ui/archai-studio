# 桌面安装包

把 ArchAI Studio 打成双击即用的安装包：**macOS 出 `.dmg`，Windows 出 `.exe`（NSIS）**。

应用里内置本地服务与前端，用户不需要装 Node、不需要开终端。数据写到系统用户目录（`app.getPath('userData')/data`），不写进 app 包。

## 出包

```bash
cd desktop
npm install

# macOS（Apple Silicon）
npx electron-builder --mac dmg --arm64

# Windows（x64），在 Windows 上跑
npx electron-builder --win nsis --x64

# 没有 Windows 机器时在 Mac 上交叉出包（同样必须写 --x64）
npm run dist:win
```

**`--x64` 不能省。** 在 Apple Silicon 上不写架构，electron-builder 会按宿主默认出 **win32-arm64**：包能装，装完双击报「此应用无法在你的电脑上运行」。早期 1.1.0 那个 exe 就是这么来的。

产物在 `desktop/dist/`。`dist/` 已在 `.gitignore` 里，不进仓库。

国内网络下两条命令都要走镜像，否则 `electron` 二进制拉不下来：

```bash
export ELECTRON_MIRROR=https://registry.npmmirror.com/-/binary/electron/
npm config set registry https://registry.npmmirror.com
```

## 已验证（2026-11-28）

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

- **只在 macOS 上真正点开过窗口。** Windows 侧只验到「服务起来且首页能取」，窗口渲染没做人工验收。
- 沙箱环境里 Electron 的 GPU 进程会失败（`GPU process isn't usable`），要在正常桌面会话里跑；打包产物本身没问题。
- 未做代码签名与公证。要发分发版得先有 Apple Developer ID 与 Windows 代码签名证书，本机都没有。
- 图标仍是 Electron 默认图标（`electron.icns`），没有做品牌图标。

## CI

`.github/workflows/build-installers.yml`：push tag `v*` 或手动触发，两个平台各出一个包，存进 workflow artifacts。两个构建都设 `CSC_IDENTITY_AUTO_DISCOVERY=false`，跳过签名。

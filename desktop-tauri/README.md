# ArchAI Studio · Tauri v2 桌面版

采用 **Tauri v2 + 内置 Node Sidecar** 方案封装：使用系统原生 WebView（macOS WKWebView / Windows WebView2）替代 Electron 内置 Chromium，同时完整复用现有 `@archai/api`（`bundle.cjs` + `better-sqlite3`）与 `@archai/web` 构建产物。

> 与原 `desktop/`（Electron 版）并存，互不干扰。

## 前置依赖

- Node.js ≥ 22
- Rust 工具链（`rustup` / `cargo` / `rustc`）

## 开发与打包

```bash
cd desktop-tauri
npm install

# 1. 准备运行资源（自动构建 core/api/web 与 bundle.cjs，并收集 better-sqlite3 与 node）
npm run prepare:resources

# 2. 开发态启动
npm run dev

# 3. 正式打包（产物在 src-tauri/target/release/bundle/；macOS 出 .dmg，Windows 出 NSIS .exe）
npm run build

# 4. 无头冒烟自检（验证本地服务健康检查与首页 HTML）
npm run smoke
```

## 运行约定

- 数据目录默认落在系统应用数据目录（`app_data_dir/data`），可通过 `ARCHAI_DATA_DIR` 覆盖。
- 日志落盘在 `<dataDir>/logs/desktop.log`（超过 2 MB 自动轮转）。
- 端口优先探测 `4399–4404`，全部占用时由系统分配可用端口，保持 `localStorage` origin 尽量稳定。
- `ARCHAI_SMOKE=1` 时只拉起服务并验证 `/api/v1/health` 与 `/`，写入 `smoke.txt` 后立即退出，不弹出窗口。

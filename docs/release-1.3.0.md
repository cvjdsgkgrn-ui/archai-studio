# ArchAI Studio 1.3.0 更新日志

> 2026-12-26 发布，2026-12-27 重打底座。1.3.0 是 1.2.1 之后的大版本更新，把十个阶段的工作台、3D 形体与出图链路整体升级，并统一发布 macOS arm64、Windows x64、Windows ARM64 三份安装包。
>
> **2026-12-27 重打**：新增免重装 OTA 热更新底座（`userData/hot-update/active.json` 优先加载、启动失败自动回滚、`restart.signal` 无感重载，及 `/api/v1/update/{status,apply-hot,restart,rollback}` 接口）；修复左侧头像二级菜单被遮挡、自定义 OpenAI 兼容 API 被本机网关覆盖（新增「自动扫描模型」）、恢复并强化深色模式（顶栏一键切换 + 外观页即时预览）。三份安装包已重新构建。
>
> **2026-12-27 新图标版**：同步替换「悬挑屋顶 + 拱门 A 字」全套图标（32/128/256 PNG、icon.png、icon.icns、icon.ico）并清理旧缓存后重新打包；macOS `.app/Contents/Resources/icon.icns` 已核对为 1,194,776 字节的新图标（sha256 `e4077628…`）。

## 本次重点

- **场地**：地图选点（在线自定义瓦片 / 本地截图）、周边建筑 3D 环境、退线包络、标注 / 标尺 / 网格吸附、SVG 矢量底图与地形等高线建模。
- **任务书**：PDF / DOCX / 扫描件 OCR 导入、多格式模板、房间表与待办清单，面积预算交接给后续阶段。
- **案例与辩论**：多源双语案例抓取、结构化编辑与对比策略同步；第四阶段升级为三区方案评审室，支持自定义角色、群聊 / 中立私聊与决策单同步。
- **分区与体块**：泡泡图推敲与多策略分区、不规则边界与内洞裁剪、任务书面积对账；体块到形体单画布工作台、多边形棱柱、退台、红线 / 退线违规实时高亮、方案对比矩阵与对齐分布。
- **风格与深化**：立面 / 剖面投影、材质工作室、屋顶 / 露台平面与雨棚控制；GB/T 50104 平面剖切、参数化墙柱楼梯、门窗开洞、2D/3D 同步，以及分层 DXF / SVG、GLB / OBJ、高清 PNG 导出。
- **3D 与成果**：3D 场地环境、形体查看与渲染导出、AI 建筑渲染；素材与成果审计中心、一键 ZIP 成果包。
- **体验与稳定**：模态框统一 portal 到 body 修复层级遮挡、辩论草案 v2 解析、站点数据浅合并防并发覆盖、上游 stale 同步与多处 Bug 修复。

## 下载与安装

| 平台与架构 | 文件 |
|---|---|
| macOS Apple Silicon（arm64） | [ArchAI Studio-1.3.0-arm64.dmg](https://archaistudio.cn/downloads/ArchAI%20Studio-1.3.0-arm64.dmg) |
| Windows x64（Intel / AMD） | [ArchAI Studio Setup 1.3.0-x64.exe](https://archaistudio.cn/downloads/ArchAI%20Studio%20Setup%201.3.0-x64.exe) |
| Windows ARM64 | [ArchAI Studio Setup 1.3.0-arm64.exe](https://archaistudio.cn/downloads/ArchAI%20Studio%20Setup%201.3.0-arm64.exe) |

- **Windows**：运行与本机架构对应的安装器，按向导安装。x64 与 ARM64 的资源文件不同，请勿互相替换。
- **macOS Apple Silicon（M1–M4）**：打开 DMG，把 ArchAI Studio.app 拖入「应用程序」。Intel Mac 请继续使用 1.1.2 的 x64 安装包。
- **签名**：macOS 包为本机临时签名（ad-hoc），未经 Apple 公证；Windows 包未做商业代码签名，首次运行可能弹 SmartScreen。

## 已完成的交付校验

- 构建与检查：`npm run build`、`npm run typecheck`、`npm test`（88 个测试文件 / 559 项）通过。
- macOS arm64：DMG 校验通过；应用临时签名 `codesign --verify --deep --strict` 通过；隐藏仓库开发资源后从挂载卷启动无头冒烟通过（health 200 / index 200 / 933B），内置 `/api/v1/meta` 报 `1.3.0`，10 个阶段。
- Windows x64：NSIS 包静默安装到临时目录后运行安装出的程序，冒烟通过（health 200 / index 933B），内置接口报 `1.3.0`，随后静默卸载并确认目录已移除。
- Windows ARM64：安装器已生成；包内主程序、`resources/bin/node.exe`、`better-sqlite3` 原生模块的 PE 机器码均为 `0xAA64`。

## 文件校验（v1.3.0）

| 文件 | 大小（字节） | SHA256 |
|---|---:|---|
| `ArchAI Studio-1.3.0-arm64.dmg` | 53,337,461 | `722fa8c88eff4fd24c2c8663fa353afa59725ed64e2b75a05bd1b2412c68ba6b` |
| `ArchAI Studio Setup 1.3.0-x64.exe` | 29,750,421 | `a80c57be379c22c58b62464ac84225eb35706ea5b00f4c984b922df8f83a43a7` |
| `ArchAI Studio Setup 1.3.0-arm64.exe` | 25,911,179 | `fa95c6c45b9396d2b485923a6b3b75baa21d4076f8203f63bcca735b155705ce` |

## 已知限制

- 未完成 Apple 公证、Windows 商业代码签名。
- macOS 只提供 arm64；Windows ARM64 未在 ARM64 实机上安装运行；Windows 包未做图形窗口的完整界面回归。
- 文件校验通过只说明取得的是该次构建，不替代安装后的运行测试。

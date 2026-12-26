# ArchAI Studio 1.2.1 更新日志

> 2026-12-20 发布。1.2.1 以现有 1.2.0 的桌面功能为基础，重点核对版本标识和多平台安装包交付。没有把后续主线版本的功能并入这次更新。

## 本次版本

- 应用 manifest、Tauri 配置、桌面壳、核心、API、Web 与随包资源统一标为 `1.2.1`。
- 保留 Tauri v2 轻量桌面壳、Agent 主工作台和十阶段工具链；发布文件按平台和架构单独命名，避免混用安装包。
- Windows x64、Windows ARM64 与 macOS arm64 分别提供独立安装包。三个发布文件的长度和 SHA256 见下方清单，不包含旧的测试镜像、占位文件或应用压缩包。

## 下载与安装

| 平台与架构 | 文件 |
|---|---|
| macOS Apple Silicon（arm64） | [ArchAI Studio-1.2.1-arm64.dmg](https://archaistudio.cn/downloads/ArchAI%20Studio-1.2.1-arm64.dmg) |
| Windows x64（Intel / AMD） | [ArchAI Studio Setup 1.2.1-x64.exe](https://archaistudio.cn/downloads/ArchAI%20Studio%20Setup%201.2.1-x64.exe) |
| Windows ARM64 | [ArchAI Studio Setup 1.2.1-arm64.exe](https://archaistudio.cn/downloads/ArchAI%20Studio%20Setup%201.2.1-arm64.exe) |

- **Windows**：运行与本机架构对应的安装器，按向导安装。x64 与 ARM64 的资源文件不同，请勿互相替换。
- **macOS Apple Silicon**：打开 DMG，将 **ArchAI Studio.app** 拖入「应用程序」。Intel Mac 请继续使用已有 Intel 安装包。
- **macOS 签名说明**：该镜像的应用是临时签名，未经 Apple Developer ID 公证；挂载后严格代码签名检查仍会报告 `FinderInfo` 问题。网页提供文件下载，不等同于签名验收通过。其他平台请按实际验包记录使用。

## 已完成的交付校验

- 三个发布文件按平台区分；Windows x64 安装包在 Windows 上完成了安装、内置服务健康检查和卸载流程。
- Windows ARM64 安装器已单独构建并核对机器码、内嵌运行时架构和 SHA256；未在 Windows ARM64 实机上完成安装启动验收。
- macOS arm64 磁盘映像通过系统校验；原 macOS 应用压缩包另在隔离目录做过页面与服务测试。该测试不代表 DMG 存在签名问题之外的其他问题已获认证。
- 没有完成 Apple 公证、Windows 商业代码签名，或有代表性的三维建模软件实机导出回归；不要将这些项目视为本版已验证。

## 文件校验（v1.2.1）

| 文件 | 大小（字节） | SHA256 |
|---|---:|---|
| `ArchAI Studio-1.2.1-arm64.dmg` | 86,085,745 | `be63b564d5e27ec2a7738d4a34ce1f91f02545c8d95a3aef96e727055ada6515` |
| `ArchAI Studio Setup 1.2.1-x64.exe` | 40,690,970 | `0bfacb65c7ad8f1904827bbab1b37190e7a7a277e18ee5997515c065ca0fe2f1` |
| `ArchAI Studio Setup 1.2.1-arm64.exe` | 36,051,686 | `961fb9aee646d13007d2dfbe4175518b455ca03d48289458c87289ff048e835c` |

旧版本保持原样。文件校验通过只说明取得的是该次构建，不替代安装后的运行测试。

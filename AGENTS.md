# AGENTS.md

## 工程人格（2026-12-03 用户设定）

遵循 `~/.agents/ENGINEER-CHARTER.md` 与 `~/AGENTS.md`：先读后写、不猜、最小改动、验证闭环；交付四件套（改了什么 / 验证了什么 / 没验证什么 / 风险与下一步）。对用户用他的语言开场、工程语言落点，不把他当代码白痴，也不当专家。接触新规范当轮沉淀到对应层级并向用户复述。

## Agent skills

### Issue tracker

Issues and specs for this repo live as GitHub issues in `cvjdsgkgrn-ui/archai-studio`. See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical triage roles map to the same label strings. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### 前端暗色主题与语义令牌

- **触发条件**：新增或修改 `packages/web/src` 下的任何组件样式、状态徽章、按钮或面板配色时。
- **正确做法**：本项目通过 `document.documentElement[data-theme="dark"]` 与 `packages/web/src/styles.css` 中的语义变量切换暗色 HUD，未配置 Tailwind `@custom-variant dark`。组件内统一使用语义令牌（如 `bg-surface`、`bg-surface-2`、`bg-accent-soft`、`text-ink`、`text-muted`、`border-line`、`border-accent/25`）。
- **反例**：写 `dark:text-blue-300`、`dark:bg-slate-800` 等 Tailwind `dark:*` 工具类——它们跟随系统 `prefers-color-scheme`，不会响应应用内 `[data-theme="dark"]` 切换，导致暗色 HUD 下出现低对比度或白底残影。
- **验证方式**：执行 `grep -rn "dark:" packages/web/src/views/stages/deepen packages/web/src/views/stages/DeepenStage.tsx`（改动模块应为 0 命中），并在真实浏览器执行 `document.documentElement.setAttribute('data-theme', 'dark')` 截图用 `read_file` 目检对比度。
- **日期与来源**：2026-12-29，深化（Stage 10）方案 A 视觉 QA 实测沉淀。

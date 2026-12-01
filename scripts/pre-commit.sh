#!/bin/sh
# 提交前检查：只跑与「改了什么」相关的项，不阻塞日常小改。
#
# 装法：npm run hooks:install（写 .git/hooks/pre-commit）
# **不要装 husky**：本机全局 core.hooksPath 指向 ~/.git-hooks，
# 那里是 Ponytail 评审闸门。husky 会改写 core.hooksPath，
# 等于把用户的 Git 安全闸门拆掉。这个脚本走另一条路：
# 全局闸门会 exec .git/hooks/pre-commit，两层叠加而不是互相覆盖。
set -e

echo "▶ 提交前检查"

# 1. 类型检查：改了 TS 就一定跑，它比 lint 更能抓到真错
if git diff --cached --name-only | grep -qE '\.(ts|tsx)$'; then
  echo "  · tsc"
  npm run typecheck >/dev/null
fi

# 2. lint 暂存区里的文件（全量 lint 太慢，会让人开始用 --no-verify）
staged_ts=$(git diff --cached --name-only --diff-filter=ACMR | grep -E '\.(ts|tsx)$' || true)
if [ -n "$staged_ts" ]; then
  echo "  · eslint"
  # shellcheck disable=SC2086
  npx eslint --max-warnings=0 $staged_ts >/dev/null
fi

echo "✓ 通过"

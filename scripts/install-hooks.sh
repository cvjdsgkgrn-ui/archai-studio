#!/bin/sh
# 安装本仓库的 pre-commit 检查。
#
# 为什么不装 husky：本机全局 core.hooksPath 指向 ~/.git-hooks，
# 那里装着 Ponytail 评审闸门。husky install 会改写 core.hooksPath，
# 把那个闸门整体拆掉 —— 这不是「装了另一个钩子」，是「删掉了安全线」。
#
# 这里改成写 .git/hooks/pre-commit：全局闸门在末尾会 exec 它，
# 两层按顺序执行，互不覆盖。
set -e

GD=$(git rev-parse --git-dir)
trap 'rm -f "$GD/hooks/pre-commit"' EXIT 2>/dev/null || true

if [ ! -x scripts/pre-commit.sh ]; then
  echo "scripts/pre-commit.sh 不存在或不可执行" >&2
  exit 1
fi

# 覆盖前先备份，让用户能回退
if [ -f "$GD/hooks/pre-commit" ]; then
  cp "$GD/hooks/pre-commit" "$GD/hooks/pre-commit.bak"
  echo "已备份原有 pre-commit 到 $GD/hooks/pre-commit.bak"
fi

{
  echo '#!/bin/sh'
  echo 'exec "$(git rev-parse --show-toplevel)/scripts/pre-commit.sh" "$@"'
} > "$GD/hooks/pre-commit"
chmod +x "$GD/hooks/pre-commit"

trap - EXIT
echo "已安装：$GD/hooks/pre-commit"
echo "全局 Ponytail 闸门保持不变（core.hooksPath=$(git config core.hooksPath)）"

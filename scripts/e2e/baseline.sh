#!/usr/bin/env bash
#
# 重新建立**截图基线**（视觉回归的那把尺子）。
#
#   pnpm run shots:baseline
#
# 做的事：用 shots-baseline.mjs 走一遍主要界面 → 把 `.e2e/shots` 拷进 `.e2e-baseline/shots`。
#
# ★ 基线目录**不能**放在 `.e2e/` 里面：run.sh 每轮开头会整块重建 `.e2e`，放里面第一轮
#   就把自己的基线删干净了。所以它是仓库根下独立的一层。
# ★ 基线不入库（见 .gitignore）：它绑定「当时那份构建产物 + 那套字体渲染」，跨机器没有可比性。
#   换机器 / 换了字号缩放之后要重建一次。
# ★ 只有在**样式改动之前**重建才有意义。已经改完再建，等于把新观感认成基准。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BASE="$ROOT/.e2e-baseline/shots"
CUR="$ROOT/.e2e/shots"

E2E_DRIVER="$ROOT/scripts/e2e/shots-baseline.mjs" bash "$ROOT/scripts/e2e/run.sh"

mkdir -p "$BASE"
# 只清同名产物：这一步的目标就是「让基线等于这一轮的截图」，旧文件不该留下
find "$BASE" -maxdepth 1 -name '*.png' -delete
cp "$CUR"/*.png "$BASE"/

count="$(find "$BASE" -maxdepth 1 -name '*.png' | wc -l)"
echo "==> 基线已更新：$BASE（$count 张）"

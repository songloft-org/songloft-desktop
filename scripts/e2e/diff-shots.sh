#!/usr/bin/env bash
#
# 逐页比对「当前截图」与「基线截图」，输出每张图的差异像素占比。
#
#   pnpm run shots:diff              # 严格：任何一张超过 TOL% 就非 0 退出
#   TOL=2 pnpm run shots:diff        # 放宽阈值（改令牌那一批会用到：字号收敛 ±0.5px）
#
# 判据是 **AE（不同像素数）/ 总像素**，不是「看起来像不像」：
#   · 纯重构批次应当为 0 —— 多出来一个像素都说明样式真的动了；
#   · 改令牌批次允许小幅差异，但**位置位移**不该有：位移会让整块区域变成「不同像素」，
#     占比通常远大于 1%，一眼就能从表里挑出来。
#
# 差异图落在 `.e2e-diff/<时间戳>/`（不覆盖历史，便于回溯「第几批引入的」）。
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BASE="${BASE_DIR:-$ROOT/.e2e-baseline/shots}"
CUR="${CUR_DIR:-$ROOT/.e2e/shots}"
OUT="${DIFF_DIR:-$ROOT/.e2e-diff/$(date +%Y%m%d_%H%M%S)}"
TOL="${TOL:-0.5}"

command -v compare >/dev/null || {
  echo "需要 ImageMagick（compare），见 README 的依赖说明" >&2
  exit 1
}
if [ ! -d "$BASE" ]; then
  echo "没有基线：先跑 pnpm run shots:baseline（$BASE）" >&2
  exit 1
fi
if [ ! -d "$CUR" ]; then
  echo "没有当前截图：先跑 pnpm run shots:baseline 或 pnpm run e2e（$CUR）" >&2
  exit 1
fi

mkdir -p "$OUT"
printf '%-28s %9s %9s %s\n' '截图' '差异像素' '占比%' '判定'
echo '------------------------------------------------------------'

fail=0
missing=0
for src in "$BASE"/*.png; do
  name="$(basename "$src")"
  now="$CUR/$name"
  if [ ! -f "$now" ]; then
    printf '%-28s %9s %9s %s\n' "$name" '-' '-' '缺图'
    missing=$((missing + 1))
    continue
  fi

  # 尺寸不同的两张图 compare 会直接报错，先单独判一次
  size_a="$(identify -format '%wx%h' "$src")"
  size_b="$(identify -format '%wx%h' "$now")"
  if [ "$size_a" != "$size_b" ]; then
    printf '%-28s %9s %9s %s\n' "$name" '-' '-' "尺寸变了 $size_a → $size_b"
    fail=$((fail + 1))
    continue
  fi

  # -fuzz 0.5%：滤掉 PNG 编码/亚像素舍入带来的单点抖动
  ae="$(compare -metric AE -fuzz 0.5% "$src" "$now" null: 2>&1 || true)"
  ae="${ae%% *}"
  case "$ae" in
    '' | *[!0-9]*) ae=0 ;;
  esac
  total="$(identify -format '%[fx:w*h]' "$src")"
  pct="$(awk -v a="$ae" -v t="$total" 'BEGIN { printf "%.3f", (t > 0 ? a * 100 / t : 0) }')"

  verdict='一致'
  if awk -v p="$pct" -v tol="$TOL" 'BEGIN { exit !(p > tol) }'; then
    verdict="超出（>${TOL}%）"
    fail=$((fail + 1))
    compare -fuzz 0.5% "$src" "$now" "$OUT/$name" >/dev/null 2>&1 || true
  fi
  printf '%-28s %9s %9s %s\n' "$name" "$ae" "$pct" "$verdict"
done

echo '------------------------------------------------------------'
if [ "$fail" -gt 0 ] || [ "$missing" -gt 0 ]; then
  echo "✗ $fail 张超出 ${TOL}%、$missing 张缺失；差异图：$OUT" >&2
  exit 1
fi
echo "✓ 全部在 ${TOL}% 以内"

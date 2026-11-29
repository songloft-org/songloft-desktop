#!/usr/bin/env bash
#
# 装 e2e 需要的系统依赖：虚拟显示 + Electron 的图形库 + 中文字体。
#
#   bash scripts/e2e/install-deps.sh              # 安装（CI 里用，需要 sudo）
#   bash scripts/e2e/install-deps.sh --check-only # 只校验包名能不能解析（夜间镜像漂移探测）
#
# 为什么单独成文件而不是在 workflow 里写一段 apt：ubuntu 22.04 → 24.04 之间
# `libasound2` 改名成了 `libasound2t64`，写死任一个都会在另一代镜像上失败。
# 这里用 apt-cache 探测，两代都能装；--check-only 让夜间定时任务提前发现改名/删包。
#
# 字体（fonts-noto-cjk）：CI 镜像默认没有中文字体，截图里会是一排豆腐块。
# 它不影响 DOM 断言，但人看报告时第一眼就会怀疑「界面坏了」。
set -euo pipefail

CHECK_ONLY=0
if [ "${1:-}" = '--check-only' ]; then
  CHECK_ONLY=1
fi

# 图形库清单与 ci.yml 原来的那份一致；多出来的只有字体。
BASE_PACKAGES=(
  xvfb
  libnss3
  libatk1.0-0
  libatk-bridge2.0-0
  libcups2
  libdrm2
  libgtk-3-0
  libgbm1
  libxkbcommon0
  libxcomposite1
  libxdamage1
  libxfixes3
  libxrandr2
  libpango-1.0-0
  libcairo2
  fonts-noto-cjk
)

# Ubuntu 24.04 起有一批库做了 64 位 time_t 转换，包名多一个 t64 后缀。
# 只对确实改过名的那几个做探测，别给所有包都套 —— 大多数包在 24.04 上名字没变。
T64_CANDIDATES=' libatk1.0-0 libatk-bridge2.0-0 libcups2 libgtk-3-0 libasound2 '

resolve_package() {
  local base="$1"
  case "$T64_CANDIDATES" in
    *" $base "*)
      if apt-cache show "${base}t64" >/dev/null 2>&1; then
        printf '%s' "${base}t64"
        return
      fi
      ;;
  esac
  printf '%s' "$base"
}

PACKAGES=()
missing=()
for base in "${BASE_PACKAGES[@]}"; do
  pkg="$(resolve_package "$base")"
  if apt-cache show "$pkg" >/dev/null 2>&1; then
    PACKAGES+=("$pkg")
  else
    missing+=("$base")
  fi
done

if [ "${#missing[@]}" -gt 0 ]; then
  echo "✗ 这些包在当前镜像的源里解析不到：${missing[*]}" >&2
  echo "  （镜像换代？先确认包名，再改 scripts/e2e/install-deps.sh）" >&2
  exit 1
fi

echo "✓ 依赖清单可解析：${PACKAGES[*]}"

if [ "$CHECK_ONLY" = '1' ]; then
  exit 0
fi

sudo apt-get update
sudo apt-get install -y --no-install-recommends "${PACKAGES[@]}"

#!/usr/bin/env bash
#
# Linux 打包产物的启动冒烟：解包 tar.gz → Xvfb 里启动 → 等首屏 → 截图 → 退出。
#
#   bash scripts/e2e/smoke-packaged.sh        # 需要先 pnpm run pack:linux
#
# 只做 Linux：Windows / macOS 的 smoke 需要各自 runner，成本高于它抓住的问题；
# 平台边界见 docs/e2e.md。
#
# ★ 与 run.sh 相同的三个坑：ELECTRON_RUN_AS_NODE 剥掉、setsid 按进程组收尾、
#   用 CDP 截图而不是 X11 截屏。
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PORT="${SMOKE_CDP_PORT:-9333}"
NODE_BIN="${NODE_BIN:-$(command -v node || true)}"

if [ -z "$NODE_BIN" ]; then
  echo "✗ 找不到 node" >&2
  exit 1
fi

# 按 package.json 的版本精确取，避免 release/ 里上一版的旧 archive 被误当成这一轮产物
# （旧包是旧界面，启动起来「哪都不对」，而错误信息会指向当前构建）。
VERSION="$("$NODE_BIN" -p "require('$ROOT/package.json').version")"
TAR="$ROOT/release/Songloft-Desktop-${VERSION}-linux-x64.tar.gz"
if [ ! -f "$TAR" ]; then
  TAR="$(find "$ROOT/release" -maxdepth 1 -name '*.tar.gz' -newer "$ROOT/package.json" | head -1)"
fi
if [ -z "$TAR" ] || [ ! -f "$TAR" ]; then
  echo "✗ 找不到与当前版本（$VERSION）对应的 tar.gz —— 先跑 pnpm run pack:linux" >&2
  exit 1
fi
if ! command -v xvfb-run >/dev/null 2>&1; then
  echo "✗ 没有 xvfb-run —— 先跑 bash scripts/e2e/install-deps.sh" >&2
  exit 1
fi

WORK="$(mktemp -d "${TMPDIR:-/tmp}/songloft-smoke.XXXXXX")"
USER_DATA="$WORK/userdata"
SHOTS="$WORK/shots"
APP_LOG="$WORK/app.log"
mkdir -p "$USER_DATA" "$SHOTS"

APP_PID=""
cleanup() {
  # xvfb-run 是壳脚本：按进程组收，否则 Electron 会留成孤儿占着调试端口
  [ -n "$APP_PID" ] || return 0
  kill -TERM -- -"$APP_PID" 2>/dev/null
  sleep 1
  kill -KILL -- -"$APP_PID" 2>/dev/null
}
trap cleanup EXIT

tar -xzf "$TAR" -C "$WORK"
BIN="$(find "$WORK" -type f -name 'songloft-desktop' | head -1)"
if [ -z "$BIN" ] || [ ! -x "$BIN" ]; then
  echo "✗ 解包后找不到可执行的 songloft-desktop（$TAR）" >&2
  exit 1
fi
echo "✓ 解包完成：$BIN"

cd "$ROOT" || exit 1
env -u ELECTRON_RUN_AS_NODE -u NODE_OPTIONS -u WAYLAND_DISPLAY -u XAUTHORITY \
  SONGLOFT_USER_DATA="$USER_DATA" LANG="${LANG:-C.UTF-8}" \
  setsid xvfb-run -a --server-args="-screen 0 1680x1050x24 -ac" \
  "$BIN" --no-sandbox --disable-gpu --disable-dev-shm-usage \
  "--remote-debugging-port=$PORT" --ozone-platform=x11 >"$APP_LOG" 2>&1 &
APP_PID=$!

for _ in $(seq 1 60); do
  curl -sf -m 1 "http://127.0.0.1:$PORT/json/version" >/dev/null 2>&1 && break
  sleep 0.5
done
if ! curl -sf -m 2 "http://127.0.0.1:$PORT/json/version" >/dev/null; then
  echo "✗ 打包产物没起起来，日志尾部：" >&2
  grep -vE 'wayland_object|ozone_platform|DevTools listening|^$' "$APP_LOG" | tail -25 >&2
  exit 1
fi

CDP_PORT="$PORT" SHOT_DIR="$SHOTS" "$NODE_BIN" "$ROOT/scripts/e2e/smoke-packaged.mjs"
RC=$?

echo "=== 打包产物主进程日志（尾部）==="
grep -vE 'wayland_object|wayland_surface|ozone_platform|xdg/portal|StatusNotifier|Electron Security Warning|DevTools listening|^$|policy with|Policy set|For more information|once the app is packaged|electronjs.org' \
  "$APP_LOG" | tail -12

echo "=== 冒烟截图：$SHOTS ==="
ls "$SHOTS" 2>/dev/null | sed 's/^/  /'

exit $RC

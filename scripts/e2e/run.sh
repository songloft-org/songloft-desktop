#!/usr/bin/env bash
#
# 端到端 UI 巡检：mock 后端 → 构建产物启动 Electron → CDP 驱动 → 逐界面截图 + 断言。
#
#   pnpm run e2e              # 先 build，再跑完整巡检
#   pnpm run e2e -- --keep    # 保留 .e2e/ 里的截图与日志（默认也保留，方便查看）
#
# ───────────────────────────── 三个必须知道的坑 ─────────────────────────────
#
# 1. **mock 必须和 Electron 在同一次调用里起。**
#    某些 agent/CI 的 shell 会在命令结束时回收它启动的后台进程；分开起会得到一个
#    "没有后端"的假结论（渲染层 fetch 报 ERR_CONNECTION_REFUSED，看着像应用有问题）。
#
# 2. **`ELECTRON_RUN_AS_NODE=1` 会让 Electron 退化成纯 Node。**
#    宿主环境会导出这个变量，症状是主进程一启动就 `electron.app === undefined`、
#    调 setDesktopName 直接抛错退出。这里显式剥掉它和 NODE_OPTIONS。
#
# 3. **不要用 `import -window root` 截图。**
#    那是 X11 截屏：在有 Wayland 会话时会被 Wayland 接管、得到一张空白图；
#    截图一律走 CDP 的 Page.captureScreenshot（拿的是渲染层内容，与显示服务器无关）。
#
# 断言为什么必须存在：mock 的 lyric 有 10 行、lxlyric 只覆盖其中 4 行 —— 这是
# 「逐字源覆盖不全时主歌词被整行丢掉」的复现条件。没有断言时这类**静默**缺陷
# 只能靠肉眼看截图。

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
E2E_DIR="$ROOT/scripts/e2e"
OUT_DIR="${E2E_OUT_DIR:-$ROOT/.e2e}"
NODE_BIN="${NODE_BIN:-$(command -v node || true)}"

USER_DATA="$OUT_DIR/userdata"
SHOTS="$OUT_DIR/shots"
FAILURES="$OUT_DIR/failures"
REPORT="$OUT_DIR/report"
MOCK_LOG="$OUT_DIR/mock.log"
APP_LOG="$OUT_DIR/app.log"
CDP_PORT="${CDP_PORT:-9222}"
# mock 端口写死 58091：fixtures/config.json 里的服务器地址就是它，改这里要连夹具一起改。
MOCK_PORT=58091

# 中文界面与字体：CI 镜像默认没有中文字体时，截图会出豆腐块（DOM 断言不受影响，
# 但人看报告时第一眼就会怀疑「界面坏了」）。LANG 只在没有显式设置时兜底。
export LANG="${LANG:-C.UTF-8}"
export LC_ALL="${LC_ALL:-C.UTF-8}"

if [ -z "$NODE_BIN" ]; then
  echo "✗ 找不到 node，请设置 NODE_BIN" >&2
  exit 1
fi
if [ ! -f "$ROOT/out/renderer/index.html" ]; then
  echo "✗ 缺少构建产物 out/renderer/index.html —— 先跑 pnpm run build" >&2
  exit 1
fi
if [ ! -x "$ROOT/node_modules/electron/dist/electron" ]; then
  echo "✗ 找不到 electron 二进制 —— 先跑 pnpm install" >&2
  exit 1
fi

# ── 端口预检 ────────────────────────────────────────────────────────────────
# 上一轮残留实例最隐蔽的症状不是「起不来」，而是 drive 连到**旧实例**上：
# 断言对着上一份界面报错，看起来像这次改动坏了。所以占用就直接失败，不猜。
for port in "$CDP_PORT" "$MOCK_PORT"; do
  if curl -sf -m 1 "http://127.0.0.1:$port/json/version" >/dev/null 2>&1 \
     || curl -sf -m 1 "http://127.0.0.1:$port/api/v1/version" >/dev/null 2>&1; then
    echo "✗ 端口 $port 已被占用（疑似上一轮残留）。先用 cbkill 结束对应进程，再重跑" >&2
    exit 1
  fi
done

# 驱动器先做语法检查。脚本里的模板字符串一旦被反引号提前闭合，要等应用起来、
# 连上 CDP 之后才报 SyntaxError —— 白白浪费一整轮 70 秒。
#
# E2E_DRIVER 可换掉驱动器：截图基线（shots-baseline.mjs，只拍图不断言）走的是同一条
# 起停链路，没必要再复制一份 mock / xvfb / 进程组清理。
DRIVER="${E2E_DRIVER:-$E2E_DIR/drive.mjs}"
case "$DRIVER" in
  /*) ;;
  *) DRIVER="$ROOT/$DRIVER" ;;
esac
if ! "$NODE_BIN" --check "$DRIVER"; then
  echo "✗ $(basename "$DRIVER") 语法错误，先修脚本" >&2
  exit 1
fi

# ── 临时目录必须放得下 Chromium 的共享内存 / 字体数据 ────────────────────────
# 本机 /tmp 是 **10MB 的 tmpfs**。空间不够时 Chromium 先警告
#   "Less than 64MB of free space in temporary directory for shared memory files"
# 然后在字体服务里直接 FATAL "设备上没有空间" 并 core dump —— 表现为「巡检跑到一半崩掉」，
# 而不是一句"磁盘空间不足"。所以低于阈值就退到项目内的 .tmp/（已 gitignore）。
TMP_AVAIL_KB="$(df -Pk "${TMPDIR:-/tmp}" 2>/dev/null | awk 'NR==2 {print $4}')"
if [ -n "$TMP_AVAIL_KB" ] && [ "$TMP_AVAIL_KB" -lt 262144 ]; then
  export TMPDIR="$ROOT/.tmp"
  mkdir -p "$TMPDIR"
  echo "! 临时目录可用仅 $((TMP_AVAIL_KB / 1024))MB，改用项目内 $TMPDIR（Chromium 需要共享内存/字体临时文件）"
fi

rm -rf "$OUT_DIR"
mkdir -p "$USER_DATA" "$SHOTS" "$FAILURES" "$REPORT"
# 夹具里的设置写死了 `theme: light`：文档引用的那些截图就是这一份观感
# （`system` 在没有桌面偏好的 Xvfb 里本来也解析成浅色，写死只是为了不受环境影响；
#  想拍一套深色的，改 fixtures/config.json 那一项即可，断言与主题无关）。
cp "$E2E_DIR/fixtures/config.json" "$USER_DATA/config.json"

# ── 1. mock 后端 ────────────────────────────────────────────────────────────
"$NODE_BIN" "$E2E_DIR/server.mjs" >"$MOCK_LOG" 2>&1 &
MOCK_PID=$!

for _ in $(seq 1 40); do
  curl -sf -m 1 "http://127.0.0.1:58091/api/v1/version" >/dev/null 2>&1 && break
  sleep 0.25
done
if ! curl -sf -m 2 "http://127.0.0.1:58091/api/v1/version" >/dev/null; then
  echo "✗ mock 后端没起来，看 $MOCK_LOG" >&2
  kill "$MOCK_PID" 2>/dev/null
  exit 1
fi
echo "✓ mock 后端就绪 $(curl -s http://127.0.0.1:58091/api/v1/songs/stats)"

# ── 2. 应用 ────────────────────────────────────────────────────────────────
cd "$ROOT" || exit 1

# 可选：给性能基线留一个「Electron 即将启动」的毫秒时间戳。
# 冷启动只能从这里量 —— 从进程起来到驱动器连上 CDP 之间的时间也在里面（见 scripts/perf）。
if [ -n "${E2E_START_MS_FILE:-}" ]; then
  date +%s%3N >"$E2E_START_MS_FILE"
fi

ELECTRON_ARGS=(
  . --no-sandbox --disable-gpu --disable-dev-shm-usage
  "--remote-debugging-port=$CDP_PORT"
  --enable-logging=stderr --v=0
)

if command -v xvfb-run >/dev/null 2>&1; then
  # 用虚拟显示而不是用户的真实会话：巡检不该抢焦点、闪窗口、动到真实 userData。
  # -u WAYLAND_DISPLAY -u XAUTHORITY：不剥掉的话会连回真实会话，Xvfb 白起。
  # setsid：让这一整棵进程树自成一个进程组，cleanup 才收得干净（原因见 cleanup）。
  env -u ELECTRON_RUN_AS_NODE -u NODE_OPTIONS -u WAYLAND_DISPLAY -u XAUTHORITY \
      SONGLOFT_USER_DATA="$USER_DATA" TMPDIR="${TMPDIR:-/tmp}" \
      setsid xvfb-run -a --server-args="-screen 0 1680x1050x24 -ac" \
      ./node_modules/electron/dist/electron "${ELECTRON_ARGS[@]}" --ozone-platform=x11 >"$APP_LOG" 2>&1 &
  APP_PID=$!
else
  echo "! 没有 xvfb-run，直接用当前显示（可能会闪窗口）" >&2
  env -u ELECTRON_RUN_AS_NODE -u NODE_OPTIONS \
      SONGLOFT_USER_DATA="$USER_DATA" \
      setsid ./node_modules/electron/dist/electron "${ELECTRON_ARGS[@]}" >"$APP_LOG" 2>&1 &
  APP_PID=$!
fi

# ── 3. 收尾必须按**进程组**做 ────────────────────────────────────────────────
# xvfb-run 只是个壳脚本，单独 kill 它只会把 Electron 留成孤儿：它继续占着 CDP_PORT，
# 下一轮 Electron 就 bind 失败（"地址已在使用"），而 drive 的 findPage 会连到**上一轮
# 还活着的实例**上 —— 症状极隐蔽：断言看似乱报（歌曲数不对、按钮找不到），
# 比"起不来"难查得多。所以启动时用 setsid 让整棵树自成一组，这里按组收。
cleanup() {
  kill -TERM -- -"$APP_PID" 2>/dev/null
  sleep 1
  kill -KILL -- -"$APP_PID" 2>/dev/null
  kill "$MOCK_PID" 2>/dev/null
}
trap cleanup EXIT

CDP_PORT="$CDP_PORT" SHOT_DIR="$SHOTS" E2E_OUT_DIR="$OUT_DIR" \
  E2E_FAILURES="$FAILURES" E2E_REPORT_DIR="$REPORT" \
  "$NODE_BIN" "$DRIVER"
DRIVE_RC=$?

echo "=== mock：未实现的端点 ==="
grep '未命中' "$MOCK_LOG" | sort -u | sed 's/^/  /' || echo "  （无，全部端点已覆盖）"

echo "=== 主进程日志（滤掉噪声）==="
grep -vE 'wayland_object|wayland_surface|ozone_platform|xdg/portal|StatusNotifier|dbus/exported_object|object_proxy|Electron Security Warning|DevTools listening|^$|^destination:|^path:|^interface:|^member:|^sender:|^serial:|^signature:|^string |policy with|Policy set|For more information|once the app is packaged|this app to unnecessary|^This warning|electronjs.org' \
  "$APP_LOG" | tail -20

echo "=== 截图：$SHOTS ==="
ls "$SHOTS" 2>/dev/null | sed 's/^/  /'

echo "=== 报告：$REPORT ==="
[ -f "$REPORT/summary.md" ] && sed 's/^/  /' "$REPORT/summary.md"
[ -f "$REPORT/junit.xml" ] && echo "  junit.xml（$(wc -c <"$REPORT/junit.xml") 字节）"

exit $DRIVE_RC

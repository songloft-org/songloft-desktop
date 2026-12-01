#!/usr/bin/env bash
#
# 性能基线：复用 e2e 的**起停链路**（mock 后端 + Xvfb + Electron + 按进程组收尾），
# 只换两件事 —— 驱动器（scripts/perf/measure.mjs）与曲库数据量（MOCK_SONG_SCALE）。
#
#   pnpm run perf                 # 默认把曲库放大 25 倍（约 1000 行）
#   MOCK_SONG_SCALE=1 pnpm run perf   # 小曲库（43 首），量短列表
#
# 为什么复用 e2e 的 run.sh 而不是再抄一份：那 60 行里全是踩过的坑（mock 必须同一次调用
# 里起、ELECTRON_RUN_AS_NODE 要剥掉、收尾必须按进程组、/tmp 空间不足要退到项目内），
# 抄一遍迟早漂。这里只负责选目录、定端口、传数据量。
#
# 产物：
#   .perf/<时间戳>/report.json   原始测量（含每个场景的明细）
#   .perf/<时间戳>/summary.md    人看的一页
#   .perf/baseline.json          第一次跑自动落的基线（之后每次拿它对比）
#
# 注意：
#   · 端口刻意与 e2e 错开（e2e 用 9222，这里 9333）；mock 仍是 58091 ——
#     那是 fixtures/config.json 里写死的服务器地址，两边不能同时跑。
#   · 量性能一律 `--disable-gpu`（沿用 e2e 的无头配置）。数字只用于**同一台机器前后对比**，
#     绝对值不代表有 GPU 的真实桌面。
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
STAMP="$(date +%Y%m%d_%H%M%S)"
OUT_DIR="$ROOT/.perf/$STAMP"

mkdir -p "$OUT_DIR"

export MOCK_SONG_SCALE="${MOCK_SONG_SCALE:-25}"
export CDP_PORT="${PERF_CDP_PORT:-9333}"
export E2E_OUT_DIR="$OUT_DIR"
export E2E_DRIVER="$ROOT/scripts/perf/measure.mjs"
export E2E_START_MS_FILE="$OUT_DIR/start-ms.txt"
export PERF_OUT_DIR="$OUT_DIR"

echo "=== 性能基线：曲库 x$MOCK_SONG_SCALE · CDP $CDP_PORT · 产物 $OUT_DIR ==="

bash "$ROOT/scripts/e2e/run.sh"
RC=$?

if [ -f "$OUT_DIR/summary.md" ]; then
  echo "=== 性能摘要：$OUT_DIR/summary.md ==="
fi

exit $RC

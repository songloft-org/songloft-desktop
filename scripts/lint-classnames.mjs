#!/usr/bin/env node
/**
 * 类名规范的「只减不增」护栏。
 *
 *   node scripts/lint-classnames.mjs            # 校验（超基线则非 0 退出）
 *   node scripts/lint-classnames.mjs --update   # 把当前计数写成新基线（只该在确实减少后做）
 *
 * 为什么不是 ESLint 规则：这些判据要的是**跨文件的统计**（一条 className 有多少个原子、
 * 整个仓库还有多少 `[&_.icon]`），ESLint 单文件 AST 里做起来又慢又绕；这里几百行纯正则
 * 就够了，还能把「当前总数」直接和基线比。
 *
 * 基线是**计数**而不是白名单：规整化的工作是渐进的，改一批、计数降一批、更新一次基线；
 * 任何一次改动只要让某个计数变多，这里就会红 —— 这就是防回潮的全部机制。
 */
import { readdirSync, readFileSync, writeFileSync, statSync, existsSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC = join(ROOT, 'src/renderer/src')
const BASELINE = join(ROOT, 'scripts/classnames-baseline.json')

const ARBITRARY_SIZE = /\btext-\[\d+(?:\.\d+)?px\]/g
const ARBITRARY_RADIUS = /\brounded-\[\d+px\]/g

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.tsx?$/.test(name)) out.push(p)
  }
  return out
}

/** 取出所有 className 的字面量内容（静态串；模板串取其中的静态片段） */
function classStrings(code) {
  const out = []
  const re = /className=(?:"([^"]*)"|\{`([^`]*)`\}|\{'([^']*)'\})/g
  let m
  while ((m = re.exec(code))) out.push(m[1] ?? m[2] ?? m[3] ?? '')
  return out
}

const RULES = {
  /* A 单条 className 的原子数上限：超过就该问「这是不是一个组件 / 一个语义类」 */
  'A:单串原子数>12': (code) =>
    classStrings(code).filter((s) => s.trim().split(/\s+/).length > 12).length,
  /* B 图标尺寸不许用后代变体写：那是 .icon-sm 或 Icon size 的事 */
  'B:[&_.icon]后代变体': (code) => (code.match(/\[&_\.icon\]/g) ?? []).length,
  /* C 字号 / 圆角不许写非令牌的任意值 */
  'C:非令牌任意值': (code) =>
    (code.match(ARBITRARY_SIZE) ?? []).length + (code.match(ARBITRARY_RADIUS) ?? []).length,
  /* D 语义类与它的原子重复书写（去重脚本删过一轮，这里防回流） */
  'D:语义类+重复原子': (code) => {
    let n = 0
    for (const s of classStrings(code)) {
      if (/\bbtn-(soft|solid)\b/.test(s) && /\b(bg-surface|bg-accent|border-line)\b/.test(s)) n += 1
    }
    return n
  },
  /* E 一条串里最多两个后代变体：再多就该落成语义类 */
  'E:单串[&_>2': (code) =>
    classStrings(code).filter((s) => (s.match(/\[&_/g) ?? []).length > 2).length,
  /* F 类名常量文件里单条字符串的长度上限（wbui.ts 那种 3–4KB 的串） */
  'F:类名常量超长': (code) => (code.match(/["'][^"'\n]{400,}["']/g) ?? []).length
}

const counts = {}
const detail = {}
for (const rule of Object.keys(RULES)) {
  counts[rule] = 0
  detail[rule] = []
}

for (const file of walk(SRC)) {
  const code = readFileSync(file, 'utf8')
  for (const [rule, fn] of Object.entries(RULES)) {
    const n = fn(code)
    if (!n) continue
    counts[rule] += n
    detail[rule].push(`${relative(ROOT, file)}: ${n}`)
  }
}

function loadBaseline() {
  if (!existsSync(BASELINE)) return null
  try {
    return JSON.parse(readFileSync(BASELINE, 'utf8'))
  } catch {
    return null
  }
}

if (process.argv.includes('--update')) {
  writeFileSync(BASELINE, `${JSON.stringify(counts, null, 2)}\n`)
  console.log('已更新基线：scripts/classnames-baseline.json')
  for (const [rule, n] of Object.entries(counts)) console.log(`  ${String(n).padStart(4)}  ${rule}`)
  process.exit(0)
}

const baseline = loadBaseline()
if (!baseline) {
  console.error('缺少 scripts/classnames-baseline.json —— 先跑一次 --update 建立基线')
  process.exit(1)
}

let failed = false
console.log('类名规范（只减不增）')
for (const rule of Object.keys(RULES)) {
  const now = counts[rule] ?? 0
  const was = baseline[rule] ?? 0
  const mark = now > was ? '✗' : now < was ? '↓' : '·'
  if (now > was) failed = true
  console.log(`  ${mark} ${rule}: ${now}（基线 ${was}）`)
  if (now > was) {
    for (const line of detail[rule]) console.log(`      ${line}`)
  }
}

if (failed) {
  console.error(
    '\n有规则比基线多。要么把新增的写法改成语义类 / 组件，要么确认减少后用 --update 重建基线。'
  )
  process.exit(1)
}

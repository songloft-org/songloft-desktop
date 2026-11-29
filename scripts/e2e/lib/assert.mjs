/**
 * 断言小 DSL。
 *
 * 每条断言 = { test(actual) => boolean, label }。label 是**给人看**的期望值描述，
 * 失败时原样进摘要、JUnit 与 GitHub 注解 —— 写清「期望什么」，而不是「assertion failed」。
 *
 * 口径提醒（历史的坑）：`settingText` / `modalText` 这类取的是**一整段字符串**，
 * 而早期的 containsAll 只处理数组，导致 8 条断言恒假、红的原因却像「界面上了错的内容」。
 * 这里的 containsAll 对数组与字符串一视同仁。
 */

const asText = (value) => {
  if (Array.isArray(value)) return value.join(' | ')
  if (value === null || value === undefined) return ''
  return String(value)
}

const show = (value) => {
  const text = asText(value)
  return text.length > 240 ? `${text.slice(0, 240)}…` : text
}

/** 严格等于（数字 / 布尔 / 字符串） */
export const exactly = (want) => ({
  test: (actual) => actual === want,
  label: `= ${JSON.stringify(want)}`
})

/** 数组逐项、按顺序相等（菜单顺序本身是需求的一部分） */
export const equals = (...want) => ({
  test: (actual) => {
    const list = Array.isArray(actual) ? actual : []
    return list.length === want.length && want.every((item, i) => list[i] === item)
  },
  label: `= [${want.join(', ')}]`
})

/** 文本 / 数组里包含全部片段（不限顺序） */
export const containsAll = (...want) => ({
  test: (actual) => {
    const text = asText(actual)
    return want.every((item) => text.includes(item))
  },
  label: `含 ${want.join(' + ')}`
})

/** 文本 / 数组里不包含这些片段 */
export const excludes = (...unwanted) => ({
  test: (actual) => {
    const text = asText(actual)
    return unwanted.every((item) => !text.includes(item))
  },
  label: `不含 ${unwanted.join(' / ')}`
})

/** 数组长度 / 文本长度 / 数值下界 */
export const atLeast = (n) => ({
  test: (actual) => {
    if (typeof actual === 'number') return actual >= n
    return asText(actual).length >= n
  },
  label: `≥ ${n}`
})

export const atMost = (n) => ({
  test: (actual) => {
    if (typeof actual === 'number') return actual <= n
    return asText(actual).length <= n
  },
  label: `≤ ${n}`
})

/** 数组恰好 n 项（比「文本里含 N 首」更严：能挡「同一段渲染了两遍」） */
export const countIs = (n) => ({
  test: (actual) => Array.isArray(actual) && actual.length === n,
  label: `共 ${n} 项`
})

/** 正则匹配（时间、时长、版本号这类） */
export const matches = (re) => ({
  test: (actual) => re.test(asText(actual)),
  label: `匹配 ${re}`
})

/** 非空字符串（「有当前曲」这类：只数行数挡不住占位文案） */
export const hasText = () => ({
  test: (actual) => asText(actual).trim().length > 0,
  label: '非空'
})

export const isTrue = () => ({
  test: (actual) => actual === true,
  label: '= true'
})

export const isFalse = () => ({
  test: (actual) => actual === false,
  label: '= false'
})

/**
 * 给失败信息用的「实际值」摘要：数组只列前 12 项，长文本截断。
 * 期望 / 实际都进 JUnit 与 summary，方便不进 artifact 也能看懂。
 */
export const describe = (value) => {
  if (Array.isArray(value)) {
    const head = value.slice(0, 12).map((item) => asText(item))
    return value.length > 12
      ? `[${head.join(', ')}, …共 ${value.length} 项]`
      : `[${head.join(', ')}]`
  }
  return show(value)
}

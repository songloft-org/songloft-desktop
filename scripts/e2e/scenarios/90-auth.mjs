/**
 * 账号：退出登录 → 登录页 → 连不上 → 重新登录。
 *
 * 这个场景必须放最后：退出登录会把原生面整棵换成登录页，之前所有页面槽的筛选、
 * 滚动位置、文件夹路径全部丢失（重新登录后只剩首页）。
 *
 * 两句不同的失败话术是重点：
 *   · 地址不通 → 「无法连接」（探测失败）；
 *   · 账号密码错 → 「用户名或密码不正确」（401）。
 * 只断言「点了登录」的话，一个永远停在原地的失败也过得去。
 */

import { atLeast, containsAll, exactly } from '../lib/assert.mjs'

const SUBMIT_LOGIN = `(() => {
  const form = document.querySelector('#login-user')?.closest('form')
  if (!form) return 'NOT_FOUND:login-form'
  form.requestSubmit()
  return 'OK'
})()`

export default {
  id: '90-auth',
  title: '退出登录与重新登录',
  reset: 'reload',
  steps: [
    {
      id: 'settings',
      title: '进设置 → 常规',
      run: "window.__t.clickIcon('i-gear')",
      expect: { setTitle: exactly('设置') }
    },
    {
      id: 'logout',
      title: '退出登录 → 登录页（侧栏消失）',
      run: "window.__t.click('#sec-general button', '退出登录')",
      timeoutMs: 12000,
      expect: {
        loginForm: exactly(1),
        navs: exactly(0),
        auth: exactly('guest')
      }
    },
    {
      id: 'type-bad-url',
      title: '填一个连不上的地址 + 账号密码',
      run: "(() => { const a = window.__t.typeLabel('服务器地址', 'http://127.0.0.1:9'); if (a !== 'OK') return a; const b = window.__t.type('#login-user', 'admin'); if (b !== 'OK') return b; return window.__t.type('#login-pass', 'admin') })()",
      expect: { loginForm: exactly(1) }
    },
    {
      id: 'login-unreachable',
      title: '提交 → 说的是「无法连接」，不是密码错',
      run: SUBMIT_LOGIN,
      timeoutMs: 20000,
      expect: {
        loginForm: exactly(1),
        loginText: containsAll('无法连接')
      }
    },
    {
      id: 'type-good-url',
      title: '改回 mock 地址并重新填账号',
      run: "(() => { const a = window.__t.typeLabel('服务器地址', 'http://127.0.0.1:58091'); if (a !== 'OK') return a; const b = window.__t.type('#login-user', 'admin'); if (b !== 'OK') return b; return window.__t.type('#login-pass', 'admin') })()",
      expect: { loginForm: exactly(1) }
    },
    {
      id: 'login-success',
      title: '登录成功 → 回原生面、会话恢复',
      run: SUBMIT_LOGIN,
      timeoutMs: 25000,
      expect: {
        loginForm: exactly(0),
        navs: atLeast(5),
        auth: exactly('authenticated')
      }
    }
  ]
}

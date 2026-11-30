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

/*
 * 确保停在设置页。
 *
 * ★ 不能直接点齿轮：`openSettings` 是 toggle —— 顶栏那颗钮在「已经在设置页」时会把
 *   内容切回上一页。登录成功之后内容页会恢复到登录前的 pane（本场景登录前就在设置），
 *   再点一下正好切走。这里先看设置面板在不在，不在才点。
 */
const ENSURE_SETTINGS = `(() => {
  if (document.querySelector('.set-head')) return 'OK'
  const btn = document.querySelector('.win .titlebar use[href="#i-gear"]')?.closest('button')
  if (!btn) return 'NOT_FOUND:settings-button'
  btn.click()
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
      title: '改回 mock 地址、重新填账号并打开 TLS 放行',
      /* 顺手把「允许无效 TLS 证书」打开再登录：这一步会跟着凭据存下来，
         末尾的 switch-account 拿它验证「开关跟随保存的登录信息」 */
      run: "(() => { const a = window.__t.typeLabel('服务器地址', 'http://127.0.0.1:58091'); if (a !== 'OK') return a; const b = window.__t.type('#login-user', 'admin'); if (b !== 'OK') return b; const c = window.__t.type('#login-pass', 'admin'); if (c !== 'OK') return c; return window.__t.click('[aria-label=\"忽略证书校验\"]') })()",
      expect: { loginForm: exactly(1), loginTls: exactly('true') }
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
    },
    {
      id: 'settings-after-login',
      title: '重新登录后停在设置页',
      run: ENSURE_SETTINGS,
      expect: { setTitle: exactly('设置') }
    },
    {
      id: 'switch-account',
      title: '切换账号 → 账号与 TLS 都跟着保存的登录信息',
      run: "window.__t.click('#sec-general button', '切换账号')",
      expect: {
        loginForm: exactly(1),
        /* 凭据还在、账号名跟着凭据存着 —— 这一格不能是空的（历史 bug：
           自动选中当前服务器时只填了地址与备注名，漏了账号） */
        loginUser: exactly('admin'),
        /* TLS 放行同样是每台服务器的事：登录时开着，选中它就该还原成开 */
        loginTls: exactly('true')
      }
    }
  ]
}

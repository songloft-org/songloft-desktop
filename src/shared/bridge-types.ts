/** preload 与渲染层共享的纯类型（放这里避免 shared/bridge 反向依赖主进程代码） */

export interface StoredCredentials {
  accessToken: string
  refreshToken: string
  expiresIn: number
  /**
   * 登录时填的用户名。
   *
   * 后端没有任何「我是谁」的接口（`/auth/login` 只回 token），所以界面要显示账号
   * 就只能自己记。它跟着凭据按服务器隔离 —— 换个服务器就是另一个账号。
   *
   * ⚠️ 可选：token 静默刷新时只会带 token 三件套，主进程侧因此是**合并写入**
   * （见 `ConfigStore.setCredentials`），整条覆盖会把用户名抹掉。
   */
  username?: string
  /**
   * 登录这台服务器时，「允许无效 TLS 证书」是不是开着。
   *
   * TLS 放行是**每台服务器**的事：自签名的那台要开，公网那台不该开。跟着凭据存下来，
   * 登录页选中它时把开关还原成当时的值（切到手动输入则关掉，见 LoginPage）。
   *
   * ⚠️ 可选：旧版本存下的凭据没有这一项，读出来按 false 处理 —— 别在读取处写
   * `verified === true` 之外的判断（undefined 与 false 语义相同）。
   */
  skipTlsVerify?: boolean
  savedAt: number
}

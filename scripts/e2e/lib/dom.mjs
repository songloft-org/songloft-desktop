/**
 * 页面内工具（注进渲染层，挂到 `window.__t`）。
 *
 * 三条硬规则，改脚本时别破：
 *
 * 1. **可见性过滤只有一处**：`vis()` 同时排除 `[data-hidden="true"]` 与 `[inert]` 子树。
 *    两个内容面（原生 / 扩展）与所有页面槽都常驻 DOM，不过滤会把「藏在别的页里的行」
 *    一起数进来 —— 计数翻倍，而断言看着还挺像那么回事（历史上的原话）。
 * 2. **锚点只用语义钩子**：`data-pane` / `data-fdim` / `data-fdir` / `data-fpath` /
 *    `use[href="#i-*"]` / `aria-label` / 可见文案。视觉类名（字号、边距那一串）会随样式
 *    重构漂走；图标 symbol 与文案是界面契约，改样式不会动它们（见 docs/e2e.md）。
 * 3. **动作返回 'OK' 才算成功**：`NOT_FOUND` / `ERR` 一律判失败。这条堵住「选择器过期了，
 *    步骤还在往下跑、截图看着还行」那种静默放行。
 */

export const HELPERS = String.raw`
window.__t = (() => {
  const all = (sel, root) => Array.from((root || document).querySelectorAll(sel))
  const inHidden = (el) => Boolean(el.closest('[data-hidden="true"]') || el.closest('[inert]'))
  const vis = (sel, root) => all(sel, root).filter((el) => !inHidden(el))
  const txt = (el) => (el && el.textContent ? el.textContent.trim() : '')
  /** 只取元素自己的第一段文字（跳过计数 <b> / <em>），用于「全部43」这类带角标的按钮 */
  const head = (el) => (el && el.firstChild && el.firstChild.textContent ? el.firstChild.textContent.trim() : '')
  const texts = (sel, root) => vis(sel, root).map(txt).filter(Boolean)
  const byText = (sel, text, root) =>
    vis(sel, root).find((el) => (el.textContent || '').includes(text)) || null
  const byLabel = (label) => vis('[aria-label]').find((el) => el.getAttribute('aria-label') === label) || null
  const byIcon = (icon) => {
    const use = all('use[href="#' + icon + '"]').find((el) => !inHidden(el))
    return use ? use.closest('button') : null
  }
  const first = (sel) => vis(sel)[0] || null

  /** React 受控输入：直接改 value 不会触发 onChange，必须走原型上的 setter 再派发 input */
  const setValue = (el, value) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    const desc = Object.getOwnPropertyDescriptor(proto, 'value')
    desc.set.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }

  const notFound = (what) => 'NOT_FOUND:' + what

  return {
    vis,
    txt,
    texts,
    /** 某容器里的文字（设置分区、弹窗正文这类按内容断言的场景） */
    textOf(sel) {
      const el = first(sel)
      return el ? txt(el) : ''
    },
    /** 某容器（可见的那一个）的 innerText —— 保留换行，便于 containsAll 断言多行内容 */
    innerTextOf(sel) {
      const el = first(sel)
      return el ? el.innerText || txt(el) : ''
    },

    click(sel, text) {
      const el = text === undefined ? first(sel) : byText(sel, text)
      if (!el) return notFound(sel + (text === undefined ? '' : '/' + text))
      el.click()
      return 'OK'
    },
    /** 限定在某个容器里点：同一条文案在多个分区出现时（设置页、商店）必须用这个 */
    clickIn(scopeSel, sel, text) {
      const scope = first(scopeSel)
      if (!scope) return notFound(scopeSel)
      const el = text === undefined ? vis(sel, scope)[0] : byText(sel, text, scope)
      if (!el) return notFound(scopeSel + ' >> ' + sel + (text === undefined ? '' : '/' + text))
      el.click()
      return 'OK'
    },
    clickLabel(label) {
      const el = byLabel(label)
      if (!el) return notFound('aria-label=' + label)
      el.click()
      return 'OK'
    },
    clickIcon(icon) {
      const el = byIcon(icon)
      if (!el) return notFound('#' + icon)
      el.click()
      return 'OK'
    },
    clickNth(sel, text, n) {
      const hits = vis(sel).filter((el) => (el.textContent || '').includes(text))
      const el = hits[n]
      if (!el) return notFound(sel + '/' + text + '#' + n + '（命中 ' + hits.length + '）')
      el.click()
      return 'OK'
    },
    type(sel, text) {
      const el = first(sel)
      if (!el) return notFound(sel)
      el.focus()
      setValue(el, text)
      return 'OK'
    },
    typeLabel(label, text) {
      const el = byLabel(label)
      if (!el) return notFound('aria-label=' + label)
      el.focus()
      setValue(el, text)
      return 'OK'
    },
    submit(sel) {
      const el = first(sel)
      if (!el) return notFound(sel)
      if (typeof el.requestSubmit === 'function') el.requestSubmit()
      else el.submit()
      return 'OK'
    },
    /*
     * 从 body 派发（不是 window）：事件会依次冒泡到 document 与 window，
     * 于是「挂在 document 上的 Esc（右键菜单）」「挂在 window 上的全局键」都能收到。
     * 直接派在 window 上不会往 document 传 —— 右键菜单就关不掉。
     */
    key(key, mods) {
      const target = document.body || document.documentElement
      target.dispatchEvent(
        new KeyboardEvent('keydown', Object.assign({ key, bubbles: true, cancelable: true }, mods || {}))
      )
      return 'OK'
    },
    keyOn(sel, key) {
      const el = first(sel)
      if (!el) return notFound(sel)
      el.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      )
      return 'OK'
    },
    /** 带修饰键的点击（Ctrl / Cmd 增减、Shift 区间）：合成 click 才能带 ctrlKey/shiftKey */
    modClick(sel, index, mods) {
      const el = vis(sel)[index]
      if (!el) return notFound(sel + '#' + index)
      el.dispatchEvent(
        new MouseEvent('click', Object.assign({ bubbles: true, cancelable: true, view: window }, mods || {}))
      )
      return 'OK'
    },
    dbl(sel, index) {
      const el = vis(sel)[index || 0]
      if (!el) return notFound(sel + '#' + (index || 0))
      el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }))
      return 'OK'
    },
    /** 右键菜单：坐标取元素自身矩形，避免固定在 (0,0) 被浮层定位逻辑夹到屏幕角 */
    ctx(sel, index) {
      const el = vis(sel)[index || 0]
      if (!el) return notFound(sel + '#' + (index || 0))
      const r = el.getBoundingClientRect()
      el.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          view: window,
          clientX: r.left + Math.min(40, r.width / 2),
          clientY: r.top + Math.min(12, r.height / 2)
        })
      )
      return 'OK'
    },
    /** 二级菜单靠 pointerenter 展开（点它等于「进去」，菜单会整份关掉） */
    hover(sel, text) {
      const el = text === undefined ? first(sel) : byText(sel, text)
      if (!el) return notFound(sel + (text === undefined ? '' : '/' + text))
      el.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
      el.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }))
      el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
      el.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }))
      return 'OK'
    },
    scrollTop(sel) {
      const el = sel ? first(sel) : vis('.page-keep')[0]
      if (!el) return notFound(sel || '.page-keep')
      el.scrollTop = 0
      el.dispatchEvent(new Event('scroll', { bubbles: true }))
      return 'OK'
    },
    /** 滚到底：表尾（已经到底 / 加载更多）要滚到哨兵附近才会渲染出来 */
    scrollBottom(sel) {
      const el = sel ? first(sel) : vis('.page-keep')[0]
      if (!el) return notFound(sel || '.page-keep')
      el.scrollTop = el.scrollHeight
      el.dispatchEvent(new Event('scroll', { bubbles: true }))
      return 'OK'
    },
    attr(sel, name) {
      const el = first(sel)
      return el ? el.getAttribute(name) : null
    },
    style(sel, prop) {
      const el = first(sel)
      return el ? getComputedStyle(el).getPropertyValue(prop) : ''
    },
    rect(sel) {
      const el = first(sel)
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { top: r.top, left: r.left, width: r.width, height: r.height, bottom: r.bottom }
    },
    exists(sel) {
      return Boolean(first(sel))
    },
    count(sel) {
      return vis(sel).length
    },
    /** 失败现场：截断的窗口 DOM（报告里落盘，不进控制台） */
    dom(max) {
      const el = document.querySelector('.win') || document.body
      return (el.outerHTML || '').slice(0, max || 200000)
    },

    /**
     * 统一统计口径。每步都取一份：断言轮询的就是它，失败报告里落盘的也是它。
     * 只放「跨场景都会用到」的键；场景特有的（比如设置页某个分区的正文）用 step.probe 补。
     */
    counts() {
      const win = document.querySelector('.win')
      const ds = (win && win.dataset) || {}
      /*
       * 两个内容面都叫 .surface、都没有区分用的类名，顺序固定「原生在前、扩展在后」。
       * 于是「第一个面的 data-hidden 在不在」就是唯一可靠的判据（见 App.tsx 的 Shell）。
       */
      const surfaces = all('.surface')
      /*
       * ★ 必须比字符串，不能 hasAttribute：React 对 data-* 的布尔值会渲染成
       *   data-hidden="false"（可见面也有这个属性）。用 hasAttribute 判断，
       *   切回原生面之后仍会被判成 extensions —— 这个坑第一次跑就会现形。
       */
      const nativeHidden = surfaces[0] ? surfaces[0].getAttribute('data-hidden') === 'true' : false

      /*
       * 当前曲目行：用「可见的那一页」里的 .lt-row.on —— 页面槽常驻，
       * 别的页里也可能有 .on（历史播放行），不过滤会拿到多行。
       */
      const rows = vis('.lt-row')
      const curIdx = rows.findIndex((el) => el.classList.contains('on'))

      return {
        /* 外壳 */
        /* ★ 这里取的是 dataset 字符串，不要再套 txt() —— txt 读的是 textContent */
        pane: document.querySelector('.nav-item.active[data-pane]')?.dataset.pane || '',
        surface: !surfaces.length ? 'none' : nativeHidden ? 'extensions' : 'native',
        winForm: ds.form || '',
        auth: ds.auth || '',
        fullplayer: ds.fullplayer || '',
        navs: vis('.nav-item').length,

        /* 页头 */
        pageTitle: txt(first('.vh-title') || first('.page-keep:not([data-hidden]) h1')),
        /* 设置页的页头是自绘的（.set-head），不走 .vh-title */
        setTitle: txt(first('.set-head > div')),
        homeTitle: txt(first('.home-head b')),
        pageSubtitle: txt(first('.vh-sub')),

        /* 列表 / 卡片 */
        rows: rows.length,
        selRows: rows.filter((el) => el.classList.contains('sel')).length,
        currentRow: curIdx,
        listFooters: texts('.lt-foot'),
        cards: vis('.gs-card').length,
        /* 缩略图的多选口径：选中集与行一致（.sel 描 accent 环），另带左上角选择框的按下态 */
        selCards: vis('.gs-card.sel').length,
        cardPicks: vis('.gs-card [data-pick]').length,
        pickedCards: vis('.gs-card [data-pick][aria-pressed="true"]').length,
        cardPlays: vis('.gs-card [data-card-play]').length,
        cardTitles: texts('.gs-card .gs-t'),
        playlistCards: vis('.pl[data-plk]').length,
        playlistNames: texts('.pl[data-plk] b'),
        pdTitle: txt(first('.pd-title')),
        /*
         * 歌手页 / 专辑页：vis() 已经滤掉被藏起来的页面槽，所以「第一个可见的
         * .content[data-pane=artist|album]」就是当前那张实体页（两页共用一套头部语义类）。
         */
        entityPane: (() => {
          const el = first('.content[data-pane="artist"], .content[data-pane="album"]')
          return el ? el.dataset.pane : ''
        })(),
        entityTitle: txt(first('.entity-name')),
        entitySubtitle: txt(first('.entity-sub')),
        entityAlbumCards: vis('.entity-album').length,
        entityAlbumNames: texts('.entity-album b'),
        /* 横带分页点：只有专辑溢出（pages > 1）才渲染；mock 每位歌手两张专辑，应为 0 */
        entityDots: vis('.entity-dot').length,
        entityRows: vis(
          '.content[data-pane="artist"] .lt-row, .content[data-pane="album"] .lt-row'
        ).length,
        /* 实体页工具条：当前排序档文案 + 缩略图卡片数（视图切换的判据） */
        entitySort: txt(first('.entity-sort')),
        /* 歌曲 / 曲目那一行的「标题 + 总数」（限定在工具条内，别撞上「专辑」区块那条） */
        entityListHead: txt(first('.entity-bar .entity-sec-head')),
        entityCards: vis(
          '.content[data-pane="artist"] .gs-card, .content[data-pane="album"] .gs-card'
        ).length,
        folderRows: vis('.frow.dir').length,
        folderNames: texts('.frow.dir .fnm'),
        crumbs: txt(first('.crumbs')),
        fnavMeta: txt(first('.fnav-meta')),
        stations: vis('.rad').length,
        stationNames: texts('.rad-meta b'),
        emptyText: txt(first('.lib-empty')),
        searchState: txt(first('.search-state')),
        selectionBars: vis('[data-e2e="selection-bar"]').length,
        selectionText: txt(first('[data-e2e="selection-count"]')),
        progressBars: vis('[role="progressbar"]').length,

        /* 曲库工具条 */
        libSrc: txt(first('.lib-src button.active')),
        /* 「全部43」里的 43 是 <b> 角标：只取按钮自己的第一段文字 */
        libSub: head(first('.lib-sub button.on')),
        libSubLabels: vis('.lib-sub button').map(head),
        /* ★ 必须限定在 .lib-tools 里：窄窗下「曲库来源」也会收成同款 .sortdd 下拉
           （MusicPanes 的 srcOpen），它虽然 CSS 隐藏但仍在 DOM 里，不限定就会点到它 */
        sortLabel: txt(first('.lib-tools .sortdd button > span')),
        dimChips: vis('.dims .chip').map(head),
        /*
         * 分面索引默认是**列表**（DROW = .lt-row + 尾巴），条目名在 .d-t 里；
         * 缩略图视图才有 .gs-card。两者都收一份，断言按当前视图选。
         */
        dimEntryNames: texts('.lt-row .d-t'),
        dimCards: vis('.gs-card').length,
        /* 三颗看法钮的容器类名是 .vsw（不是 .lib-vsw，别照常量名猜） */
        viewButtons: vis('.vsw button').length,

        /* 设置（单页长滚动：分区全在 DOM 里，判「当前在哪」靠 .set-nav 的高亮与吸顶面包屑） */
        settingsNav: texts('.set-nav nav > button.n:not(.sub)'),
        settingsActive: txt(first('.set-nav button.n.active')),
        setBar: txt(first('.set-bar')),
        settingsText: txt(first('.set-main')),

        /* 弹层 */
        modals: vis('.set-dlg, .rc-dialog, .rsm-dialog, .exd-dialog').length,
        modalTitles: texts('.set-dlg b[id], .rc-dialog b[id], .rsm-dialog b[id], .exd-dialog b[id]'),
        modalText: vis('.set-dlg, .rc-dialog, .rsm-dialog, .exd-dialog')
          .map((el) => el.innerText || txt(el))
          .join(' '),
        menus: vis('.rmenu, .ext-menu').length,
        menuItems: texts('.rmenu [role="menuitem"], .ext-menu button'),
        menuDividers: vis('.rmenu .rm-sep, .ext-menu .sep').length,

        /* 播放 */
        playIcon: (first('.playbar .play-main use') || { getAttribute: () => '' }).getAttribute('href'),
        playerTitle: txt(first('.playbar .ctrl-left .meta .song')),
        playerArtist: txt(first('.playbar .ctrl-left .meta .artist')),
        queueItems: vis('.mq-row').length,
        queueCurrent: vis('.mq-row.cur').length,
        lyrics: vis('.big-lyrics .bl').length,
        /* 当前行是 accent 色（逐字行可能是 tone.text，这里只做「至少有高亮」的旁证） */
        lyricActive: vis('.big-lyrics .bl.text-accent').length,
        big: vis('.bigscreen').length,

        /* 迷你形态（与主界面同一个窗口，不是第二个 CDP target） */
        miniTitle: txt(first('.form-mini .m-info .m-song b')),
        miniInfo: Array.from(
          new Set(
            vis('.form-mini .m-info .m-song b, .form-mini .m-info .m-song span')
              .map(txt)
              .filter(Boolean)
          )
        ),
        miniTime: txt(first('.form-mini .m-time')),
        miniControls: vis('.form-mini .m-h button').length,
        miniQueue: vis('.form-mini .mq-panel').length,
        miniPlayIcon: (
          first('.form-mini .m-h button.play use') || { getAttribute: () => '' }
        ).getAttribute('href'),

        /* 扩展面 */
        extSidebar: vis('.ext-sidebar').length,
        extRows: vis('.ext-row').length,
        extNames: texts('.ext-row .ext-name'),
        extBadges: texts('.ext-row .ext-badge'),
        storeCards: vis('.ext-card').length,
        storeNames: texts('.ext-card .ext-card-name'),
        storeActions: texts('.ext-card .ext-btn'),
        extNavItems: texts('.ext-sidebar [data-ext-pane]'),
        pluginWebviews: vis('webview').length,
        /* ★ 挂着的**全部** webview（含被 data-hidden 藏住的那一个）：扩展画布常驻，
           回管理页时页面应当还在（计数仍为 1），只是不可见（pluginWebviews = 0）。
           判「有没有被销毁」只能看这个，未过滤的计数。 */
        pluginWebviewsAll: all('webview').length,
        pluginOverlays: vis('.plugin-view-overlay').length,
        /* 顶栏 ⋯ 折叠菜单：开合靠 style.display 切（vis() 只排除 data-hidden / inert），
           判「开着」只能量 rect 宽高；行内容取按钮文案（打开时才断言它） */
        overflowMenu: (() => {
          const el = first('.overflow-menu')
          if (!el) return 0
          const r = el.getBoundingClientRect()
          return r.width > 0 && r.height > 0 ? 1 : 0
        })(),
        overflowItems: texts('.overflow-menu button'),

        /* 账号 */
        loginForm: vis('#login-user').length ? 1 : 0,
        loginText: (document.querySelector('#login-user')?.closest('form')?.innerText || '').slice(0, 2000),
        /** 账号框当前的值：「切换账号」进来时应当已预填本机记着的账号 */
        loginUser: document.querySelector('#login-user')?.value ?? '',
        /** 「允许无效 TLS 证书」开关（Headless UI 的 Switch → role=switch）：'true' / 'false' */
        loginTls:
          document.querySelector('[aria-label="忽略证书校验"]')?.getAttribute('aria-checked') ?? '',

        /* 提示 */
        toasts: texts('.toast')
      }
    }
  }
})()
'ok'
`

/** 页面已挂上（侧栏出现）才算启动编排跑完；只看 .win 会在启动占位那一帧就通过 */
export const READY_EXPR = "Boolean(document.querySelector('.nav-item, #login-user'))"

/** 重新注入助手（reload 之后旧的 window.__t 随旧文档一起没了） */
export const REINJECT = HELPERS

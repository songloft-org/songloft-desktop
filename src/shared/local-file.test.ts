/**
 * 本地文件换算的单测。
 *
 * 为什么这些纯函数值得单独测：它们决定的不是「显示成什么样」，而是
 *   * 双击关联进来的那个参数**认不认得出来**（认不出来 = 用户双击了却没反应）；
 *   * `<audio>` 请求的那个地址能不能还原回同一个路径（回不来 = 播不出声）；
 *   * 同一首歌反复打开时 id 是否一致（不一致 = 队列里去重失效、歌词缓存各自一份）。
 * 出错的表现全是间接的，排查成本远高于写用例。
 */

import { describe, expect, it } from 'vitest'

import type { LocalMeta } from './local-file'
import {
  AUDIO_EXTENSIONS,
  audioMimeFor,
  baseName,
  extensionOf,
  isAudioFile,
  isLocalFileSong,
  isLocalFileUrl,
  isMissingTag,
  localFileUrl,
  localSongId,
  mergeOnlineMeta,
  normalizeTag,
  itunesCountryChain,
  lyricsQueryVariants,
  pickItunesCandidate,
  stripVersionSuffix,
  pickLyricsRecord,
  queryForMeta,
  RECENT_LOCAL_LIMIT,
  rememberLocalPath,
  parseByteRange,
  splitArtistTitle,
  pathFromLocalFileUrl,
  pickAudioPaths,
  songFromLocalFile,
  titleOf
} from './local-file'

describe('扩展名与标题', () => {
  it('POSIX 与 Windows 路径都能取到文件名', () => {
    expect(baseName('/home/edwin/Music/夜曲.flac')).toBe('夜曲.flac')
    expect(baseName('C:\\Users\\edwin\\Music\\夜曲.flac')).toBe('夜曲.flac')
    // 结尾的斜杠不该把最后一段变成空串
    expect(baseName('/home/edwin/Music/')).toBe('Music')
  })

  it('扩展名统一转小写', () => {
    expect(extensionOf('/x/Song.MP3')).toBe('mp3')
    expect(extensionOf('/x/Song.FLAC')).toBe('flac')
  })

  it('没有扩展名 / 只有点开头的隐藏文件时不猜', () => {
    expect(extensionOf('/x/README')).toBe('')
    expect(extensionOf('/x/.gitignore')).toBe('')
    expect(extensionOf('/x/trailing.')).toBe('')
  })

  it('标题是去掉扩展名的文件名', () => {
    expect(titleOf('/m/01 - 夜曲.flac')).toBe('01 - 夜曲')
    expect(titleOf('C:\\m\\song.mp3')).toBe('song')
    expect(titleOf('/m/noext')).toBe('noext')
  })
})

describe('音频判定', () => {
  it('认得的格式（含大小写）判为音频', () => {
    expect(isAudioFile('/m/a.mp3')).toBe(true)
    expect(isAudioFile('/m/a.FLAC')).toBe(true)
    expect(isAudioFile('C:\\m\\a.M4a')).toBe(true)
  })

  it('放不出来的格式不算音频（认领了却放不出比不认领更糟）', () => {
    expect(isAudioFile('/m/a.wma')).toBe(false)
    expect(isAudioFile('/m/a.ape')).toBe(false)
    expect(isAudioFile('/m/a.dsf')).toBe(false)
  })

  it('非音频文件不算音频', () => {
    expect(isAudioFile('/m/cover.jpg')).toBe(false)
    expect(isAudioFile('/m/notes.txt')).toBe(false)
    expect(isAudioFile('/m/播放列表.m3u')).toBe(false)
  })

  it('MIME 按扩展名给，认不出来返回 null', () => {
    expect(audioMimeFor('/m/a.mp3')).toBe('audio/mpeg')
    expect(audioMimeFor('/m/a.flac')).toBe('audio/flac')
    expect(audioMimeFor('/m/a.ogg')).toBe('audio/ogg')
    expect(audioMimeFor('/m/a.ape')).toBeNull()
  })

  it('清单里的每个扩展名都认得出 MIME（清单与判定同源）', () => {
    expect(AUDIO_EXTENSIONS.length).toBeGreaterThan(0)
    for (const ext of AUDIO_EXTENSIONS) {
      expect(isAudioFile(`/m/a.${ext}`)).toBe(true)
      expect(audioMimeFor(`/m/a.${ext}`)).toBeTruthy()
    }
  })
})

describe('命令行参数里挑音频文件', () => {
  it('挑出音频路径，滤掉开关与可执行文件自身', () => {
    expect(
      pickAudioPaths([
        '/opt/songloft/songloft-desktop',
        '--inspect=9229',
        '/home/edwin/Music/夜曲.flac',
        '/home/edwin/Music/a.MP3'
      ])
    ).toEqual(['/home/edwin/Music/夜曲.flac', '/home/edwin/Music/a.MP3'])
  })

  it('带等号的开关即使是音频扩展名也不认', () => {
    expect(pickAudioPaths(['--play=a.mp3'])).toEqual([])
  })

  it('空参数返回空', () => {
    expect(pickAudioPaths([])).toEqual([])
  })
})

describe('地址 ↔ 路径', () => {
  it('来回一趟还是同一个路径（空格 / 中文 / Windows 盘符都得活下来）', () => {
    for (const path of [
      '/home/edwin/Music/夜曲.flac',
      '/home/edwin/Music/with space & #.mp3',
      'C:\\Users\\edwin\\Music\\song.mp3'
    ]) {
      expect(pathFromLocalFileUrl(localFileUrl(path))).toBe(path)
    }
  })

  it('地址里不会有裸的斜杠与空格（交给 <audio> 之前必须已经编码好）', () => {
    const url = localFileUrl('/home/edwin/Music/with space/夜曲.flac')
    expect(url.startsWith('songloft-media://local/')).toBe(true)
    expect(url.slice('songloft-media://local/'.length)).not.toContain('/')
    expect(url).not.toContain(' ')
  })

  it('别人的地址一律不认', () => {
    expect(isLocalFileUrl('http://localhost:58091/api/v1/songs/1/audio')).toBe(false)
    expect(isLocalFileUrl('file:///home/edwin/a.mp3')).toBe(false)
    expect(isLocalFileUrl(null)).toBe(false)
    expect(isLocalFileUrl(undefined)).toBe(false)
    expect(pathFromLocalFileUrl('http://localhost:58091/a.mp3')).toBeNull()
  })

  it('是不是本地文件按地址判，不看 type', () => {
    expect(isLocalFileSong({ url: localFileUrl('/m/a.mp3'), source_url: null })).toBe(true)
    expect(isLocalFileSong({ url: null, source_url: localFileUrl('/m/a.mp3') })).toBe(true)
    expect(isLocalFileSong({ url: '/api/v1/songs/1/audio', source_url: null })).toBe(false)
  })
})

describe('歌曲 id', () => {
  it('同一个路径永远同一个 id，且是负数（与服务端 id 永不冲突）', () => {
    expect(localSongId('/m/a.mp3')).toBe(localSongId('/m/a.mp3'))
    expect(localSongId('/m/a.mp3')).toBeLessThan(0)
    expect(localSongId('/m/b.mp3')).toBeLessThan(0)
  })

  it('不同路径的 id 不同', () => {
    const ids = new Set(
      ['/m/a.mp3', '/m/b.mp3', '/m/c.flac', '/m/d.flac', '/m/夜曲.flac'].map(localSongId)
    )
    expect(ids.size).toBe(5)
  })
})

describe('parseByteRange', () => {
  const SIZE = 1000

  it('没有 Range 就整份给', () => {
    expect(parseByteRange(null, SIZE)).toBeNull()
    expect(parseByteRange('', SIZE)).toBeNull()
    // 认不出来的写法（单位不是 bytes、区间是字母）同样退回整份
    expect(parseByteRange('items=0-9', SIZE)).toBeNull()
    expect(parseByteRange('bytes=a-b', SIZE)).toBeNull()
  })

  it('三种写法都认', () => {
    expect(parseByteRange('bytes=100-199', SIZE)).toEqual({ start: 100, end: 199 })
    expect(parseByteRange('bytes=100-', SIZE)).toEqual({ start: 100, end: 999 })
    expect(parseByteRange('bytes=-200', SIZE)).toEqual({ start: 800, end: 999 })
  })

  it('越界的 end 夹到文件末尾（Chromium 经常要一大段）', () => {
    expect(parseByteRange('bytes=0-99999999', SIZE)).toEqual({ start: 0, end: 999 })
  })

  it('起点在文件之外 → 416（不是整份重发）', () => {
    expect(parseByteRange('bytes=1000-', SIZE)).toBe('unsatisfiable')
    expect(parseByteRange('bytes=5000-9999', SIZE)).toBe('unsatisfiable')
    expect(parseByteRange('bytes=200-100', SIZE)).toBe('unsatisfiable')
  })

  it('空文件上任何区间都不成立', () => {
    expect(parseByteRange('bytes=0-', 0)).toBe('unsatisfiable')
  })

  it('多区间只取第一段', () => {
    expect(parseByteRange('bytes=0-9,20-29', SIZE)).toEqual({ start: 0, end: 9 })
  })

  it('后缀比文件还长时给整份', () => {
    expect(parseByteRange('bytes=-99999', SIZE)).toEqual({ start: 0, end: 999 })
  })
})

describe('songFromLocalFile', () => {
  it('只填能从路径得到的东西，其余留空', () => {
    const song = songFromLocalFile('/home/edwin/Music/01 - 夜曲.FLAC')
    expect(song.id).toBe(localSongId('/home/edwin/Music/01 - 夜曲.FLAC'))
    expect(song.type).toBe('local')
    expect(song.title).toBe('01 - 夜曲')
    expect(song.format).toBe('flac')
    expect(song.file_path).toBe('/home/edwin/Music/01 - 夜曲.FLAC')
    expect(song.url).toBe(localFileUrl('/home/edwin/Music/01 - 夜曲.FLAC'))
    expect(song.artist).toBeNull()
    expect(song.cover_url).toBeNull()
    expect(song.lyric_url).toBeNull()
    expect(song.source_url).toBeNull()
    expect(song.duration).toBe(0)
  })
})

describe('rememberLocalPath', () => {
  it('最新置顶，同路径只留一条', () => {
    expect(rememberLocalPath(['/a.mp3', '/b.mp3'], '/c.mp3')).toEqual([
      '/c.mp3',
      '/a.mp3',
      '/b.mp3'
    ])
    expect(rememberLocalPath(['/a.mp3', '/b.mp3'], '/b.mp3')).toEqual(['/b.mp3', '/a.mp3'])
  })

  it('原数组不被改动，空路径原样返回', () => {
    const old = ['/a.mp3']
    expect(rememberLocalPath(old, '/b.mp3')).not.toBe(old)
    expect(old).toEqual(['/a.mp3'])
    expect(rememberLocalPath(old, '')).toEqual(old)
  })

  it('最多留 200 条，丢掉最旧的', () => {
    const many = Array.from({ length: RECENT_LOCAL_LIMIT }, (_, i) => `/${i}.mp3`)
    const next = rememberLocalPath(many, '/new.mp3')
    expect(next).toHaveLength(RECENT_LOCAL_LIMIT)
    expect(next[0]).toBe('/new.mp3')
    expect(next.at(-1)).toBe(`/${RECENT_LOCAL_LIMIT - 2}.mp3`)
  })
})

const bareMeta = (extra: Partial<LocalMeta> = {}): LocalMeta => ({
  path: '/music/a.mp3',
  title: null,
  artist: null,
  album: null,
  albumArtist: null,
  year: null,
  genre: null,
  track: null,
  duration: null,
  coverDataUrl: null,
  lyrics: null,
  ...extra
})

describe('缺失判定与查询键', () => {
  it('空白、占位词与纯轨道号都算缺失', () => {
    for (const value of [null, undefined, '', '   ', '\u3000', '未知', 'UNKNOWN', '01', '--']) {
      expect(isMissingTag(value)).toBe(true)
    }
    expect(isMissingTag('夜曲')).toBe(false)
    expect(isMissingTag(2005)).toBe(false)
    expect(isMissingTag(0)).toBe(true)
  })

  it('归一化只用于匹配，不影响显示值', () => {
    expect(normalizeTag(' 周杰伦 (Live) ')).toBe('周杰伦live')
  })

  it('没有内嵌艺人/专辑、文件名也不是「艺人 - 标题」就不查外网', () => {
    expect(queryForMeta(bareMeta(), 'track01')).toBeNull()
    expect(queryForMeta(bareMeta(), '01 - 夜曲')).toEqual({
      title: '夜曲',
      artist: null, // 纯轨道号不是艺人，不当查询键
      album: null,
      duration: null
    })
    expect(queryForMeta(bareMeta({ artist: '周杰伦', duration: 264 }), '夜曲')).toEqual({
      title: '夜曲',
      artist: '周杰伦',
      album: null,
      duration: 264
    })
  })

  it('文件名只有「艺人 - 标题」时拆得出候选', () => {
    expect(splitArtistTitle('周杰伦 - 夜曲')).toEqual({ artist: '周杰伦', title: '夜曲' })
    expect(splitArtistTitle('夜曲')).toBeNull()
  })
})

describe('在线结果筛选与合并', () => {
  it('iTunes 候选要对上标题或艺人，精确匹配优先', () => {
    const query = { title: '夜曲', artist: '周杰伦', album: null, duration: null }
    const results = [
      { trackName: '夜曲（钢琴版）', artistName: '其他' },
      { trackName: '夜曲', artistName: '周杰伦' }
    ]
    expect(pickItunesCandidate(results, query)).toBe(results[1])
    expect(pickItunesCandidate([{ trackName: '晴天', artistName: '别人' }], query)).toBeNull()
  })

  it('iTunes 候选跨简繁匹配（港台区繁体元数据 ↔ 简体查询）', () => {
    const query = { title: '挥着翅膀的女孩', artist: '容祖儿', album: null, duration: null }
    const results = [
      { trackName: '揮著翅膀的女孩', artistName: '容祖兒' },
      { trackName: '晴天', artistName: '周杰倫' }
    ]
    expect(pickItunesCandidate(results, query)).toBe(results[0])
    // 简繁折算不改变西文与汉字混排的行为
    expect(
      pickItunesCandidate([{ trackName: 'Bones', artistName: 'Imagine Dragons' }], query)
    ).toBeNull()
  })

  it('含汉字的查询降级到港台区，纯西文维持美区默认', () => {
    expect(
      itunesCountryChain({ title: '挥着翅膀的女孩', artist: '容祖儿', album: null, duration: null })
    ).toEqual(['TW', 'HK', 'CN'])
    expect(
      itunesCountryChain({ title: '晴天', artist: null, album: null, duration: null })
    ).toEqual(['TW', 'HK', 'CN'])
    expect(
      itunesCountryChain({ title: 'Bones', artist: 'Imagine Dragons', album: null, duration: null })
    ).toEqual([''])
  })

  it('歌词候选优先同步歌词，其次纯文本', () => {
    expect(
      pickLyricsRecord([
        { plainLyrics: '[00:01.00]第一句' },
        { syncedLyrics: '[00:01.00]第一句', plainLyrics: null }
      ])
    ).toEqual({ lyrics: '[00:01.00]第一句', instrumental: false })
    expect(pickLyricsRecord([])).toEqual({ lyrics: null, instrumental: false })
    expect(pickLyricsRecord([{ instrumental: true }])).toEqual({
      lyrics: null,
      instrumental: true
    })
  })

  it('给了查询键时只挑「对得上名字」的那条（search 会把 Live / 翻唱一起带回来）', () => {
    const query = { title: '一千零一个愿望', artist: '4 In Love', album: null, duration: null }
    const records = [
      { trackName: '一千零一個願望 (Live)', syncedLyrics: '[00:01.00]别的版本' },
      { trackName: '一千零一個願望', syncedLyrics: '[00:01.00]正片' }
    ]
    // 繁体标题折算后与简体查询相等 → 挑正片那条
    expect(pickLyricsRecord(records, query).lyrics).toBe('[00:01.00]正片')
  })

  it('查询键与候选都对不上时退回第一条（不把词贴错歌也不空手而归）', () => {
    const query = { title: '完全不同的歌', artist: null, album: null, duration: null }
    const records = [{ trackName: '一千零一個願望', syncedLyrics: '[00:01.00]词' }]
    expect(pickLyricsRecord(records, query).lyrics).toBe('[00:01.00]词')
  })

  it('歌词查询键要带繁体变体（LRCLIB 的中文条目以繁体为主）', () => {
    const query = { title: '一千零一个愿望', artist: '4 In Love', album: '谁怕谁', duration: 258 }
    const variants = lyricsQueryVariants(query)
    expect(variants).toHaveLength(2)
    expect(variants[0]).toEqual(query)
    expect(variants[1]).toEqual({
      title: '一千零一個願望',
      artist: '4 In Love',
      album: '誰怕誰',
      duration: 258
    })
  })

  it('查询键本来就是繁体（或纯西文）时只留一个变体', () => {
    expect(
      lyricsQueryVariants({ title: '一千零一個願望', artist: null, album: null, duration: null })
    ).toHaveLength(1)
    expect(
      lyricsQueryVariants({
        title: 'Bones',
        artist: 'Imagine Dragons',
        album: null,
        duration: null
      })
    ).toHaveLength(1)
  })

  it('剥掉版本后缀：括号段与横杠后的补充（只为检索，不改显示）', () => {
    expect(stripVersionSuffix('Wonderful U(Demo Version)-《圆》英语版')).toBe('Wonderful U')
    expect(stripVersionSuffix('夜曲（钢琴版）')).toBe('夜曲')
    expect(stripVersionSuffix('Love Can - Live')).toBe('Love Can')
    // 词内连字符不动（横杠前没有空格，不当成版本说明）
    expect(stripVersionSuffix('Rock-N-Roll')).toBe('Rock-N-Roll')
    expect(stripVersionSuffix('夜曲')).toBe('夜曲')
  })

  it('去后缀的变体排在原样之后（库里有干净歌名时靠它命中）', () => {
    const query = {
      title: 'Wonderful U(Demo Version)-《圆》英语版',
      artist: 'AGA',
      album: null,
      duration: null
    }
    const variants = lyricsQueryVariants(query)
    expect(variants[0]?.title).toBe('Wonderful U(Demo Version)-《圆》英语版')
    expect(variants[1]?.title).toBe('Wonderful U')
  })

  it('本地已有值不被在线结果覆盖，缺的才补', () => {
    const local = bareMeta({ title: '夜曲', albumArtist: '周杰伦', lyrics: '[00:00.00]本地' })
    expect(
      mergeOnlineMeta(local, {
        title: '夜曲（Live）',
        artist: '别人',
        album: '新专辑',
        artworkUrl: 'https://cdn.example/a.jpg',
        lyrics: '[00:00.00]在线'
      })
    ).toMatchObject({
      title: '夜曲',
      artist: '周杰伦', // albumArtist 在线结果之前
      album: '新专辑',
      coverDataUrl: 'https://cdn.example/a.jpg',
      lyrics: '[00:00.00]本地'
    })
  })
})

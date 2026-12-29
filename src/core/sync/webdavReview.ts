// Adapter for 4c96a96 / 2873592: leave the fork's versioned backup manifest,
// atomic publication and previous-generation recovery intact.
import SHA256 from 'crypto-js/sha256'
import { initialPlaylistBase, mergePlaylists } from './webdavPlaylistMerge'
import { validateListBackup } from './listBackupCompat'

export type ReviewKind = 'lists' | 'settings'
export type ReviewRow = { id: string; label: string; detail: string }
export type ReviewPicker = (rows: ReviewRow[]) => Promise<ReadonlySet<string> | null>
const stable = (v: unknown): unknown => Array.isArray(v) ? v.map(stable)
  : v !== null && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort()
    .map(k => [k, stable((v as Record<string, unknown>)[k])])) : v
export const fingerprint = (v: unknown) => SHA256(JSON.stringify(stable(v)) ?? '').toString()
const privateList = /^userlist_(?:wy|tx|kg|kw|mg)_sync_.+$/

export function playlistReview(localRaw: unknown, remoteRaw: unknown) {
  const local = validateListBackup(localRaw), remote = validateListBackup(remoteRaw)
  const project = (v: LX.List.ListDataFull) => ({ defaultList: v.defaultList, loveList: v.loveList,
    userList: v.userList.filter(l => !privateList.test(l.id)) })
  const L = project(local), R = project(remote), base = initialPlaylistBase(L, R)
  const first = mergePlaylists(base, L, R, fingerprint)
  const remoteIds = new Set(R.userList.map(l => 'user:' + l.id))
  const pickable = first.conflicts.filter(x => x.playlistUnit !== 'directory' &&
    (!x.playlistUnit.startsWith('user:') || remoteIds.has(x.playlistUnit)))
  return {
    rows: pickable.map(x => ({ id: x.id, label: x.playlistTitle, detail: '本地：' + x.local + '；云端：' + x.remote })),
    apply(ids: ReadonlySet<string>): LX.List.ListDataFull {
      const choices = new Map(first.conflicts.map(x => [x.id, 'local' as 'local' | 'remote']))
      for (const x of pickable) if (ids.has(x.id)) choices.set(x.id, 'remote')
      const resolved = mergePlaylists(base, L, R, fingerprint, choices).playlists
      // Retain local-only, platform-linked, and unselected lists in local order.
      const chosenLists = new Set(pickable.filter(x => ids.has(x.id)).map(x => x.playlistUnit))
      const byId = new Map(resolved.userList.filter(l => chosenLists.has('user:' + l.id)).map(l => [l.id, l]))
      const seen = new Set(local.userList.map(l => l.id))
      return { ...local, defaultList: resolved.defaultList, loveList: resolved.loveList,
        userList: [...local.userList.map(l => byId.get(l.id) ?? l), ...resolved.userList.filter(l => !seen.has(l.id))] }
    },
  }
}

// Only ordinary portable switches. Never import URLs, credentials, plugin scripts,
// device paths or per-device playback profile / Folia choices via this review.
const ordinary = {
  'player.isShowLyricTranslation': '显示歌词翻译', 'player.isShowLyricRoma': '显示罗马音',
  'player.isLyricBold': '歌词加粗', 'player.isEnableWordByWordLyric': '逐字歌词',
  'player.isShowNotificationImage': '通知栏显示封面', 'player.isCoverCircular': '圆形封面',
  'common.showSidebarFooter': '显示侧栏页脚', 'common.autoHidePlayBar': '自动隐藏播放栏',
  'common.showBackBtn': '显示返回按钮', 'common.showExitBtn': '显示退出按钮',
  'theme.fontShadow': '文字阴影', 'theme.hideBgDark': '隐藏深色背景',
} as const
export function settingsReview(local: Partial<LX.AppSetting>, remote: unknown) {
  if (!remote || typeof remote !== 'object' || Array.isArray(remote)) throw new Error('云端设置格式无效')
  const data = remote as Partial<LX.AppSetting>
  const keys = (Object.keys(ordinary) as Array<keyof typeof ordinary>).filter(k =>
    Object.prototype.hasOwnProperty.call(data, k) && typeof data[k] === 'boolean' &&
    typeof local[k] === 'boolean' && data[k] !== local[k])
  return { rows: keys.map(id => ({ id, label: ordinary[id], detail: '本地：' + (local[id] ? '开' : '关') + '；云端：' + (data[id] ? '开' : '关') })),
    apply: (ids: ReadonlySet<string>) => Object.fromEntries(keys.filter(k => ids.has(k)).map(k => [k, data[k]])) as Partial<LX.AppSetting> }
}

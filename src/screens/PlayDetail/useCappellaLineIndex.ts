import { getLyricOffsetMs } from '@/plugins/lyric'
import { useProgress } from '@/store/player/hook'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import type { LyricStyle } from './lyricStyles'

export default function useCappellaLineIndex(
  mode: LyricStyle,
  line: number,
  firstLineTime: number | undefined,
  visible: boolean
) {
  // The parser can select index 0 before the first timestamp.
  const checkIntro = visible && mode === 'cappella' && line === 0 && firstLineTime != null
  useProgress(checkIntro)
  if (!checkIntro) return line

  const rate = settingState.setting['player.playbackRate'] || 1
  const positionMs = playerState.progress.nowPlayTime * 1000 + getLyricOffsetMs(rate)
  return positionMs < firstLineTime ? -1 : line
}

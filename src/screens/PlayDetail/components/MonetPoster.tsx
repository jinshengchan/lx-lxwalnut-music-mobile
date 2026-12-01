import { memo } from 'react'
import { StyleSheet, View } from 'react-native'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { usePlayerMusicInfo } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'

export default memo(function MonetPoster({ compact }: { compact: boolean }) {
  const { id, pic, name, singer } = usePlayerMusicInfo()
  const theme = useTheme()
  if (!id) return null

  const width = compact ? 48 : 66
  return (
    <View
      style={[styles.poster, { borderColor: theme['c-primary-alpha-200'] }]}
      pointerEvents="none"
    >
      <Image url={pic} cache style={[styles.cover, { width, height: Math.round(width * 1.05) }]} />
      <View style={styles.caption}>
        {singer ? <Text size={12} color={theme['c-600']} numberOfLines={1}>{singer}</Text> : null}
        <Text size={compact ? 16 : 20} color={theme['c-font']} numberOfLines={2} style={styles.title}>
          {name}
        </Text>
      </View>
    </View>
  )
})

const styles = StyleSheet.create({
  poster: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 20,
    paddingVertical: 10,
    gap: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  cover: { borderRadius: 4 },
  caption: { flex: 1, gap: 3 },
  title: { fontWeight: '700' },
})

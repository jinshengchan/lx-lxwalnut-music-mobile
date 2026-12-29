import { useEffect, useRef, useState } from 'react'
import { FlatList, Modal, Pressable, SafeAreaView, TextInput, View } from 'react-native'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import Button from '../../components/Button'
import type { ReviewPicker, ReviewRow } from '@/core/sync/webdavReview'

export function useWebDAVReviewDialog() {
  const theme = useTheme()
  const [rows, setRows] = useState<ReviewRow[] | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const pending = useRef<((ids: ReadonlySet<string> | null) => void) | null>(null)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; pending.current?.(null); pending.current = null } }, [])
  const pick: ReviewPicker = data => new Promise(resolve => {
    if (!mounted.current || pending.current) { resolve(null); return }
    pending.current = resolve; setQuery(''); setSelected(new Set()); setRows(data)
  })
  const finish = (ids: ReadonlySet<string> | null) => { const resolve = pending.current; pending.current = null; setRows(null); resolve?.(ids) }
  const fg = theme['c-font'], bg = theme['c-content-background']
  const dialog = rows && <Modal visible animationType="fade" onRequestClose={() => finish(null)}>
    <SafeAreaView style={{ flex: 1, padding: 16, backgroundColor: bg }}>
      <Text size={18}>选择从云端恢复的项目</Text><Text size={13}>不勾选就保留本机；不会上传或删除本机独有歌单。</Text>
      <TextInput value={query} onChangeText={setQuery} style={{ height: 42, color: fg }} placeholder="搜索项目" accessibilityLabel="搜索项目" />
      <FlatList style={{ flex: 1 }} keyboardShouldPersistTaps="handled" data={rows.filter(x => x.label.toLowerCase().includes(query.trim().toLowerCase()))}
        keyExtractor={x => x.id} extraData={selected} ListEmptyComponent={<Text>没有匹配项目</Text>}
        renderItem={({ item }) => <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: selected.has(item.id) }}
          style={{ paddingVertical: 8 }} onPress={() => setSelected(prev => { const next = new Set(prev); if (next.has(item.id)) next.delete(item.id); else next.add(item.id); return next })}>
          <Text>{selected.has(item.id) ? '☑ ' : '□ '}{item.label}</Text><Text size={12} numberOfLines={3}>{item.detail}</Text>
        </Pressable>} />
      <View style={{ flexDirection: 'row' }}><Button onPress={() => finish(null)}>取消</Button>
        <Button disabled={!selected.size} onPress={() => finish(selected)}>恢复所选（{selected.size}）</Button></View>
    </SafeAreaView>
  </Modal>
  return { pick, dialog }
}

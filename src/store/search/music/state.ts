import music from '@/utils/musicSdk'

export declare interface ListInfo {
  list: LX.Music.MusicInfoOnline[]
  total: number
  page: number
  maxPage: number
  limit: number
  key: string | null
}

interface ListInfos extends Partial<Record<LX.OnlineMusicSource, ListInfo>> {
  all: ListInfo
}

export type Source = LX.OnlineMusicSource | 'all'

export interface InitState {
  searchText: string
  source: Source
  sources: Source[]
  listInfos: ListInfos
  maxPages: Partial<Record<LX.OnlineMusicSource, number>>
}

const state: InitState = {
  searchText: '',
  source: 'wy',
  sources: [],
  listInfos: {
    all: {
      page: 1,
      maxPage: 0,
      limit: 30,
      total: 0,
      list: [],
      key: null,
    },
  },
  maxPages: {},
}

for (const source of music.sources) {
  if (!music[source.id as LX.OnlineMusicSource]?.musicSearch) continue
  state.sources.push(source.id as LX.OnlineMusicSource)
  state.listInfos[source.id as LX.OnlineMusicSource] = {
    page: 1,
    maxPage: 0,
    limit: 30,
    total: 0,
    list: [],
    key: '',
  }
  state.maxPages[source.id as LX.OnlineMusicSource] = 0
}
state.sources.push('all')

export default state

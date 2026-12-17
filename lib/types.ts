export type Comment = {
  author: string
  text: string
  likes: number
}

export type Reel = {
  shortcode: string
  account: string
  url: string
  caption: string
  likes: number
  comments: number
  views: number
  shares: number | null
  durationSec: number | null
  createdAt: string
  videoUrl: string | null
  /** Отдельная звуковая дорожка: в разы легче видео, её и расшифровываем. */
  audioUrl: string | null
  thumbnailUrl: string | null
  topComments: Comment[]
  /** Когда собраны лучшие комментарии отдельным сборщиком; до этого — 10 последних из ленты. */
  commentsFetchedAt: string | null
  /** Закреплённый ролик — витрина аккаунта, часто старше остальных. */
  pinned: boolean
  /** Ролик снят под собственный звук, а не под чужой трек. */
  originalAudio: boolean
  /** «Исполнитель — трек», если ролик идёт под чужую музыку. */
  music: string

  followers: number | null
  virality: number | null
  outlier: number | null
  er: number | null

  status: ReelStatus
  note: string

  transcript: string
  speech: SpeechKind
  visual: string
  analyzedAt: string | null

  firstSeenAt: string
  updatedAt: string
}

export type ReelStatus = 'new' | 'picked' | 'dropped'
export type SpeechKind = 'unknown' | 'speech' | 'silent'

export type Account = {
  username: string
  followers: number | null
  followersSource: FollowersSource
  reelsCount: number
  medianViews: number
  avgViews: number
  maxVirality: number | null
  maxOutlier: number | null
  viralCount: number
  lastReelAt: string | null
  isOwn: boolean
  /** Лента автора уже собиралась. Автор, у которого брали только отдельный ролик, сюда не входит. */
  feedScanned: boolean
  scrapedAt: string
  error: string
}

export type FollowersSource = 'apify' | 'manual' | 'none'

export type RunLog = {
  id: string
  startedAt: string
  finishedAt: string | null
  accounts: string[]
  /** Отдельные ролики, добавленные по прямой ссылке. */
  reelUrls: string[]
  /** Профили, которые уже сканировали раньше, — в этот сбор не пошли. */
  skipped?: string[]
  own?: boolean
  reelsAdded: number
  reelsUpdated: number
  errors: { account: string; reason: string }[]
  state: 'running' | 'done' | 'failed'
  apifyRunIds: string[]
  message: string
}

export type Settings = {
  viralityThreshold: number
  outlierThreshold: number
  reelsPerAccount: number
  /** Ролики старше этой даты Apify даже не собирает — так выгрузка дешевле. */
  sinceDate: string
  /** Ниша проекта — подставляется в промпт для анализа. */
  niche: string
  /** Показывать закреплённые ролики, даже если они старше выбранной даты. */
  keepPinned: boolean
  /** Брать ролик и по отрыву от медианы, когда виральность ниже порога. */
  useOutlier: boolean
  /** Ролики длиннее этого в выборку не идут: это уже другой жанр. */
  maxDurationSec: number
  minWordsForSpeech: number
  /** Сколько лучших комментариев собирать на отобранный ролик. От этого зависит цена. */
  commentsPerReel: number
}

/** Одна выгрузка в файл: ролики, разобранные с прошлого скачивания. */
export type Session = {
  id: string
  createdAt: string
  /** Какие ролики вошли: по ним не даём добавить тот же ролик второй раз. */
  shortcodes: string[]
  /** Сам файл. Ролики после сессии удаляются, файл остаётся. */
  markdown?: string
}

export type Project = {
  id: string
  name: string
  /** Вымышленные данные: анализ показывает готовые разборы и ключей не требует. */
  demo?: boolean
  createdAt: string
  reels: Record<string, Reel>
  accounts: Record<string, Account>
  runs: RunLog[]
  sessions: Session[]
  settings: Settings
}

export type Database = {
  version: number
  projects: Record<string, Project>
  activeProjectId: string
  updatedAt: string
}

export const DEFAULT_SETTINGS: Settings = {
  viralityThreshold: 10,
  outlierThreshold: 3,
  reelsPerAccount: 35,
  sinceDate: '2025-01-01',
  niche: '',
  keepPinned: true,
  useOutlier: false,
  maxDurationSec: 60,
  minWordsForSpeech: 10,
  commentsPerReel: 50,
}

export function newProject(name: string): Project {
  return {
    id: `p${Date.now().toString(36)}`,
    name,
    createdAt: new Date().toISOString(),
    reels: {},
    accounts: {},
    runs: [],
    sessions: [],
    settings: { ...DEFAULT_SETTINGS },
  }
}

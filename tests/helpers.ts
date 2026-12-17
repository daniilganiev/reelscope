import { newProject, type Account, type Project, type Reel } from '@/lib/types'

export function reel(patch: Partial<Reel> = {}): Reel {
  return {
    shortcode: 'abc',
    account: 'author',
    url: 'https://www.instagram.com/reel/abc/',
    caption: '',
    likes: 0,
    comments: 0,
    views: 1000,
    shares: null,
    durationSec: 20,
    createdAt: '2026-01-10T00:00:00.000Z',
    videoUrl: null,
    audioUrl: null,
    thumbnailUrl: null,
    topComments: [],
    commentsFetchedAt: null,
    pinned: false,
    originalAudio: true,
    music: '',
    followers: null,
    virality: null,
    outlier: null,
    er: null,
    status: 'new',
    note: '',
    transcript: '',
    speech: 'unknown',
    visual: '',
    analyzedAt: null,
    firstSeenAt: '2026-01-11T00:00:00.000Z',
    updatedAt: '2026-01-11T00:00:00.000Z',
    ...patch,
  }
}

export function account(patch: Partial<Account> = {}): Account {
  return {
    username: 'author',
    followers: null,
    followersSource: 'none',
    reelsCount: 0,
    medianViews: 0,
    avgViews: 0,
    maxVirality: null,
    maxOutlier: null,
    viralCount: 0,
    lastReelAt: null,
    isOwn: false,
    feedScanned: false,
    scrapedAt: '',
    error: '',
    ...patch,
  }
}

export function project(reels: Reel[] = [], accounts: Account[] = []): Project {
  return {
    ...newProject('Тест'),
    reels: Object.fromEntries(reels.map((r) => [r.shortcode, r])),
    accounts: Object.fromEntries(accounts.map((a) => [a.username, a])),
  }
}

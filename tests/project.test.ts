import { describe, expect, it } from 'vitest'
import { DEMO_ANALYSIS, demoProject } from '@/lib/demo'
import { closeSession, pendingForSession } from '@/lib/export-md'
import { viralReels } from '@/lib/metrics'
import { mergeScrape } from '@/lib/mutations'
import type { Project, Reel } from '@/lib/types'
import { account, project, reel } from './helpers'

function withRun(target: Project, accounts: string[], reelUrls: string[] = []): Project {
  target.runs.push({
    id: 'run',
    startedAt: '',
    finishedAt: null,
    accounts,
    reelUrls,
    reelsAdded: 0,
    reelsUpdated: 0,
    errors: [],
    state: 'running',
    apifyRunIds: ['run'],
    message: '',
  })
  return target
}

describe('mergeScrape', () => {
  it('не берёт совместные публикации чужих авторов и отмечает пустые профили', () => {
    const target = withRun(project(), ['author', 'empty'])
    const log = mergeScrape(target, 'run', true, [reel(), reel({ shortcode: 'x', account: 'coauthor' })], [])
    expect(Object.keys(target.reels)).toEqual(['abc'])
    expect(log.errors.map((e) => e.account)).toEqual(['empty'])
    expect(target.accounts.author.feedScanned).toBe(true)
  })

  it('при повторном сборе обновляет цифры, но сохраняет решение и разбор', () => {
    const saved = reel({ status: 'picked', note: 'взять хук', visual: 'разбор', analyzedAt: '2026-01-12' })
    const target = withRun(project([saved], [account()]), ['author'])
    mergeScrape(target, 'run', true, [reel({ views: 9000, videoUrl: 'https://new' })], [])
    expect(target.reels.abc).toMatchObject({
      views: 9000,
      videoUrl: 'https://new',
      status: 'picked',
      note: 'взять хук',
      visual: 'разбор',
    })
  })

  it('ролик по прямой ссылке сразу попадает в отобранные', () => {
    const target = withRun(project(), [], ['https://www.instagram.com/reel/abc/'])
    mergeScrape(target, 'run', true, [reel()], [])
    expect(target.reels.abc.status).toBe('picked')
    expect(target.accounts.author.feedScanned).toBe(false)
  })

  it('один и тот же сбор не вливается дважды', () => {
    const target = withRun(project(), ['author'])
    mergeScrape(target, 'run', true, [reel()], [])
    mergeScrape(target, 'run', true, [reel(), reel({ shortcode: 'late' })], [])
    expect(Object.keys(target.reels)).toEqual(['abc'])
  })
})

describe('closeSession', () => {
  it('кладёт разобранное в файл и оставляет незаконченное', () => {
    const done = reel({ shortcode: 'done', status: 'picked', analyzedAt: '2026-01-12', speech: 'speech', transcript: 'Привет' })
    const waiting = reel({ shortcode: 'waiting', status: 'picked' })
    const undecided = reel({ shortcode: 'undecided', virality: 50 })
    const dropped = reel({ shortcode: 'dropped', status: 'dropped', virality: 50 })
    const target = project([done, waiting, undecided, dropped])

    const session = closeSession(target, pendingForSession(target))
    expect(session.shortcodes).toEqual(['done'])
    expect(session.markdown).toContain('ID: done')
    expect(session.markdown).toContain('Привет')
    expect(Object.keys(target.reels).sort()).toEqual(['undecided', 'waiting'])
    expect(pendingForSession(target)).toEqual([])
  })
})

describe('demoProject', () => {
  it('у каждого залетевшего ролика есть готовый разбор', () => {
    const viral: Reel[] = viralReels(demoProject())
    expect(viral).toHaveLength(5)
    for (const item of viral) expect(DEMO_ANALYSIS[item.shortcode]?.visual).toBeTruthy()
  })

  it('показывает все этапы: готовый файл, разобранный, ждущий и новые ролики', () => {
    const demo = demoProject()
    const viral = viralReels(demo)
    expect(demo.sessions).toHaveLength(1)
    expect(pendingForSession(demo)).toHaveLength(1)
    expect(viral.filter((r) => r.status === 'picked' && !r.analyzedAt)).toHaveLength(1)
    expect(viral.filter((r) => r.status === 'new')).toHaveLength(3)
  })
})

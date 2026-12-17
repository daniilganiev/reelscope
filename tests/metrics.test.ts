import { describe, expect, it } from 'vitest'
import { fitsDuration, isFresh, isViral, median, recalcAccount } from '@/lib/metrics'
import { DEFAULT_SETTINGS } from '@/lib/types'
import { reel } from './helpers'

describe('median', () => {
  it('считает чётное, нечётное и пустое', () => {
    expect(median([5, 1, 3])).toBe(3)
    expect(median([4, 1, 3, 2])).toBe(2.5)
    expect(median([])).toBe(0)
  })
})

describe('recalcAccount', () => {
  it('считает виральность и отрыв от медианы', () => {
    const reels = [100, 200, 300, 5000].map((views, i) => reel({ shortcode: `r${i}`, views }))
    const summary = recalcAccount('author', reels, { followers: 250 }, DEFAULT_SETTINGS)
    expect(summary.medianViews).toBe(250)
    expect(reels[3].virality).toBe(20)
    expect(reels[3].outlier).toBe(20)
    expect(summary.viralCount).toBe(1)
  })

  it('не берёт в медиану ролики без просмотров', () => {
    const reels = [reel({ views: 0 }), reel({ views: 100 }), reel({ views: 300 })]
    expect(recalcAccount('author', reels, {}, DEFAULT_SETTINGS).medianViews).toBe(200)
  })
})

describe('isViral', () => {
  it('при скрытых подписчиках смотрит на отрыв от медианы', () => {
    expect(isViral(reel({ virality: null, outlier: 3 }), DEFAULT_SETTINGS)).toBe(true)
    expect(isViral(reel({ virality: null, outlier: 2.9 }), DEFAULT_SETTINGS)).toBe(false)
  })

  it('у крупных авторов отрыв учитывается только с включённой настройкой', () => {
    const big = reel({ virality: 2, outlier: 8 })
    expect(isViral(big, DEFAULT_SETTINGS)).toBe(false)
    expect(isViral(big, { ...DEFAULT_SETTINGS, useOutlier: true })).toBe(true)
  })
})

describe('фильтры выборки', () => {
  it('старые ролики отсекает, а закреплённые оставляет', () => {
    const old = { createdAt: '2024-05-01T00:00:00.000Z' }
    expect(isFresh(reel(old), DEFAULT_SETTINGS)).toBe(false)
    expect(isFresh(reel({ ...old, pinned: true }), DEFAULT_SETTINGS)).toBe(true)
  })

  it('длинные ролики не проходят', () => {
    expect(fitsDuration(reel({ durationSec: 61 }), DEFAULT_SETTINGS)).toBe(false)
    expect(fitsDuration(reel({ durationSec: null }), DEFAULT_SETTINGS)).toBe(true)
  })
})

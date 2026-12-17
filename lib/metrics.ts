import type { Account, Project, Reel, Settings } from './types'

export function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

function round(value: number, digits = 1): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

// Старые публикации отдаются без просмотров — они портят и медиану, и средние.
function withViews(reels: Reel[]): Reel[] {
  return reels.filter((r) => r.views > 0)
}

export function engagementRate(reel: Reel): number | null {
  if (reel.views <= 0) return null
  return round(((reel.likes + reel.comments) / reel.views) * 100, 2)
}

/**
 * Пересчитывает метрики всех роликов аккаунта и собирает сводку.
 *
 * Виральность зависит от числа подписчиков, которое Instagram с сентября 2026
 * отдаёт не всегда. Отклонение от медианы аккаунта считается в любом случае и
 * показывает, выстрелил у автора один ролик или формат работает стабильно.
 */
export function recalcAccount(
  username: string,
  reels: Reel[],
  base: Partial<Account>,
  settings: Settings,
): Account {
  const followers = base.followers ?? null
  const counted = withViews(reels)
  const viewsList = counted.map((r) => r.views)
  const medianViews = median(viewsList)
  const avgViews = counted.length ? Math.round(viewsList.reduce((a, b) => a + b, 0) / counted.length) : 0

  for (const reel of reels) {
    reel.followers = followers
    reel.er = engagementRate(reel)
    reel.virality = followers && followers > 0 && reel.views > 0 ? round(reel.views / followers, 1) : null
    reel.outlier = medianViews > 0 && reel.views > 0 ? round(reel.views / medianViews, 2) : null
  }

  const viralities = reels.map((r) => r.virality).filter((v): v is number => v !== null)
  const outliers = reels.map((r) => r.outlier).filter((v): v is number => v !== null)
  const dates = reels.map((r) => r.createdAt).filter(Boolean).sort()

  return {
    username,
    followers,
    followersSource: base.followersSource ?? (followers ? 'apify' : 'none'),
    reelsCount: reels.length,
    medianViews,
    avgViews,
    maxVirality: viralities.length ? Math.max(...viralities) : null,
    maxOutlier: outliers.length ? Math.max(...outliers) : null,
    viralCount: reels.filter((r) => isViral(r, settings)).length,
    lastReelAt: dates.length ? dates[dates.length - 1] : null,
    isOwn: base.isOwn ?? false,
    feedScanned: base.feedScanned ?? false,
    scrapedAt: base.scrapedAt ?? new Date().toISOString(),
    error: base.error ?? '',
  }
}

/**
 * Основной порог — виральность. Отклонение от медианы подхватывает ролики
 * аккаунтов, у которых Instagram скрыл число подписчиков.
 */
export function isViral(reel: Reel, settings: Settings): boolean {
  const byOutlier = reel.outlier !== null && reel.outlier >= settings.outlierThreshold
  if (reel.virality === null) return byOutlier
  if (reel.virality >= settings.viralityThreshold) return true
  // У крупного аккаунта виральность занижена самим размером аудитории, и ролик
  // на миллионы просмотров может её не набрать.
  return settings.useOutlier && byOutlier
}

/**
 * Отсекает старьё. Закреплённые ролики аккаунт вынес наверх сам, и это почти
 * всегда его лучший результат, поэтому по умолчанию они проходят мимо даты.
 */
export function isFresh(reel: Reel, settings: Settings): boolean {
  if (!settings.sinceDate || !reel.createdAt) return true
  if (settings.keepPinned && reel.pinned) return true
  return reel.createdAt.slice(0, 10) >= settings.sinceDate
}

/** Длинные ролики — другой формат, в подборку референсов они не идут. */
export function fitsDuration(reel: Reel, settings: Settings): boolean {
  if (!settings.maxDurationSec || !reel.durationSec) return true
  return reel.durationSec <= settings.maxDurationSec
}

/** only — пересчитать только этих авторов: у остальных ролики могли быть уже удалены. */
export function recalcProject(project: Project, only?: Set<string>): Project {
  const byAccount = new Map<string, Reel[]>()
  for (const reel of Object.values(project.reels)) {
    if (only && !only.has(reel.account)) continue
    const list = byAccount.get(reel.account) ?? []
    list.push(reel)
    byAccount.set(reel.account, list)
  }

  for (const [username, reels] of byAccount) {
    const base = project.accounts[username] ?? {}
    project.accounts[username] = recalcAccount(username, reels, base, project.settings)
  }

  return project
}

export function viralReels(project: Project): Reel[] {
  return Object.values(project.reels)
    .filter((r) => isViral(r, project.settings) && isFresh(r, project.settings) && fitsDuration(r, project.settings))
    .sort(sortByImpact)
}

export function sortByImpact(a: Reel, b: Reel): number {
  const key = (r: Reel) => r.virality ?? r.outlier ?? 0
  const diff = key(b) - key(a)
  return diff !== 0 ? diff : b.views - a.views
}

import type { Project } from './types'

export type ParsedInput = {
  accounts: string[]
  /** Ссылки на отдельные ролики: их собираем помимо лент аккаунтов. */
  reels: string[]
}

const SERVICE_PATHS = ['p', 'reel', 'reels', 'explore', 'stories', 'tv', 's']

/** Принимает ники, @ники, ссылки на профили и ссылки на отдельные ролики. */
export function parseInput(input: string): ParsedInput {
  const accounts = new Set<string>()
  const reels = new Set<string>()

  for (const line of input.split(/[\n,;]+/)) {
    const raw = line.trim()
    if (!raw) continue

    const reel = raw.match(/instagram\.com\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/i)
    if (reel) {
      reels.add(`https://www.instagram.com/reel/${reel[1]}/`)
      continue
    }

    let name = raw
    const profile = raw.match(/instagram\.com\/([^/?#\s]+)/i)
    if (profile) name = profile[1]
    name = name.replace(/^@/, '').trim().toLowerCase()

    if (!name || SERVICE_PATHS.includes(name)) continue
    if (!/^[a-z0-9._]{1,30}$/.test(name)) continue

    accounts.add(name)
  }

  return { accounts: [...accounts], reels: [...reels] }
}

export function shortcodeOf(url: string): string {
  return url.match(/\/reel\/([A-Za-z0-9_-]+)/)?.[1] ?? ''
}

/**
 * Уже сканированные ленты второй раз не покупаем. Свои аккаунты собираем
 * всегда: по ним смотрим, что залетело у нас.
 */
export function alreadyCollected(project: Project, names: string[], own: boolean): string[] {
  return names.filter((name) => {
    const known = project.accounts[name]
    return known?.feedScanned && !known.isOwn && !own
  })
}

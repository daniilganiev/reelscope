import { KeyError } from './keys'
import type { Comment, Reel } from './types'

const API = 'https://api.apify.com/v2'

const REEL_ACTOR = 'apify~instagram-reel-scraper'
const PROFILE_ACTOR = 'apify~instagram-profile-scraper'

/** Ссылки на видео в CDN Instagram живут несколько часов — берём с запасом. */
export const LINK_TTL_MS = 2 * 60 * 60 * 1000

/** Тариф актора роликов на сентябрь 2026. Меняется — поправить здесь. */
export const REEL_PRICE_USD = 0.00261

/** Верхняя оценка: актор берёт за отданный ролик, у многих аккаунтов их меньше лимита. */
export function estimateCost(accounts: number, reelsPerAccount: number, reelUrls: number): number {
  return (accounts * reelsPerAccount + reelUrls) * REEL_PRICE_USD
}

/**
 * Комментарии берём отдельным сборщиком: лента отдаёт только 10 последних, а
 * там в основном смайлики. Этот отдаёт до сотен штук с лайками, работает на
 * бесплатном тарифе Apify и втрое дешевле официального. Сентябрь 2026.
 */
const COMMENTS_ACTOR = 'supreme_coder~instagram-comments-scraper'
const COMMENT_PRICE_USD = 0.001

export class ApifyError extends Error {}

export type ApifyBalance = { usedUsd: number; includedUsd: number; resetAt: string }

/** Сколько потрачено в текущем месяце и сколько даёт тариф — для расчёта перед анализом. */
export async function apifyBalance(token: string): Promise<ApifyBalance> {
  const [limits, me] = (await Promise.all([call(token, '/users/me/limits'), call(token, '/users/me')])) as [
    { data: { current: { monthlyUsageUsd: number }; monthlyUsageCycle: { endAt: string } } },
    { data: { plan: { monthlyUsageCreditsUsd: number } } },
  ]
  return {
    usedUsd: limits.data.current.monthlyUsageUsd,
    includedUsd: me.data.plan.monthlyUsageCreditsUsd,
    resetAt: limits.data.monthlyUsageCycle.endAt,
  }
}

async function call(token: string, pathname: string, init?: RequestInit): Promise<unknown> {
  if (!token) throw new KeyError('Нужен ключ Apify: впиши его на вкладке «Ключи»')
  const res = await fetch(`${API}${pathname}`, {
    ...init,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    cache: 'no-store',
  })

  if (res.status === 401) throw new KeyError('Apify не принял ключ: проверь его на вкладке «Ключи»')

  if (!res.ok) {
    const body = await res.text()
    throw new ApifyError(`Apify ответил ${res.status}: ${body.slice(0, 300)}`)
  }

  return res.json()
}

type RunInfo = { id: string; status: string; defaultDatasetId: string; statusMessage?: string }

export async function startRun(token: string, actor: string, input: unknown): Promise<RunInfo> {
  const json = (await call(token, `/acts/${actor}/runs`, {
    method: 'POST',
    body: JSON.stringify(input),
  })) as { data: RunInfo }
  return json.data
}

export async function runInfo(token: string, runId: string): Promise<RunInfo> {
  const json = (await call(token, `/actor-runs/${runId}`)) as { data: RunInfo }
  return json.data
}

export async function datasetItems(
  token: string,
  datasetId: string,
  offset = 0,
  limit = 1000,
): Promise<Record<string, unknown>[]> {
  const query = `format=json&offset=${offset}&limit=${limit}`
  return (await call(token, `/datasets/${datasetId}/items?${query}`)) as Record<string, unknown>[]
}

export function startReelRun(
  token: string,
  usernames: string[],
  reelUrls: string[],
  resultsLimit: number,
  newerThan: string,
) {
  const input: Record<string, unknown> = {
    // Актор принимает ники и прямые ссылки на ролики в одном поле.
    username: [...usernames, ...reelUrls],
    resultsLimit,
    skipPinnedPosts: false,
    skipTrialReels: true,
    includeSharesCount: false,
    // Транскрибацию актор считает отдельно и за деньги — её делает Groq бесплатно.
    includeTranscript: false,
    includeDownloadedVideo: false,
  }
  if (newerThan) input.onlyPostsNewerThan = newerThan
  return startRun(token, REEL_ACTOR, input)
}

export function startProfileRun(token: string, usernames: string[]) {
  return startRun(token, PROFILE_ACTOR, { usernames, includeAboutSection: false })
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function pickComments(raw: unknown): Comment[] {
  if (!Array.isArray(raw)) return []
  return raw
    .slice(0, 10)
    .map((item) => {
      const c = item as Record<string, unknown>
      return {
        author: str(c.ownerUsername) || str(c.owner_username),
        text: str(c.text),
        likes: num(c.likesCount ?? c.likes_count),
      }
    })
    .filter((c) => c.text)
}

/**
 * Ролик под чужой трек почти всегда без закадровой речи: распознаватель на нём
 * выдаёт слова песни. Название трека само по себе полезно — тренд часто и есть
 * причина залёта.
 */
function music(raw: Record<string, unknown>): { original: boolean; title: string } {
  const info = (raw.musicInfo ?? {}) as Record<string, unknown>
  const original = info.uses_original_audio !== false
  const song = str(info.song_name)
  const artist = str(info.artist_name)
  const title = original ? '' : [artist, song].filter(Boolean).join(' — ')
  return { original, title }
}

/** Приводит ответ актора к внутреннему формату. Имена полей у акторов расходятся. */
export function toReel(raw: Record<string, unknown>): Reel | null {
  const shortcode = str(raw.shortCode) || str(raw.shortcode) || str(raw.code)
  const account = (str(raw.ownerUsername) || str(raw.username) || str(raw.owner_username)).toLowerCase()
  if (!shortcode || !account) return null

  const now = new Date().toISOString()
  const views = num(raw.videoPlayCount) || num(raw.videoViewCount) || num(raw.playCount) || num(raw.views)

  return {
    shortcode,
    account,
    // Актор отдаёт ссылки вида /p/<код>/ — на телефоне такие открываются как
    // обычный пост, поэтому собираем ссылку на рилс сами.
    url: `https://www.instagram.com/reel/${shortcode}/`,
    caption: str(raw.caption),
    likes: num(raw.likesCount ?? raw.likes),
    comments: num(raw.commentsCount ?? raw.comments),
    views,
    shares: typeof raw.sharesCount === 'number' ? raw.sharesCount : null,
    durationSec: typeof raw.videoDuration === 'number' ? Math.round(raw.videoDuration * 10) / 10 : null,
    createdAt: str(raw.timestamp) || str(raw.createdAt),
    videoUrl: str(raw.videoUrl) || null,
    audioUrl: str(raw.audioUrl) || null,
    thumbnailUrl: str(raw.displayUrl) || str(raw.thumbnailUrl) || null,
    topComments: pickComments(raw.latestComments),
    commentsFetchedAt: null,
    pinned: raw.isPinned === true,
    originalAudio: music(raw).original,
    music: music(raw).title,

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

    firstSeenAt: now,
    updatedAt: now,
  }
}

/** Верхняя оценка: у многих роликов комментариев меньше лимита. */
export function estimateCommentsCost(reels: { comments: number }[], perReel: number): number {
  return reels.reduce((sum, r) => sum + Math.min(r.comments || perReel, perReel), 0) * COMMENT_PRICE_USD
}

/**
 * Смайлики, отметки друзей и чужие языки ничего не говорят о зрителе, а платим
 * за них так же. Оставляем комментарии хотя бы из двух слов с кириллицей.
 */
export function isUsefulComment(text: string): boolean {
  const words = text.replace(/@\S+/g, '').match(/\p{L}{2,}/gu) ?? []
  return words.length >= 2 && /[а-яё]/i.test(text)
}

/**
 * Один ролик за запуск: пока сборщик работает, фронт ждёт, как и при разборе
 * видеоряда. Самые залайканные наверху — по ним видно, что зацепило зрителей.
 *
 * Синхронный вызов Apify на долгих запусках отваливается с 502, хотя сам
 * запуск идёт и деньги списываются. Поэтому запускаем и опрашиваем статус.
 */
export async function fetchTopComments(token: string, url: string, limit: number): Promise<Comment[]> {
  let run = await startRun(token, COMMENTS_ACTOR, { urls: [url], limitPerSource: limit, scrapeReplies: false })
  const deadline = Date.now() + 240_000
  while (!['SUCCEEDED', 'FAILED', 'ABORTED', 'TIMED-OUT'].includes(run.status)) {
    if (Date.now() > deadline) throw new ApifyError('Комментарии собираются слишком долго — повтори позже')
    await new Promise((resolve) => setTimeout(resolve, 3000))
    run = await runInfo(token, run.id)
  }
  if (run.status !== 'SUCCEEDED') throw new ApifyError(`Сбор комментариев завершился со статусом ${run.status}`)

  const items = await datasetItems(token, run.defaultDatasetId)
  return items
    .map((c) => ({ author: str(c.ownerUsername), text: str(c.text).trim(), likes: num(c.likesCount) }))
    .filter((c) => isUsefulComment(c.text))
    .sort((a, b) => b.likes - a.likes)
}

export type ProfileInfo = {
  username: string
  followers: number | null
  error: string
}

export function toProfile(raw: Record<string, unknown>): ProfileInfo | null {
  const username = str(raw.username).toLowerCase()
  if (!username) return null

  return {
    username,
    followers: typeof raw.followersCount === 'number' ? raw.followersCount : null,
    error: str(raw.error),
  }
}

import type { Analysis } from '@/app/api/analyze/route'
import type { Balances } from '@/app/api/balance/route'
import { parseInput, shortcodeOf } from './accounts'
import { LINK_TTL_MS, estimateCommentsCost, estimateCost, type ProfileInfo } from './apify'
import { DEMO_ANALYSIS } from './demo'
import { closeSession, pendingForSession } from './export-md'
import { keyHeaders, loadKeys } from './keys'
import { reelCost, videoModels } from './models'
import { applyPatch, mergeScrape, type Patch } from './mutations'
import { loadDb, pickProject, updateDb } from './storage'
import type { Database, Reel, RunLog } from './types'

async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: { ...keyHeaders(loadKeys()), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((json as { error?: string }).error || `Ошибка ${res.status}`)
  return json as T
}

export const fetchDb = loadDb

export function patchDb(patch: Patch): Promise<Database> {
  return updateDb((db) => {
    applyPatch(db, patch)
    return db
  })
}

/** runId пустой, если собирать нечего: все профили уже сканировали. */
export async function startScrape(
  projectId: string,
  input: string,
  own: boolean,
): Promise<{ runId: string | null; skipped: string[]; skippedReels: number }> {
  const { accounts, reels } = parseInput(input)
  if (!accounts.length && !reels.length) throw new Error('Не разобрал ни одного ника или ссылки')

  const project = pickProject(await loadDb(), projectId)
  // Уже сканированные ленты второй раз не покупаем. Свои аккаунты собираем
  // всегда: по ним смотрим, что залетело у нас.
  const skipped = accounts.filter((name) => {
    const known = project.accounts[name]
    return known?.feedScanned && !known.isOwn && !own
  })
  const fresh = accounts.filter((name) => !skipped.includes(name))
  // Ролик, который уже ушёл в файл, второй раз не разбираем.
  const exported = new Set(project.sessions.flatMap((s) => s.shortcodes))
  const freshReels = reels.filter((url) => !exported.has(shortcodeOf(url)))
  const skippedReels = reels.length - freshReels.length
  if (!fresh.length && !freshReels.length) return { runId: null, skipped, skippedReels }

  const { runIds } = await api<{ runIds: string[] }>('/api/scrape', {
    targets: [...fresh, ...freshReels],
    limit: project.settings.reelsPerAccount,
    sinceDate: project.settings.sinceDate,
  })

  await updateDb((db) => {
    const target = pickProject(db, projectId)
    target.runs.unshift({
      id: runIds[0],
      startedAt: new Date().toISOString(),
      finishedAt: null,
      accounts: fresh,
      reelUrls: freshReels,
      own,
      reelsAdded: 0,
      reelsUpdated: 0,
      errors: [],
      state: 'running',
      apifyRunIds: runIds,
      message: 'Apify собирает данные',
    })
    target.runs = target.runs.slice(0, 30)
  })
  return { runId: runIds[0], skipped, skippedReels }
}

async function allPages<T>(dataset: string, kind: 'reels' | 'profiles'): Promise<T[]> {
  const result: T[] = []
  let offset: number | null = 0
  while (offset !== null) {
    const page: { items: T[]; next: number | null } = await api(
      `/api/scrape?dataset=${dataset}&kind=${kind}&offset=${offset}`,
    )
    result.push(...page.items)
    offset = page.next
  }
  return result
}

export async function checkScrape(projectId: string, runId: string): Promise<RunLog> {
  const log = pickProject(await loadDb(), projectId).runs.find((r) => r.id === runId)
  if (!log) throw new Error('Запуск не найден')
  if (log.state !== 'running') return log

  const status = await api<{ finished: boolean; runs: { status: string; dataset: string }[] }>(
    `/api/scrape?runs=${log.apifyRunIds.join(',')}`,
  )
  if (!status.finished) return { ...log, message: 'Apify собирает ролики, обычно это пара минут' }

  const [reelRun, profileRun] = status.runs
  const succeeded = reelRun.status === 'SUCCEEDED'
  const reels = succeeded ? await allPages<Reel>(reelRun.dataset, 'reels') : []
  const profiles =
    profileRun?.status === 'SUCCEEDED' ? await allPages<ProfileInfo>(profileRun.dataset, 'profiles') : []
  return updateDb((db) => mergeScrape(pickProject(db, projectId), runId, succeeded, reels, profiles))
}

/** Для шагов, которым нужно дождаться сбора, а не следить за ним по таймеру. */
export async function waitForScrape(projectId: string, runId: string): Promise<void> {
  for (;;) {
    const run = await checkScrape(projectId, runId)
    if (run.state === 'failed') throw new Error(run.message)
    if (run.state === 'done') return
    await new Promise((resolve) => setTimeout(resolve, 5000))
  }
}

async function demoAnalysis(shortcode: string): Promise<Analysis> {
  await new Promise((resolve) => setTimeout(resolve, 1200))
  const ready = DEMO_ANALYSIS[shortcode]
  if (ready) return { ...ready, warning: '' }
  return {
    transcript: '',
    speech: 'unknown',
    visual: '',
    comments: null,
    warning: 'В демо готовые разборы есть только у залетевших роликов',
  }
}

/** Разбирает ролик и сохраняет результат. Возвращает предупреждение, если что-то не вышло. */
export async function analyzeReel(projectId: string, shortcode: string): Promise<string> {
  const project = pickProject(await loadDb(), projectId)
  const reel = project.reels[shortcode]
  if (!reel) throw new Error('Ролик не найден в базе')

  const analysis = project.demo
    ? await demoAnalysis(shortcode)
    : await api<Analysis>('/api/analyze', {
        reel: {
          shortcode,
          videoUrl: reel.videoUrl,
          audioUrl: reel.audioUrl,
          durationSec: reel.durationSec,
          originalAudio: reel.originalAudio,
          comments: reel.comments,
        },
        commentsPerReel: project.settings.commentsPerReel,
        minWordsForSpeech: project.settings.minWordsForSpeech,
      })

  await updateDb((db) => {
    const target = pickProject(db, projectId).reels[shortcode]
    if (!target) return
    const now = new Date().toISOString()
    target.transcript = analysis.transcript
    target.speech = analysis.speech
    target.visual = analysis.visual
    if (analysis.comments) {
      target.topComments = analysis.comments
      target.commentsFetchedAt = now
    }
    target.analyzedAt = now
  })
  return analysis.warning
}

/** Примерно столько уходит на ролик: речь, видеоряд и комментарии по очереди. */
const SECONDS_PER_REEL = 30

export type Estimate = {
  demo: boolean
  reels: number
  minutes: number
  staleReels: number
  links: number
  comments: number
  vision: number
  modelName: string
  balances: Balances | null
}

export function fetchBalances(): Promise<Balances> {
  return api<Balances>('/api/balance')
}

/** Ссылки на видео в CDN Instagram живут часы: у этих роликов их пора обновить. */
export function staleReels(reels: Reel[]): Reel[] {
  return reels.filter((r) => Date.now() - new Date(r.updatedAt).getTime() > LINK_TTL_MS)
}

/** Расчёт перед анализом. Балансы — по возможности: без них расчёт всё равно полезен. */
export async function fetchEstimate(projectId: string): Promise<Estimate> {
  const project = pickProject(await loadDb(), projectId)
  const demo = Boolean(project.demo)
  const targets = Object.values(project.reels).filter((r) => r.status === 'picked' && !r.analyzedAt)
  const stale = demo ? [] : staleReels(targets)

  const [models, balances] = await Promise.all([videoModels(), demo ? null : fetchBalances().catch(() => null)])
  const chosen = loadKeys().model
  const model = models.find((m) => m.id === chosen)

  return {
    demo,
    reels: targets.length,
    minutes: Math.max(1, Math.round((targets.length * SECONDS_PER_REEL) / 60)),
    staleReels: stale.length,
    links: estimateCost(0, 0, stale.length),
    comments: estimateCommentsCost(targets, project.settings.commentsPerReel),
    vision: model ? targets.reduce((sum, r) => sum + reelCost(model, r.durationSec || 30), 0) : 0,
    modelName: model?.name ?? chosen,
    balances,
  }
}

/** Собирает всё разобранное с прошлого скачивания в файл. */
export function createSession(projectId: string): Promise<string> {
  return updateDb((db) => {
    const project = pickProject(db, projectId)
    const shortcodes = pendingForSession(project)
    if (!shortcodes.length) throw new Error('Новых разобранных роликов нет')
    return closeSession(project, shortcodes).id
  })
}

/** Без sessionId — все сессии проекта одним файлом. */
export async function downloadSession(projectId: string, sessionId?: string): Promise<void> {
  const project = pickProject(await loadDb(), projectId)
  const sessions = sessionId ? project.sessions.filter((s) => s.id === sessionId) : project.sessions
  if (!sessions.length) return

  const slug = project.name.toLowerCase().replace(/[^a-zа-яё0-9]+/gi, '-').replace(/^-|-$/g, '') || 'reels'
  const date = sessions[sessions.length - 1].createdAt.slice(0, 10)
  const url = URL.createObjectURL(
    new Blob([sessions.map((s) => s.markdown ?? '').join('\n\n---\n\n')], { type: 'text/markdown;charset=utf-8' }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download = `${slug}-${sessionId ? '' : 'все-сессии-'}${date}.md`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function formatNumber(value: number | null): string {
  if (value === null) return '—'
  return value.toLocaleString('ru-RU').replace(/\s/g, ' ')
}

export function formatDate(iso: string): string {
  if (!iso) return '—'
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('ru-RU')
}

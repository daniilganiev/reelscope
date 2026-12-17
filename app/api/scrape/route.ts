import { NextResponse } from 'next/server'
import { parseInput } from '@/lib/accounts'
import { datasetItems, runInfo, startProfileRun, startReelRun, toProfile, toReel } from '@/lib/apify'
import { KeyError, readKeys } from '@/lib/keys'

export const maxDuration = 60

/** Ответ функции на Vercel ограничен 4,5 МБ, поэтому большой сбор отдаём страницами. */
const PAGE_SIZE = 200
const FINISHED = ['SUCCEEDED', 'FAILED', 'ABORTED', 'TIMED-OUT']
const APIFY_ID = /^[A-Za-z0-9]{1,40}$/

function fail(error: unknown, status = 400) {
  const message = error instanceof Error ? error.message : String(error)
  return NextResponse.json({ error: message }, { status: error instanceof KeyError ? 401 : status })
}

/** Запускает сбор в Apify на ключе посетителя. */
export async function POST(request: Request) {
  const body = (await request.json()) as { targets?: string[]; limit?: number; sinceDate?: string }
  const { accounts, reels } = parseInput((body.targets ?? []).join('\n'))
  if (!accounts.length && !reels.length) return fail('Не разобрал ни одного ника или ссылки')
  if (accounts.length > 30) return fail('За раз не больше 30 аккаунтов')

  const { apify } = readKeys(request)
  const limit = Math.min(200, Math.max(1, Math.round(Number(body.limit)) || 35))
  const since = body.sinceDate && /^\d{4}-\d{2}-\d{2}$/.test(body.sinceDate) ? body.sinceDate : ''

  try {
    const reelRun = await startReelRun(apify, accounts, reels, limit, since)
    // При одиночной ссылке на ролик автор заранее неизвестен — профиль не тянем.
    const profileRun = accounts.length ? await startProfileRun(apify, accounts) : null
    return NextResponse.json({ runIds: profileRun ? [reelRun.id, profileRun.id] : [reelRun.id] })
  } catch (error) {
    return fail(error, 502)
  }
}

/** Без dataset — статус запусков, с ним — очередная страница собранного. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const { apify } = readKeys(request)

  try {
    const dataset = params.get('dataset')
    if (dataset) {
      if (!APIFY_ID.test(dataset)) return fail('Неверный номер набора данных')
      const offset = Math.max(0, Math.floor(Number(params.get('offset'))) || 0)
      const raw = await datasetItems(apify, dataset, offset, PAGE_SIZE)
      const convert: (item: Record<string, unknown>) => unknown = params.get('kind') === 'profiles' ? toProfile : toReel
      const items = raw.map(convert).filter(Boolean)
      return NextResponse.json({ items, next: raw.length === PAGE_SIZE ? offset + PAGE_SIZE : null })
    }

    const ids = (params.get('runs') || '').split(',').filter(Boolean)
    if (!ids.length || ids.length > 2 || !ids.every((id) => APIFY_ID.test(id))) return fail('Неверный номер запуска')

    const infos = await Promise.all(ids.map((id) => runInfo(apify, id)))
    return NextResponse.json({
      finished: infos.every((info) => FINISHED.includes(info.status)),
      runs: infos.map((info) => ({ status: info.status, dataset: info.defaultDatasetId })),
    })
  } catch (error) {
    return fail(error, 502)
  }
}

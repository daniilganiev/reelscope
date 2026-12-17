import { KeyError } from './keys'
import { toBase64 } from './media'

const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions'

/** Если выбранная модель перегружена или пропала из каталога, пробуем бесплатные. */
const FREE_FALLBACKS = ['google/gemma-4-31b-it:free', 'google/gemma-4-26b-a4b-it:free']

export type OpenRouterAccess = { key: string; model: string }

const RETRY_PAUSE_MS = 20_000
/** Обычно ответ приходит за 5–15 секунд; зависший запрос не должен держать очередь. */
const REQUEST_TIMEOUT_MS = 90_000

export class OpenRouterError extends Error {}

/** Ошибка, на которой стоит попробовать следующую модель, а не сдаваться. */
class SkipModel extends Error {}

type Content =
  | { type: 'text'; text: string }
  | { type: 'video_url'; video_url: { url: string } }

async function askModel(model: string, content: Content[], apiKey: string): Promise<string> {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content }],
      // Рассуждающие модели тратят лимит и на размышления: при тесном потолке
      // ответ обрывается. Платим только за сгенерированное, поэтому потолок щедрый.
      max_tokens: 16000,
      temperature: 0.2,
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  }).catch((error) => {
    if (error instanceof Error && error.name === 'TimeoutError') throw new SkipModel(`${model}: не ответила за ${REQUEST_TIMEOUT_MS / 1000} с`)
    throw error
  })

  if (res.status === 401) throw new KeyError('OpenRouter не принял ключ: проверь его на вкладке «Ключи»')
  if (res.status === 402) {
    throw new KeyError(
      'OpenRouter просит пополнить баланс для разбора видео. Пополни на openrouter.ai/settings/credits',
    )
  }
  // 404 — модель убрали из каталога, 429 — перегружена, 5xx — сбой у провайдера.
  if (res.status === 404 || res.status === 429 || res.status >= 500) {
    throw new SkipModel(`${model}: ${res.status}`)
  }
  if (!res.ok) {
    throw new OpenRouterError(`OpenRouter ответил ${res.status}: ${(await res.text()).slice(0, 300)}`)
  }

  const json = (await res.json()) as { choices?: { message?: { content?: string } }[] }
  const text = json.choices?.[0]?.message?.content?.trim() || ''
  if (!text) throw new SkipModel(`${model}: пустой ответ`)
  return text
}

async function ask(access: OpenRouterAccess, content: Content[]): Promise<string> {
  const models = [...new Set([access.model, ...FREE_FALLBACKS])]
  const failures: string[] = []
  // Второй круг после паузы: перегрузка у бесплатных моделей обычно проходит за
  // десятки секунд.
  for (const round of [0, 1]) {
    if (round) await new Promise((resolve) => setTimeout(resolve, RETRY_PAUSE_MS))
    for (const model of models) {
      try {
        return await askModel(model, content, access.key)
      } catch (error) {
        if (!(error instanceof SkipModel)) throw error
        failures.push(error.message)
      }
    }
  }

  throw new OpenRouterError(`Ни одна модель OpenRouter не ответила (${failures.join('; ')}) — повтори позже`)
}

/** Ключ проверяем отдельно: баланс OpenRouter показывает не каждому рабочему ключу. */
export async function openrouterBalance(key: string): Promise<number | null> {
  const headers = { authorization: `Bearer ${key}` }
  const check = await fetch('https://openrouter.ai/api/v1/key', { headers, cache: 'no-store' })
  if (check.status === 401) throw new KeyError('OpenRouter не принял ключ')
  if (!check.ok) throw new OpenRouterError(`OpenRouter ответил ${check.status}`)

  const res = await fetch('https://openrouter.ai/api/v1/credits', { headers, cache: 'no-store' })
  if (!res.ok) return null
  const json = (await res.json()) as { data: { total_credits: number; total_usage: number } }
  return json.data.total_credits - json.data.total_usage
}

export function describeVideo(access: OpenRouterAccess, video: Uint8Array, prompt: string): Promise<string> {
  return ask(access, [
    { type: 'video_url', video_url: { url: `data:video/mp4;base64,${toBase64(video)}` } },
    { type: 'text', text: prompt },
  ])
}

export function askText(access: OpenRouterAccess, prompt: string): Promise<string> {
  return ask(access, [{ type: 'text', text: prompt }])
}

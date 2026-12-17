import { DEFAULT_MODEL } from './keys'

export type VideoModel = {
  id: string
  name: string
  /** Доллары за токен. */
  prompt: number
  completion: number
}

const FALLBACK: VideoModel = {
  id: DEFAULT_MODEL,
  name: 'Google: Gemini 2.5 Flash Lite',
  prompt: 0.0000001,
  completion: 0.0000004,
}

type RawModel = {
  id: string
  name: string
  architecture?: { input_modalities?: string[]; output_modalities?: string[] }
  pricing?: { prompt?: string; completion?: string }
}

let cache: Promise<VideoModel[]> | null = null

async function loadCatalog(): Promise<VideoModel[]> {
  const res = await fetch('https://openrouter.ai/api/v1/models')
  if (!res.ok) throw new Error(`OpenRouter ответил ${res.status}`)
  const { data } = (await res.json()) as { data: RawModel[] }
  const models = data
    .filter(
      (m) =>
        m.architecture?.input_modalities?.includes('video') &&
        m.architecture.output_modalities?.join() === 'text' &&
        // Псевдонимы «~…-latest» меняют модель без спроса, :batch отвечает часами.
        !m.id.startsWith('~') &&
        !m.id.endsWith(':batch'),
    )
    .map((m) => ({
      id: m.id,
      name: m.name,
      prompt: Number(m.pricing?.prompt ?? 0),
      completion: Number(m.pricing?.completion ?? 0),
    }))
    // Отрицательная цена у роутеров: какая модель ответит, заранее неизвестно.
    .filter((m) => m.prompt >= 0 && m.completion >= 0)
  if (!models.some((m) => m.id === FALLBACK.id)) models.push(FALLBACK)
  return models.sort((a, b) => reelCost(a, 30) - reelCost(b, 30))
}

/** Каталог OpenRouter открыт без ключа. Берём модели, которые смотрят видео и отвечают текстом. */
export function videoModels(): Promise<VideoModel[]> {
  cache ??= loadCatalog().catch(() => {
    cache = null
    return [FALLBACK]
  })
  return cache
}

/** Около 300 токенов на секунду видео и до тысячи токенов ответа. */
export function reelCost(model: VideoModel, seconds: number): number {
  return model.prompt * 300 * seconds + model.completion * 1000
}

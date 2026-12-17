import { KeyError } from './keys'

const ENDPOINT = 'https://api.groq.com/openai/v1/audio/transcriptions'
const MODEL = 'whisper-large-v3-turbo'

export class GroqError extends Error {}

export type Transcription = {
  text: string
  language: string
  duration: number
}

/** Whisper на стороне Groq принимает mp4 целиком, поэтому звук отдельно вытаскивать не нужно. */
export async function transcribe(key: string, video: Uint8Array, shortcode: string): Promise<Transcription> {
  const form = new FormData()
  form.append('file', new Blob([video as unknown as BlobPart], { type: 'video/mp4' }), `${shortcode}.mp4`)
  form.append('model', MODEL)
  form.append('response_format', 'verbose_json')
  form.append('temperature', '0')

  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}` },
    body: form,
    cache: 'no-store',
  })

  if (res.status === 401) throw new KeyError('Groq не принял ключ: проверь его на вкладке «Ключи»')
  if (res.status === 429) {
    throw new GroqError('Groq упёрся в дневной лимит — попробуй позже')
  }
  if (!res.ok) {
    throw new GroqError(`Groq ответил ${res.status}: ${(await res.text()).slice(0, 300)}`)
  }

  const json = (await res.json()) as { text?: string; language?: string; duration?: number }
  return {
    text: (json.text || '').trim(),
    language: json.language || '',
    duration: json.duration || 0,
  }
}

/** Музыка и шум дают Whisper короткие обрывки — речью это считать нельзя. */
export function looksLikeSpeech(text: string, minWords: number): boolean {
  const words = text.split(/\s+/).filter((w) => /\p{L}/u.test(w))
  return words.length >= minWords
}

export async function checkGroq(key: string): Promise<null> {
  const res = await fetch('https://api.groq.com/openai/v1/models', {
    headers: { authorization: `Bearer ${key}` },
    cache: 'no-store',
  })
  if (res.status === 401) throw new KeyError('Groq не принял ключ')
  if (!res.ok) throw new GroqError(`Groq ответил ${res.status}`)
  return null
}

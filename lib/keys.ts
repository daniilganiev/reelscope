/** Ключи посетителя. Лежат только в его браузере, на сервер уходят заголовками вместе с запросом. */
export type Keys = {
  apify: string
  groq: string
  openrouter: string
  /** Модель OpenRouter, которой разбираем видеоряд. */
  model: string
}

export const DEFAULT_MODEL = 'google/gemini-2.5-flash-lite'
export const EMPTY_KEYS: Keys = { apify: '', groq: '', openrouter: '', model: DEFAULT_MODEL }

const STORAGE = 'reelscope-keys'

export function loadKeys(): Keys {
  try {
    return { ...EMPTY_KEYS, ...(JSON.parse(localStorage.getItem(STORAGE) || '{}') as Partial<Keys>) }
  } catch {
    return EMPTY_KEYS
  }
}

export function saveKeys(keys: Keys): void {
  localStorage.setItem(STORAGE, JSON.stringify(keys))
}

export function clearKeys(): void {
  localStorage.removeItem(STORAGE)
}

/** Ключ уходит в заголовок запроса, а туда нельзя ни пробелы, ни кириллицу. */
export function isValidKey(value: string): boolean {
  return /^[\x21-\x7e]*$/.test(value)
}

export function keyHeaders(keys: Keys): Record<string, string> {
  return {
    'x-apify-key': keys.apify,
    'x-groq-key': keys.groq,
    'x-openrouter-key': keys.openrouter,
    'x-openrouter-model': keys.model,
  }
}

export function readKeys(request: Request): Keys {
  const get = (name: string) => request.headers.get(name)?.trim() || ''
  return {
    apify: get('x-apify-key'),
    groq: get('x-groq-key'),
    openrouter: get('x-openrouter-key'),
    model: get('x-openrouter-model') || DEFAULT_MODEL,
  }
}

/** Сервис не принял ключ или на счету пусто: продолжать разбор бессмысленно. */
export class KeyError extends Error {}

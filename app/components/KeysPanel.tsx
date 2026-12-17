'use client'

import { useEffect, useState } from 'react'
import type { Balances } from '@/app/api/balance/route'
import { fetchBalances } from '@/lib/client'
import { EMPTY_KEYS, clearKeys, isValidKey, loadKeys, saveKeys, type Keys } from '@/lib/keys'
import { reelCost, videoModels, type VideoModel } from '@/lib/models'

const FIELDS = [
  {
    id: 'apify',
    title: 'Apify',
    purpose: 'Собирает ролики, подписчиков и комментарии. Обязателен.',
    link: 'https://console.apify.com/settings/integrations',
  },
  {
    id: 'openrouter',
    title: 'OpenRouter',
    purpose: 'Нейросеть смотрит видео и описывает хук, структуру и монтаж. Обязателен.',
    link: 'https://openrouter.ai/settings/keys',
  },
  {
    id: 'groq',
    title: 'Groq',
    purpose: 'Расшифровывает речь. Можно пропустить, тогда файл будет без расшифровок.',
    link: 'https://console.groq.com/keys',
  },
] as const

function price(model: VideoModel): string {
  const cost = reelCost(model, 30)
  if (cost === 0) return 'бесплатно'
  return `$${cost.toFixed(cost < 0.01 ? 4 : 2).replace('.', ',')} за ролик`
}

function verdict(id: 'apify' | 'groq' | 'openrouter', result: Balances): { ok: boolean; text: string } | null {
  const check = result[id]
  if (!check) return null
  if (!check.ok) return { ok: false, text: check.error.split(':')[0] }
  if (id === 'apify' && result.apify?.ok) {
    const { includedUsd, usedUsd } = result.apify.value
    return { ok: true, text: `Работает, осталось $${(includedUsd - usedUsd).toFixed(2).replace('.', ',')} в этом месяце` }
  }
  if (id === 'openrouter' && result.openrouter?.ok && result.openrouter.value !== null) {
    return { ok: true, text: `Работает, на балансе $${result.openrouter.value.toFixed(2).replace('.', ',')}` }
  }
  return { ok: true, text: 'Работает' }
}

export function KeysPanel() {
  const [keys, setKeys] = useState<Keys>(EMPTY_KEYS)
  const [models, setModels] = useState<VideoModel[]>([])
  const [checking, setChecking] = useState(false)
  const [result, setResult] = useState<Balances | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    setKeys(loadKeys())
    videoModels().then(setModels)
  }, [])

  function change(patch: Partial<Keys>) {
    const next = { ...keys, ...patch }
    setKeys(next)
    setResult(null)
    setError('')
    if ([next.apify, next.groq, next.openrouter].every(isValidKey)) saveKeys(next)
    else setError('В ключе лишние символы: скопируй его целиком, без пробелов и русских букв. Пока не сохранён.')
  }

  async function verify() {
    setChecking(true)
    setError('')
    try {
      setResult(await fetchBalances())
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setChecking(false)
    }
  }

  const hasAny = Boolean(keys.apify || keys.groq || keys.openrouter)

  return (
    <section className="mt-4 rounded-3xl bg-panel p-5">
      <h2 className="font-display text-lg font-bold">Свои ключи</h2>
      <p className="mt-1 text-sm text-muted">
        Нужны, чтобы собирать и разбирать настоящие ролики. Демо работает и без них. Ключи хранятся только в этом
        браузере. Во время сбора и анализа они проходят через сервер сайта к самим сервисам, но нигде не сохраняются.
      </p>

      <div className="mt-5 space-y-5">
        {FIELDS.map(({ id, title, purpose, link }) => {
          const state = result ? verdict(id, result) : null
          return (
            <div key={id} className="text-sm">
              <div className="flex flex-wrap items-baseline gap-x-3">
                <label htmlFor={`key-${id}`} className="font-semibold">
                  {title}
                </label>
                <a href={link} target="_blank" rel="noreferrer" className="font-semibold text-accent hover:underline">
                  Где взять ключ
                </a>
              </div>
              <span className="block text-muted">{purpose}</span>
              <input
                id={`key-${id}`}
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={keys[id]}
                onChange={(event) => change({ [id]: event.target.value.trim() })}
                className="mt-1 w-full"
              />
              {state ? (
                <span className={`mt-1 block font-semibold ${state.ok ? 'text-text' : 'text-warn'}`}>
                  {state.ok ? '✓ ' : ''}
                  {state.text}
                </span>
              ) : null}
            </div>
          )
        })}

        <label className="block text-sm">
          <span className="font-semibold">Модель для разбора видео</span>
          <span className="block text-muted">
            Список из каталога OpenRouter, сначала дешёвые. Цена примерная, за ролик в 30 секунд.
          </span>
          <select
            value={keys.model}
            onChange={(event) => change({ model: event.target.value })}
            className="mt-1 w-full"
          >
            {models.some((m) => m.id === keys.model) ? null : <option value={keys.model}>{keys.model}</option>}
            {models.map((model) => (
              <option key={model.id} value={model.id}>
                {model.name}, {price(model)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error ? <p className="mt-4 rounded-2xl bg-accent-soft p-3 text-sm font-semibold text-warn">{error}</p> : null}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          onClick={verify}
          disabled={!hasAny || checking || Boolean(error)}
          className="pop rounded-full bg-accent px-5 py-2.5 text-sm font-bold text-panel"
        >
          {checking ? 'Проверяю…' : 'Проверить ключи'}
        </button>
        {hasAny ? (
          <button
            onClick={() => {
              clearKeys()
              setKeys(EMPTY_KEYS)
              setResult(null)
              setError('')
            }}
            className="rounded-full px-3 py-1 text-sm text-muted hover:bg-accent-soft hover:text-warn"
          >
            Удалить ключи из браузера
          </button>
        ) : null}
      </div>
    </section>
  )
}

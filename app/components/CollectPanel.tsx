import { alreadyCollected, parseInput } from '@/lib/accounts'
import { estimateCost } from '@/lib/apify'
import { formatDay, usd } from '@/lib/format'
import type { Project } from '@/lib/types'

type Props = {
  project: Project
  input: string
  own: boolean
  running: boolean
  message: string
  /** Профили, пропущенные в последнем сборе как уже сканированные. */
  skipped: string[]
  onInput: (value: string) => void
  onOwn: (value: boolean) => void
  onCollect: () => void
  /** Не передан — сворачивать нельзя: сбор сейчас единственное, что можно сделать. */
  onCollapse?: () => void
}

export function CollectPanel({
  project,
  input,
  own,
  running,
  message,
  skipped,
  onInput,
  onOwn,
  onCollect,
  onCollapse,
}: Props) {
  const parsed = parseInput(input)
  const tooMany = parsed.accounts.length > 30
  const known = alreadyCollected(project, parsed.accounts, own)
  const fresh = parsed.accounts.filter((name) => !known.includes(name))
  const cost = estimateCost(fresh.length, project.settings.reelsPerAccount, parsed.reels.length)

  return (
    <section className="mt-4 rounded-3xl bg-panel p-5">
      <div className="flex items-start gap-3">
        <h2 className="font-display text-lg font-bold">Добавить авторов</h2>
        {onCollapse ? (
          <button
            onClick={onCollapse}
            className="ml-auto rounded-full px-3 py-1 text-sm font-semibold text-muted hover:bg-panel-soft"
          >
            Свернуть
          </button>
        ) : null}
      </div>
      <p className="mt-1 text-sm text-muted">
        Ссылки на профили, по одному в строке, до 30 за раз: соберу по {project.settings.reelsPerAccount}{' '}
        роликов с {formatDay(project.settings.sinceDate)} и покажу залетевшие. Ссылка на отдельный ролик — возьму
        только его и сразу положу в «Отобранные».
      </p>
      <textarea
        value={input}
        onChange={(event) => onInput(event.target.value)}
        rows={4}
        placeholder={'https://www.instagram.com/username/\nhttps://www.instagram.com/reel/…'}
        className={`mt-3 w-full text-sm ${tooMany ? 'border-warn' : ''}`}
      />
      {tooMany ? (
        <p className="mt-2 rounded-2xl bg-accent-soft p-3 text-sm font-semibold text-warn">
          Профилей {parsed.accounts.length}, а за раз можно не больше 30. Убери {parsed.accounts.length - 30}{' '}
          и собери их следующим заходом.
        </p>
      ) : null}
      {known.length ? (
        <p className="mt-2 rounded-2xl bg-sun/40 p-3 text-sm">
          Уже в базе, собирать не буду: {known.map((n) => `@${n}`).join(', ')}.
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          onClick={onCollect}
          disabled={running || tooMany || !(fresh.length || parsed.reels.length)}
          className="pop rounded-full bg-accent px-5 py-2.5 text-sm font-bold text-panel"
        >
          {running ? 'Собираю…' : 'Собрать ролики'}
        </button>
        {fresh.length || parsed.reels.length ? (
          <span
            className="text-sm text-muted"
            title="Верхняя оценка по тарифу Apify: у многих авторов роликов за период меньше лимита"
          >
            {fresh.length ? `${fresh.length} проф.` : ''}
            {fresh.length && parsed.reels.length ? ' + ' : ''}
            {parsed.reels.length ? `${parsed.reels.length} рол.` : ''}, {usd(cost)} на Apify
          </span>
        ) : null}
        <label
          className="flex items-center gap-2 text-sm text-muted"
          title="Свои аккаунты собираются для сравнения: какие наши ролики залетают"
        >
          <input
            type="checkbox"
            checked={own}
            onChange={(event) => onOwn(event.target.checked)}
            className="h-4 w-4"
          />
          это наши аккаунты
        </label>
        {message ? <span className="text-sm font-semibold">{message}</span> : null}
      </div>
      {skipped.length && !known.length ? (
        <p className="mt-3 rounded-2xl bg-sun/40 p-3 text-sm">
          Не собирал, эти профили уже сканировали: {skipped.map((n) => `@${n}`).join(', ')}.
        </p>
      ) : null}
    </section>
  )
}

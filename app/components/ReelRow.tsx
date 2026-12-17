'use client'

import { useState } from 'react'
import { formatDate, formatNumber } from '@/lib/client'
import type { Reel, ReelStatus } from '@/lib/types'

type Props = {
  reel: Reel
  index: number
  busy: boolean
  /** По ролику не принято решение, а анализ уже пытались запустить. */
  attention?: boolean
  onMark: (shortcode: string, patch: { status?: ReelStatus; note?: string }) => void
}

/** 1 369 976 → «1,4 млн»: на карточке важен порядок, точное число — в подсказке. */
function compact(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace('.', ',')} млн`
  if (value >= 1_000) return `${Math.round(value / 1_000)} тыс`
  return String(value)
}

function times(value: number): string {
  return value >= 10 ? String(Math.round(value)) : String(value).replace('.', ',')
}

export function ReelRow({ reel, index, busy, attention = false, onMark }: Props) {
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState(reel.note)

  const picked = reel.status === 'picked'
  const dropped = reel.status === 'dropped'

  return (
    <article
      id={`reel-${reel.shortcode}`}
      className={`scroll-mt-6 rounded-3xl border-2 bg-panel p-4 transition-colors ${
        attention ? 'border-warn ring-4 ring-accent-soft' : picked ? 'border-good' : 'border-transparent'
      } ${dropped ? 'opacity-45' : ''}`}
    >
      <div className="flex gap-3 sm:gap-4">
        <a
          href={reel.url || undefined}
          target="_blank"
          rel="noreferrer"
          className="relative block h-28 w-[4.5rem] shrink-0 overflow-hidden rounded-2xl bg-panel-soft sm:h-36 sm:w-24"
          title={reel.url ? 'Открыть ролик в Instagram' : undefined}
        >
          {reel.thumbnailUrl ? (
            // Ссылки на превью живут в CDN Instagram и часто протухают — если
            // картинка не пришла, карточка всё равно должна остаться читаемой.
            <img
              src={reel.thumbnailUrl}
              alt=""
              className="h-full w-full object-cover"
              onError={(event) => {
                event.currentTarget.style.display = 'none'
              }}
            />
          ) : null}
          <span className="absolute left-1.5 top-1.5 rounded-full bg-panel/90 px-2 py-0.5 text-xs font-semibold">
            {index}
          </span>
        </a>

        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <a
                href={reel.url || undefined}
                target="_blank"
                rel="noreferrer"
                className={`block truncate font-display text-sm font-bold sm:text-base ${reel.url ? 'hover:text-accent' : 'cursor-default'}`}
              >
                @{reel.account}
              </a>
              <div className="mt-0.5 text-sm text-muted">
                {formatDate(reel.createdAt)}
                {reel.durationSec ? `, ${Math.round(reel.durationSec)} сек` : ''}
                {reel.pinned ? ', закреплён' : ''}
              </div>
            </div>

            {reel.virality !== null ? (
              <div
                className="sticker shrink-0 rounded-2xl px-2.5 py-1 text-center sm:px-3 sm:py-1.5"
                title={`Просмотров в ${reel.virality} раз больше, чем подписчиков у автора`}
              >
                <div className="font-display text-base font-extrabold leading-tight sm:text-xl">
                  ×{times(reel.virality)}
                </div>
                <div className="text-[10px] font-semibold leading-tight sm:text-[11px]">к подписчикам</div>
              </div>
            ) : (
              <div className="shrink-0 rounded-2xl bg-panel-soft px-3 py-1.5 text-center text-xs text-muted">
                подписчики
                <br />
                скрыты
              </div>
            )}
          </div>

          <div className="mt-2 flex flex-wrap gap-1.5 text-sm">
            <span className="rounded-full bg-panel-soft px-2.5 py-0.5" title={`${formatNumber(reel.views)} просмотров`}>
              <b>{compact(reel.views)}</b> просмотров
            </span>
            {reel.outlier !== null ? (
              <span
                className="rounded-full bg-panel-soft px-2.5 py-0.5"
                title="Во сколько раз больше просмотров, чем у обычного ролика этого автора"
              >
                ×{times(reel.outlier)} к обычным у автора
              </span>
            ) : null}
            {reel.er !== null ? (
              <span className="rounded-full bg-panel-soft px-2.5 py-0.5" title="Лайки и комментарии к просмотрам">
                ER {String(reel.er).replace('.', ',')}%
              </span>
            ) : null}
            {reel.music ? (
              <span className="rounded-full bg-panel-soft px-2.5 py-0.5" title="Ролик под чужой трек">
                ♪ {reel.music}
              </span>
            ) : null}
          </div>

          {reel.caption ? <p className="mt-2 line-clamp-2 text-sm text-muted">{reel.caption}</p> : null}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              onClick={() => onMark(reel.shortcode, { status: picked ? 'new' : 'picked' })}
              aria-pressed={picked}
              className={`pop rounded-full px-4 py-1.5 text-sm font-bold ${
                picked ? 'bg-good text-panel' : 'bg-good-soft text-text hover:bg-good hover:text-panel'
              }`}
            >
              ♥ Беру
            </button>
            <button
              onClick={() => onMark(reel.shortcode, { status: dropped ? 'new' : 'dropped' })}
              aria-pressed={dropped}
              className={`pop rounded-full px-4 py-1.5 text-sm font-bold ${
                dropped ? 'bg-text text-panel' : 'bg-panel-soft text-muted hover:text-text'
              }`}
            >
              ✕ Мимо
            </button>

            {busy ? <span className="text-sm font-semibold text-accent">Разбираю…</span> : null}

            {reel.analyzedAt ? (
              <span className="text-sm text-muted">
                {reel.visual.trim() ? '✓ разобран' : '✓ речь есть, видеоряда нет'}
                {reel.speech === 'silent' ? ', без речи' : ''}
              </span>
            ) : null}

            <button
              onClick={() => setOpen(!open)}
              aria-expanded={open}
              className="ml-auto rounded-full px-3 py-1.5 text-sm font-semibold text-accent hover:bg-accent-soft"
            >
              {open ? 'Свернуть' : 'Подробнее'}
            </button>
          </div>
        </div>
      </div>

      {open ? (
        <div className="mt-4 space-y-4 border-t-2 border-dashed border-line pt-4 text-sm">
          <label className="block">
            <span className="font-semibold">Заметка</span>
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              onBlur={() => note !== reel.note && onMark(reel.shortcode, { note })}
              rows={2}
              placeholder="Что зацепило, как повторить у себя"
              className="mt-1 w-full"
            />
          </label>

          {reel.transcript ? (
            <section>
              <h3 className="font-semibold">Что говорят</h3>
              <p className="mt-1 whitespace-pre-wrap leading-relaxed">{reel.transcript}</p>
            </section>
          ) : null}

          {reel.visual ? (
            <section>
              <h3 className="font-semibold">Разбор видеоряда</h3>
              <p className="mt-1 whitespace-pre-wrap leading-relaxed">{reel.visual}</p>
            </section>
          ) : null}

          {reel.topComments.length ? (
            <section>
              <h3 className="font-semibold">
                {reel.commentsFetchedAt ? `Самые залайканные комментарии (${reel.topComments.length})` : 'Последние комментарии'}
              </h3>
              <ul className="mt-1 max-h-96 space-y-1.5 overflow-y-auto">
                {reel.topComments.map((comment, i) => (
                  <li key={i} className="rounded-2xl bg-panel-soft px-3 py-2">
                    <span className="font-semibold">{comment.author || 'без ника'}</span>
                    {comment.likes ? <span className="text-muted"> ♥ {formatNumber(comment.likes)}</span> : null}{' '}
                    {comment.text}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {!reel.transcript && !reel.visual && !reel.topComments.length ? (
            <p className="text-muted">Пока пусто. После анализа здесь появятся речь, разбор видеоряда и комментарии.</p>
          ) : null}
        </div>
      ) : null}
    </article>
  )
}

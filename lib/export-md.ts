import { isUsefulComment } from './apify'
import { fitsDuration, isFresh, isViral, sortByImpact } from './metrics'
import type { Project, Reel, Session } from './types'

function spaced(value: number): string {
  return value.toLocaleString('ru-RU').replace(/[  ]/g, ' ')
}

function dateOnly(iso: string): string {
  if (!iso) return ''
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('ru-RU')
}

/** Простыни съедают место в файле — хватает начала мысли. */
function shorten(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length > 300 ? `${clean.slice(0, 300)}…` : clean
}

function reelBlock(reel: Reel, index: number): string {
  const lines = [
    `РОЛИК №${index}`,
    // Номер повторяется в каждом файле, а ID один на ролик — по нему файлы
    // разных сессий сводятся без дублей.
    `ID: ${reel.shortcode}`,
    `Аккаунт: ${reel.account}`,
    `Просмотры: ${spaced(reel.views)}`,
    reel.virality !== null ? `Виральность: ${reel.virality}` : 'Виральность: нет данных о подписчиках',
    reel.outlier !== null ? `Во сколько раз выше медианы аккаунта: ${reel.outlier}` : '',
    reel.followers ? `Подписчиков у автора: ${spaced(reel.followers)}` : '',
    reel.er !== null ? `ER: ${reel.er}%` : '',
    reel.durationSec ? `Длительность: ${reel.durationSec} сек` : '',
    reel.createdAt ? `Дата: ${dateOnly(reel.createdAt)}` : '',
    reel.url ? `Ссылка: ${reel.url}` : '',
    `Тип: ${reel.speech === 'speech' ? 'речь' : reel.speech === 'silent' ? 'без речи' : 'не разобран'}`,
    reel.music ? `Звучит трек: ${reel.music}` : '',
  ].filter(Boolean)

  if (reel.caption.trim()) {
    lines.push('Подпись под роликом:', reel.caption.trim())
  }

  if (reel.speech === 'speech') {
    lines.push('Транскрибация:', reel.transcript || '[пусто]')
  } else if (reel.speech === 'silent') {
    lines.push(reel.music ? 'Транскрибация: речи нет, ролик идёт под музыку' : 'Транскрибация: речи нет')
  }

  if (reel.visual.trim()) {
    lines.push('Разбор видеоряда:', reel.visual.trim())
  } else if (reel.speech === 'silent') {
    lines.push('Описание: заполнить вручную')
  }

  const comments = reel.topComments.filter((comment) => isUsefulComment(comment.text))
  if (comments.length) {
    lines.push(reel.commentsFetchedAt ? 'Комментарии (самые залайканные):' : 'Комментарии (последние):')
    for (const comment of comments) {
      const likes = comment.likes ? ` (♥ ${spaced(comment.likes)})` : ''
      lines.push(`- ${comment.author || 'без ника'}${likes}: ${shorten(comment.text)}`)
    }
  } else {
    // Пустое место читается как «забыли собрать», а это тоже вывод о ролике.
    lines.push(
      reel.comments
        ? `Комментарии: всего ${spaced(reel.comments)}, среди собранных осмысленных на русском нет — только смайлики, отметки или другой язык`
        : 'Комментарии: нет ни одного',
    )
  }

  if (reel.note.trim()) {
    lines.push(`Моя заметка: ${reel.note.trim()}`)
  }

  return lines.join('\n')
}

/**
 * Только описание полей, без заданий: что делать с базой — рубрики, статистику,
 * сценарии — решает отдельный промпт, в который этот файл загружают.
 */
const LEGEND = `## Что в файле

Ролики, которые собрали высокие просмотры относительно своего аккаунта. Виральность — во сколько раз просмотров больше, чем подписчиков у автора. У каждого ролика: метрики, подпись, расшифровка речи, разбор видеоряда (хук, структура, текст на экране, монтаж, что удерживает, кто перешлёт, формула) и комментарии зрителей.

Файл — одна сессия. Ролики в разных файлах не повторяются; ID ролика постоянный, по нему файлы сводятся вместе. Данных, которых здесь нет, не придумывай.

---
`

/** Без сессии — все отобранные; с сессией — только ролики этой выгрузки. */
export function buildMarkdown(project: Project, session?: Session): string {
  const reels = (
    session
      ? session.shortcodes.map((code) => project.reels[code]).filter((reel): reel is Reel => Boolean(reel))
      : Object.values(project.reels).filter((reel) => reel.status === 'picked')
  ).sort(sortByImpact)

  const withSpeech = reels.filter((r) => r.speech === 'speech').length
  const silent = reels.filter((r) => r.speech === 'silent').length
  const totalViews = reels.reduce((sum, r) => sum + r.views, 0)
  const accounts = new Set(reels.map((r) => r.account))

  const sessionNumber = session ? project.sessions.findIndex((s) => s.id === session.id) + 1 : 0

  const header = [
    `# ${project.name}: база виральных Reels`,
    '',
    project.settings.niche.trim() ? `Ниша: ${project.settings.niche.trim()}` : '',
    session ? `Сессия: №${sessionNumber}` : 'Сессия: все отобранные ролики',
    `Выгружено: ${dateOnly(session?.createdAt ?? new Date().toISOString())}`,
    `Роликов в подборке: ${reels.length}`,
    `Аккаунтов: ${accounts.size}`,
    `Период сбора: с ${project.settings.sinceDate}`,
    `Суммарные просмотры: ${spaced(totalViews)}`,
    `С речью: ${withSpeech}, без речи: ${silent}`,
    `Порог виральности: ${project.settings.viralityThreshold}`,
    '',
    LEGEND,
  ]
    .filter((line, i, all) => line !== '' || all[i - 1] !== '')
    .join('\n')

  const blocks = reels.map((reel, index) => reelBlock(reel, index + 1))
  return `${header}\n${blocks.join('\n\n---\n\n')}\n`
}

/**
 * Закрывает заход: сохраняет файл сессии текстом и удаляет ролики. Хранить их
 * незачем — всё нужное уже в файле, а профили остаются в списке авторов, чтобы
 * не собирать их повторно. Остаются только незаконченные: без решения или
 * отобранные, но не разобранные.
 */
export function closeSession(project: Project, shortcodes: string[]): Session {
  const session: Session = { id: `s${Date.now().toString(36)}`, createdAt: new Date().toISOString(), shortcodes }
  project.sessions.push(session)
  session.markdown = buildMarkdown(project, session)

  for (const [code, reel] of Object.entries(project.reels)) {
    const unfinished =
      (reel.status === 'new' &&
        isViral(reel, project.settings) &&
        isFresh(reel, project.settings) &&
        fitsDuration(reel, project.settings)) ||
      (reel.status === 'picked' && !reel.analyzedAt)
    if (!unfinished) delete project.reels[code]
  }
  return session
}

/** Разобранные ролики, которые ещё не уходили ни в один файл. */
export function pendingForSession(project: Project): string[] {
  const exported = new Set(project.sessions.flatMap((s) => s.shortcodes))
  return Object.values(project.reels)
    .filter((r) => r.status === 'picked' && r.analyzedAt && !exported.has(r.shortcode))
    .map((r) => r.shortcode)
}

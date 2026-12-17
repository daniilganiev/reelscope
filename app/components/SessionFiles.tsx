import { downloadSession } from '@/lib/client'
import { formatSessionTime, plural } from '@/lib/format'
import type { Project } from '@/lib/types'

export function SessionFiles({ project }: { project: Project }) {
  if (!project.sessions.length) return null
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted">Готовые файлы:</span>
      <button
        onClick={() => downloadSession(project.id)}
        className="rounded-full bg-accent px-3 py-1 font-semibold text-panel hover:opacity-90"
        title="Все сессии проекта в одном файле"
      >
        Скачать одним файлом
      </button>
      {[...project.sessions].reverse().map((session) => (
        <button
          key={session.id}
          onClick={() => downloadSession(project.id, session.id)}
          className="rounded-full bg-panel px-3 py-1 font-semibold hover:bg-panel-soft"
          title="Скачать этот файл ещё раз"
        >
          {formatSessionTime(session.createdAt)}, {session.shortcodes.length}{' '}
          {plural(session.shortcodes.length, 'ролик', 'ролика', 'роликов')}
        </button>
      ))}
    </div>
  )
}

import type { Patch } from '@/lib/mutations'
import type { Project } from '@/lib/types'

type Props = {
  project: Project
  apply: (patch: Patch) => void
  onDelete: () => void
}

export function SettingsTab({ project, apply, onDelete }: Props) {
  return (
    <section className="mt-4 rounded-3xl bg-panel p-5">
      <p className="text-sm text-muted">Всё сохраняется само, как только уходишь из поля.</p>

      <div className="mt-4 grid gap-5 sm:grid-cols-2">
        <label className="text-sm">
          <span className="font-semibold">Название проекта</span>
          <input
            defaultValue={project.name}
            onBlur={(event) => apply({ renameProject: event.target.value })}
            className="mt-1 w-full"
          />
        </label>
        <label className="text-sm">
          <span className="font-semibold">Ниша</span>
          <input
            defaultValue={project.settings.niche}
            placeholder="например, ремонт квартир"
            onBlur={(event) => apply({ settings: { niche: event.target.value } })}
            className="mt-1 w-full"
          />
          <span className="mt-1 block text-muted">Попадает в шапку готового файла.</span>
        </label>

        <label className="text-sm">
          <span className="font-semibold">Когда ролик считается залетевшим</span>
          <span className="block text-muted">Во сколько раз просмотров больше, чем подписчиков.</span>
          <input
            type="number"
            step="0.5"
            defaultValue={project.settings.viralityThreshold}
            onBlur={(event) => apply({ settings: { viralityThreshold: Number(event.target.value) } })}
            className="mt-1 w-full"
          />
        </label>
        <label className="text-sm">
          <span className="font-semibold">Если подписчики скрыты</span>
          <span className="block text-muted">Во сколько раз больше просмотров, чем у обычного ролика автора.</span>
          <input
            type="number"
            step="0.5"
            defaultValue={project.settings.outlierThreshold}
            onBlur={(event) => apply({ settings: { outlierThreshold: Number(event.target.value) } })}
            className="mt-1 w-full"
          />
        </label>

        <label className="text-sm">
          <span className="font-semibold">Брать ролики начиная с</span>
          <input
            type="date"
            defaultValue={project.settings.sinceDate}
            onBlur={(event) => apply({ settings: { sinceDate: event.target.value } })}
            className="mt-1 w-full"
          />
        </label>
        <label className="text-sm">
          <span className="font-semibold">Роликов с автора, максимум</span>
          <span className="block text-muted">От этого числа зависит цена сбора.</span>
          <input
            type="number"
            defaultValue={project.settings.reelsPerAccount}
            onBlur={(event) => apply({ settings: { reelsPerAccount: Number(event.target.value) } })}
            className="mt-1 w-full"
          />
        </label>
        <label className="text-sm">
          <span className="font-semibold">Комментариев на отобранный ролик</span>
          <span className="block text-muted">Самые залайканные. Каждый стоит $0,001.</span>
          <input
            type="number"
            defaultValue={project.settings.commentsPerReel}
            onBlur={(event) => apply({ settings: { commentsPerReel: Number(event.target.value) } })}
            className="mt-1 w-full"
          />
        </label>
        <label className="text-sm">
          <span className="font-semibold">Самый длинный ролик, сек</span>
          <input
            type="number"
            defaultValue={project.settings.maxDurationSec}
            onBlur={(event) => apply({ settings: { maxDurationSec: Number(event.target.value) } })}
            className="mt-1 w-full"
          />
        </label>

        <label className="flex items-start gap-3 text-sm sm:col-span-2">
          <input
            type="checkbox"
            defaultChecked={project.settings.useOutlier}
            onChange={(event) => apply({ settings: { useOutlier: event.target.checked } })}
            className="mt-1 h-4 w-4"
          />
          <span>
            <span className="font-semibold">Ловить залёты у больших авторов</span>
            <span className="block text-muted">
              У автора с огромной аудиторией даже ролик на миллионы может не дотянуть до порога. Включи, и такие
              ролики попадут в «Новые», если они сильно выше его обычных.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-3 text-sm sm:col-span-2">
          <input
            type="checkbox"
            defaultChecked={project.settings.keepPinned}
            onChange={(event) => apply({ settings: { keepPinned: event.target.checked } })}
            className="mt-1 h-4 w-4"
          />
          <span>
            <span className="font-semibold">Показывать закреплённые ролики любой давности</span>
            <span className="block text-muted">
              Автор закрепляет наверху свои лучшие ролики, и они часто старше выбранной даты.
            </span>
          </span>
        </label>
      </div>

      <div className="mt-6 border-t-2 border-dashed border-line pt-4">
        <button
          onClick={onDelete}
          className="rounded-full px-3 py-1 text-sm text-muted hover:bg-accent-soft hover:text-warn"
        >
          Удалить проект
        </button>
      </div>
    </section>
  )
}

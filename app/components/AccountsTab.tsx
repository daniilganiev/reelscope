import { formatNumber } from '@/lib/format'
import type { Patch } from '@/lib/mutations'
import type { Project } from '@/lib/types'
import { AccountLink } from './AccountLink'

export function AccountsTab({ project, apply }: { project: Project; apply: (patch: Patch) => void }) {
  const accounts = Object.values(project.accounts)
  return (
    <section className="mt-4 space-y-2">
      {accounts
        .sort((a, b) => b.viralCount - a.viralCount)
        .map((account) => (
          <div
            key={account.username}
            className={`flex flex-wrap items-center gap-x-4 gap-y-2 rounded-3xl bg-panel p-4 text-sm ${
              account.followers ? '' : 'ring-2 ring-sun'
            }`}
          >
            <AccountLink username={account.username} demo={project.demo} className="font-display font-bold" />
            <span className="rounded-full bg-sun/50 px-2.5 py-0.5 font-bold">
              залетело {account.viralCount}
            </span>
            <span className="text-muted">
              роликов {account.reelsCount}, обычно {formatNumber(Math.round(account.medianViews))} просмотров
            </span>
            <label className="flex items-center gap-2 text-muted">
              подписчиков
              <input
                type="number"
                defaultValue={account.followers ?? ''}
                placeholder="впиши"
                onBlur={(event) =>
                  apply({ followers: [{ account: account.username, value: Number(event.target.value) }] })
                }
                className="w-28 py-1"
              />
            </label>
            <label className="flex items-center gap-2 text-muted">
              <input
                type="checkbox"
                checked={account.isOwn}
                onChange={(event) => apply({ own: [{ account: account.username, value: event.target.checked }] })}
                className="h-4 w-4"
              />
              наш
            </label>
            <button
              onClick={() => {
                if (window.confirm(`Удалить @${account.username} и все его ролики из проекта?`)) {
                  apply({ removeAccount: account.username })
                }
              }}
              className="ml-auto rounded-full px-3 py-1 text-muted hover:bg-accent-soft hover:text-warn"
            >
              Удалить
            </button>
          </div>
        ))}
      {accounts.length === 0 ? (
        <p className="rounded-3xl bg-panel p-6 text-center text-muted">
          Авторов пока нет. Добавь их на вкладке «Ролики».
        </p>
      ) : null}
    </section>
  )
}

import type { Check } from '@/app/api/balance/route'
import type { Estimate } from '@/lib/client'
import { formatDay, money, plural, usd } from '@/lib/format'

/** Расчёт перед анализом: сколько уйдёт в каждый сервис и что останется на счету. */
export function EstimatePanel({ estimate }: { estimate: Estimate }) {
  const { balances, demo } = estimate
  const apify = balances?.apify?.ok ? balances.apify.value : null
  const apifyLeft = apify ? apify.includedUsd - apify.usedUsd : null
  const apifyCost = estimate.links + estimate.comments
  const credits = balances?.openrouter?.ok ? balances.openrouter.value : null
  const total = apifyCost + estimate.vision

  function balanceText(check: Check<unknown> | undefined, text: string | null): string {
    if (demo) return 'в демо деньги не тратятся'
    if (check === null) return 'ключ не вписан'
    if (check && !check.ok) return check.error
    return text ?? 'баланс не узнать'
  }

  const rows = [
    {
      service: 'Apify',
      what: [
        estimate.staleReels ? `обновить ссылки на видео (${estimate.staleReels}) ${usd(estimate.links)}` : '',
        `лучшие комментарии ${usd(estimate.comments)}`,
      ]
        .filter(Boolean)
        .join(', '),
      cost: apifyCost,
      balance: balanceText(
        balances?.apify,
        apify && apifyLeft !== null
          ? `осталось $${money(apifyLeft)} из $${money(apify.includedUsd)} по тарифу, сброс ${formatDay(apify.resetAt)}`
          : null,
      ),
      short: apifyLeft !== null && apifyCost > apifyLeft,
    },
    {
      service: 'OpenRouter',
      what: `разбор видеоряда, ${estimate.modelName}`,
      cost: estimate.vision,
      balance: balanceText(balances?.openrouter, credits === null ? null : `на балансе $${money(credits)}`),
      short: credits !== null && estimate.vision > credits,
    },
    {
      service: 'Groq',
      what: 'расшифровка речи',
      cost: 0,
      balance: balanceText(balances?.groq, 'бесплатно'),
      short: false,
    },
  ]

  return (
    <div className="w-full max-w-xl text-left">
      <p className="text-center font-display text-lg font-bold">
        {estimate.reels} {plural(estimate.reels, 'ролик', 'ролика', 'роликов')}, около {estimate.minutes} мин
      </p>
      <ul className="mt-3 space-y-2">
        {rows.map((row) => (
          <li key={row.service} className={`rounded-2xl p-3 ${row.short ? 'bg-accent-soft' : 'bg-panel-soft'}`}>
            <div className="flex items-baseline gap-3">
              <span className="font-bold">{row.service}</span>
              <span className="ml-auto font-bold">{row.cost ? usd(row.cost) : '$0'}</span>
            </div>
            <div className="text-sm text-muted">{row.what}</div>
            <div className={`text-sm ${row.short ? 'font-semibold text-warn' : 'text-muted'}`}>
              {row.short ? `Не хватит: ${row.balance}` : row.balance}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-center text-sm">
        {demo ? 'По-настоящему это стоило бы' : 'Всего'} <b>{usd(total)}</b>. Это верхняя оценка: у многих роликов
        комментариев меньше лимита.
      </p>
    </div>
  )
}

export type Step = { title: string; status: string; done: boolean }

type Props = { steps: Step[]; current: number; launching: boolean }

/** Только указатель, где ты в цикле. Сама кнопка анализа внизу списка: туда приходишь, решив по последнему ролику. */
export function Steps({ steps, current, launching }: Props) {
  return (
    <ol className="mt-6 grid gap-2 sm:grid-cols-3 sm:gap-3">
      {steps.map((step, i) => {
        const body = (
          <>
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-display text-sm font-bold ${
                step.done ? 'bg-good text-panel' : 'bg-panel-soft text-text'
              }`}
            >
              {step.done ? '✓' : i + 1}
            </span>
            <span className="min-w-0">
              <span className="block font-bold leading-tight">{step.title}</span>
              <span className="block text-sm text-muted">{step.status}</span>
            </span>
          </>
        )
        const active = i === current
        return (
          <li
            key={step.title}
            aria-current={active ? 'step' : undefined}
            className={`flex items-center gap-3 rounded-3xl p-3 ${
              launching && i === 2
                ? 'bg-accent text-panel [&_.text-muted]:text-panel/85'
                : `bg-panel ${active ? 'ring-2 ring-accent' : ''}`
            }`}
          >
            {body}
          </li>
        )
      })}
    </ol>
  )
}

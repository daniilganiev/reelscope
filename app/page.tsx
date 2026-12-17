'use client'

import { useEffect, useMemo, useState } from 'react'
import type { Check } from './api/balance/route'
import { KeysPanel } from './components/KeysPanel'
import { ReelRow } from './components/ReelRow'
import {
  analyzeReel,
  checkScrape,
  createSession,
  downloadSession,
  fetchDb,
  formatNumber,
  patchDb,
  startScrape,
  waitForScrape,
  fetchEstimate,
  staleReels,
  type Estimate,
} from '@/lib/client'
import { parseInput } from '@/lib/accounts'
import { estimateCost } from '@/lib/apify'
import { pendingForSession } from '@/lib/export-md'
import { loadKeys } from '@/lib/keys'
import { fitsDuration, isFresh, isViral, sortByImpact } from '@/lib/metrics'
import type { Patch } from '@/lib/mutations'
import type { Database, Project, Reel } from '@/lib/types'

type Tab = 'reels' | 'accounts' | 'settings' | 'keys'
type Filter = 'new' | 'picked' | 'dropped' | 'viral' | 'regular'

export default function Page() {
  const [db, setDb] = useState<Database | null>(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<Tab>('reels')
  const [filter, setFilter] = useState<Filter>('new')
  const [search, setSearch] = useState('')

  const [collectOpen, setCollectOpen] = useState(false)
  const [accountsInput, setAccountsInput] = useState('')
  const [asOwn, setAsOwn] = useState(false)
  const [runId, setRunId] = useState('')
  const [runMessage, setRunMessage] = useState('')

  const [busy, setBusy] = useState('')
  // Отдельно от busy: runQueue переключает busy на текущий ролик, и запуск бы «терялся».
  const [launching, setLaunching] = useState(false)
  const [progress, setProgress] = useState('')
  /** Профили, пропущенные в последнем сборе как уже сканированные. */
  const [skippedNow, setSkippedNow] = useState<string[]>([])
  /** Ролики без решения, которые подсвечиваем при попытке запустить анализ. */
  const [attention, setAttention] = useState<Set<string>>(new Set())
  /** Расчёт цены. key — для какого набора роликов он сделан: поменялся отбор — расчёт устарел. */
  const [estimate, setEstimate] = useState<{ key: string; data: Estimate } | null>(null)

  const project: Project | null = db ? db.projects[db.activeProjectId] : null

  useEffect(() => {
    fetchDb().then(setDb).catch((e: Error) => setError(e.message))
  }, [])

  // Сообщения и номер сбора относятся к прежнему проекту.
  const projectId = project?.id
  useEffect(() => {
    setError('')
    setProgress('')
    setRunMessage('')
    setRunId('')
  }, [projectId])

  // Вкладку закрыли во время сбора, а деньги за него уже ушли: подхватываем.
  const pendingRun = project?.runs.find((r) => r.state === 'running')?.id ?? ''
  useEffect(() => {
    if (pendingRun && !launching) setRunId(pendingRun)
  }, [pendingRun, launching])

  // Сбор на стороне Apify занимает минуты, поэтому спрашиваем статус по таймеру.
  useEffect(() => {
    if (!runId || !project) return
    const timer = setInterval(async () => {
      try {
        const run = await checkScrape(project.id, runId)
        setRunMessage(run.message)
        if (run.state !== 'running') {
          setRunId('')
          setDb(await fetchDb())
        }
      } catch (e) {
        setRunMessage((e as Error).message)
        setRunId('')
      }
    }, 5000)
    return () => clearInterval(timer)
  }, [runId, project])

  async function apply(patch: Patch) {
    if (!project) return
    try {
      setDb(await patchDb({ projectId: project.id, ...patch }))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  function createProject() {
    const name = window.prompt('Как назвать проект? Например, имя клиента')?.trim()
    if (!name) return
    patchDb({ createProject: name }).then(setDb).catch((e: Error) => setError(e.message))
    setTab(loadKeys().apify ? 'reels' : 'keys')
  }

  async function collect() {
    if (!project || !accountsInput.trim()) return
    setError('')
    setRunMessage('Запускаю сбор…')
    try {
      const { runId: started, skipped, skippedReels } = await startScrape(project.id, accountsInput, asOwn)
      setSkippedNow(skipped)
      const repeats = skippedReels ? ` Роликов уже в прошлых файлах, не беру: ${skippedReels}.` : ''
      if (started) {
        setRunId(started)
        setRunMessage(`Запускаю сбор…${repeats}`)
        setFilter('new')
      } else {
        setRunMessage(`Собирать нечего: всё это уже анализировали.${repeats}`)
      }
    } catch (e) {
      setRunMessage('')
      setError((e as Error).message)
    }
  }

  /**
   * Пока по новому залетевшему ролику нет решения, дальше не идём — иначе он
   * выпадет из сессии незаметно. Подсвечиваем его.
   */
  function allDecided(): boolean {
    if (!fresh.length) {
      setAttention(new Set())
      return true
    }
    setAttention(new Set(fresh.map((r) => r.shortcode)))
    setFilter('new')
    setTab('reels')
    setError(`Не решено по ${fresh.length} ${fresh.length === 1 ? 'ролику' : 'роликам'}: нажми «Беру» или «Мимо» у подсвеченных.`)
    requestAnimationFrame(() =>
      document.getElementById(`reel-${fresh[0].shortcode}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
    )
    return false
  }

  /** Первый шаг: расчёт цены и остатков на счетах, чтобы видеть, сколько уйдёт. */
  async function prepareAnalysis() {
    if (!project) return
    setError('')
    if (!allDecided()) return
    setBusy('estimate')
    try {
      setEstimate({ key: estimateKey, data: await fetchEstimate(project.id) })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  async function launchAnalysis() {
    if (!project) return
    setError('')
    if (!allDecided()) return
    setEstimate(null)

    const targets = Object.values(project.reels).filter((r) => r.status === 'picked' && !r.analyzedAt)
    setLaunching(true)
    try {
      // Ссылки на видео в CDN Instagram живут часы: если отбор шёл долго,
      // сначала обновляем их по прямым ссылкам — это копейки.
      const stale = project.demo ? [] : staleReels(targets)
      if (stale.length) {
        setProgress(`Обновляю ссылки на видео у ${stale.length} роликов…`)
        const { runId: refresh } = await startScrape(project.id, stale.map((r) => r.url).join('\n'), false)
        if (refresh) await waitForScrape(project.id, refresh)
      }

      const { failures, warnings } = await runQueue(targets)

      const fresher = await fetchDb()
      setDb(fresher)
      if (!pendingForSession(fresher.projects[project.id]).length) {
        setProgress('')
        setError(
          failures.length
            ? `Разобрать не вышло. ${failures[0]}`
            : 'Разбирать нечего: всё отобранное уже в файлах. Отбери новые ролики или вставь ссылки.',
        )
        return
      }
      const id = await createSession(project.id)
      setDb(await fetchDb())
      setProgress(['Готово: файл скачивается. Он же лежит в «Готовых файлах».', ...warnings].join(' '))
      if (failures.length) setError(`Не попали в файл: ${failures.length}. ${failures[0]}`)
      await downloadSession(project.id, id)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
      setLaunching(false)
    }
  }

  /** Ролики разбираем по одному: так виден прогресс и не бьём по лимитам Groq. */
  async function runQueue(queue: Reel[]): Promise<{ failures: string[]; warnings: string[] }> {
    if (!project) return { failures: [], warnings: [] }
    const failures: string[] = []
    const warnings = new Set<string>()
    for (const [index, reel] of queue.entries()) {
      setProgress(`Разбираю ${index + 1} из ${queue.length}: @${reel.account}`)
      setBusy(reel.shortcode)
      try {
        const warning = await analyzeReel(project.id, reel.shortcode)
        if (warning) warnings.add(warning)
      } catch (e) {
        failures.push(`@${reel.account}: ${(e as Error).message}`)
      }
    }
    setBusy('')
    return { failures, warnings: [...warnings] }
  }

  const viral: Reel[] = useMemo(() => {
    if (!project) return []
    return Object.values(project.reels).filter(
      (reel) =>
        isViral(reel, project.settings) && isFresh(reel, project.settings) && fitsDuration(reel, project.settings),
    )
  }, [project])

  // На главной только то, по чему ещё не принято решение: отобранные уезжают
  // в «Отобранные», отклонённые — в «Отклонённые», и лента не забивается разобранным.
  const fresh = useMemo(() => viral.filter((r) => r.status === 'new'), [viral])

  const reels: Reel[] = useMemo(() => {
    if (!project) return []
    const all = Object.values(project.reels)
    // Обычные — незалетевшие: собираются заодно с лентой и нужны для медианы
    // автора, смотреть их приходится редко.
    const viralCodes = new Set(viral.map((r) => r.shortcode))
    const source =
      filter === 'new'
        ? fresh
        : filter === 'viral'
          ? viral
          : filter === 'regular'
            ? all.filter((r) => !viralCodes.has(r.shortcode))
            : all.filter((r) => r.status === filter)
    const query = search.trim().toLowerCase().replace(/^@/, '')
    return source.filter((reel) => !query || reel.account.includes(query)).sort(sortByImpact)
  }, [project, viral, fresh, filter, search])

  // Решения по подсвеченным приняты — предупреждение больше не нужно.
  useEffect(() => {
    if (attention.size && !fresh.length) {
      setAttention(new Set())
      setError('')
    }
  }, [attention, fresh])

  // Новые показываем по авторам: так удобнее отсматривать ленту одного человека
  // подряд. Порядок авторов — по самому сильному ролику.
  const groups: { account: string; reels: Reel[] }[] = useMemo(() => {
    if (filter !== 'new') return [{ account: '', reels }]
    const byAccount = new Map<string, Reel[]>()
    for (const reel of reels) byAccount.set(reel.account, [...(byAccount.get(reel.account) ?? []), reel])
    return [...byAccount].map(([account, list]) => ({ account, reels: list }))
  }, [filter, reels])

  if (error && !db) return <main className="p-6 text-warn">{error}</main>
  if (!db || !project) return <main className="p-6 text-muted">Загружаю…</main>

  const all = Object.values(project.reels)
  const picked = all.filter((r) => r.status === 'picked')
  const dropped = all.filter((r) => r.status === 'dropped')
  const notAnalyzed = picked.filter((r) => !r.analyzedAt)
  const accountsCount = Object.keys(project.accounts).length
  const parsed = parseInput(accountsInput)
  const tooMany = parsed.accounts.length > 30
  // Тот же отбор, что на сервере: сканированные ленты второй раз не покупаем, свои — всегда.
  const knownInInput = parsed.accounts.filter((name) => {
    const known = project.accounts[name]
    return known?.feedScanned && !known.isOwn && !asOwn
  })
  const freshInInput = parsed.accounts.filter((name) => !knownInInput.includes(name))
  const cost = estimateCost(freshInInput.length, project.settings.reelsPerAccount, parsed.reels.length)
  // Без подписчиков виральность не считается, а медиана на паре роликов врёт —
  // такие аккаунты надо чинить руками, иначе их залёты тихо выпадут из выборки.
  const hiddenFollowers = Object.values(project.accounts).filter((a) => !a.followers)
  const pending = pendingForSession(project)

  // К анализу готово всё отобранное, что ещё не ушло в файл, — и разобранное
  // по одному, и то, что только ждёт разбора.
  const readyToLaunch = notAnalyzed.length + pending.length
  const estimateKey = `${notAnalyzed.map((r) => r.shortcode).join(',')}|${pending.length}|${fresh.length}`
  const shownEstimate = estimate && estimate.key === estimateKey ? estimate.data : null

  // Шаги 1–2 — только подсказка, где ты в цикле; нажимается лишь анализ.
  // Цикл: вставил профили → отбираешь новые → запускаешь анализ → снова профили.
  const stage = runId ? 1 : fresh.length ? 1 : readyToLaunch ? 2 : 0
  const steps = [
    {
      title: 'Вставь профили',
      status: runId ? 'собираю ролики…' : stage === 0 ? (project.demo ? 'в своём проекте' : 'ссылки в поле ниже') : 'собрано',
      done: stage > 0 && !runId,
    },
    {
      title: 'Отбери ролики',
      status: fresh.length ? `${fresh.length} ждут решения` : stage === 2 ? 'всё отсмотрено' : 'появятся после сбора',
      done: stage === 2,
    },
    {
      title: launching ? 'Идёт анализ' : 'Запусти анализ',
      status: launching
        ? progress || 'не закрывай вкладку'
        : readyToLaunch
          ? `${readyToLaunch} в следующий файл, кнопка внизу`
          : 'сначала собери и отбери ролики',
      done: false,
    },
  ]

  return (
    <main className="mx-auto max-w-5xl px-4 pb-16 pt-6">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-2xl font-extrabold tracking-tight">Reelscope</h1>
        <select
          value={project.id}
          onChange={(event) => patchDb({ selectProject: event.target.value }).then(setDb)}
          className="font-semibold"
          aria-label="Проект"
        >
          {Object.values(db.projects).map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        <button
          onClick={createProject}
          className="pop rounded-full bg-panel px-4 py-2 text-sm font-semibold hover:bg-panel-soft"
        >
          + Новый проект
        </button>
      </header>

      {project.demo ? (
        <section className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-3xl bg-sun/40 p-4 text-sm">
          <p className="min-w-0 flex-1 basis-72">
            <b>Это демо, ключи не нужны.</b> Авторы и цифры вымышлены. Реши по новым роликам «Беру» или «Мимо», запусти
            анализ внизу списка и получи файл. Готовый разбор уже можно посмотреть в «Отобранных».
          </p>
          <button onClick={createProject} className="pop rounded-full bg-text px-4 py-2 font-bold text-panel">
            Попробовать на своих авторах
          </button>
          <button
            onClick={() => {
              patchDb({ resetDemo: true }).then(setDb).catch((e: Error) => setError(e.message))
              setError('')
              setProgress('')
              setRunMessage('')
              setFilter('new')
              setTab('reels')
            }}
            className="rounded-full px-3 py-2 font-semibold hover:bg-panel"
          >
            Начать демо заново
          </button>
        </section>
      ) : null}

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
          // Шаги — только указатель, где ты в цикле. Сама кнопка анализа внизу
          // списка: туда приходишь, когда решил по последнему ролику.
          const current = launching ? i === 2 : stage === i
          return (
            <li
              key={step.title}
              aria-current={current ? 'step' : undefined}
              className={`flex items-center gap-3 rounded-3xl p-3 ${
                launching && i === 2
                  ? 'bg-accent text-panel [&_.text-muted]:text-panel/85'
                  : `bg-panel ${current ? 'ring-2 ring-accent' : ''}`
              }`}
            >
              {body}
            </li>
          )
        })}
      </ol>

      {progress && !launching && filter !== 'picked' ? (
        <p className="mt-3 rounded-2xl bg-panel p-3 text-sm font-semibold">{progress}</p>
      ) : null}

      {project.sessions.length ? (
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
      ) : null}

      <nav className="mt-6 flex flex-wrap items-center gap-2">
        {(
          [
            ['reels', 'Ролики'],
            ['accounts', `Авторы (${accountsCount})`],
            ['settings', 'Настройки'],
            ['keys', 'Ключи'],
          ] as [Tab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            aria-current={tab === key}
            className={`pop rounded-full px-4 py-2 text-sm font-bold ${
              tab === key ? 'bg-text text-panel' : 'text-muted hover:text-text'
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {error ? (
        <p className="mt-3 rounded-2xl bg-accent-soft p-3 text-sm font-semibold text-warn">{error}</p>
      ) : null}

      {tab === 'reels' ? (
        <>
          {/* Пока авторов нет, сбор — единственное, что можно сделать, поэтому
              открыт. Дальше он только занимает экран над списком роликов. */}
          {project.demo ? null : collectOpen || stage === 0 || runId ? (
            <section className="mt-4 rounded-3xl bg-panel p-5">
              <div className="flex items-start gap-3">
                <h2 className="font-display text-lg font-bold">Добавить авторов</h2>
                {stage !== 0 && !runId ? (
                  <button
                    onClick={() => setCollectOpen(false)}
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
                value={accountsInput}
                onChange={(event) => setAccountsInput(event.target.value)}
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
              {knownInInput.length ? (
                <p className="mt-2 rounded-2xl bg-sun/40 p-3 text-sm">
                  Уже в базе, собирать не буду: {knownInInput.map((n) => `@${n}`).join(', ')}.
                </p>
              ) : null}
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button
                  onClick={collect}
                  disabled={Boolean(runId) || tooMany || !(freshInInput.length || parsed.reels.length)}
                  className="pop rounded-full bg-accent px-5 py-2.5 text-sm font-bold text-panel"
                >
                  {runId ? 'Собираю…' : 'Собрать ролики'}
                </button>
                {freshInInput.length || parsed.reels.length ? (
                  <span
                    className="text-sm text-muted"
                    title="Верхняя оценка по тарифу Apify: у многих авторов роликов за период меньше лимита"
                  >
                    {freshInInput.length ? `${freshInInput.length} проф.` : ''}
                    {freshInInput.length && parsed.reels.length ? ' + ' : ''}
                    {parsed.reels.length ? `${parsed.reels.length} рол.` : ''}, {usd(cost)} на Apify
                  </span>
                ) : null}
                <label
                  className="flex items-center gap-2 text-sm text-muted"
                  title="Свои аккаунты собираются для сравнения: какие наши ролики залетают"
                >
                  <input
                    type="checkbox"
                    checked={asOwn}
                    onChange={(event) => setAsOwn(event.target.checked)}
                    className="h-4 w-4"
                  />
                  это наши аккаунты
                </label>
                {runMessage ? <span className="text-sm font-semibold">{runMessage}</span> : null}
              </div>
              {skippedNow.length && !knownInInput.length ? (
                <p className="mt-3 rounded-2xl bg-sun/40 p-3 text-sm">
                  Не собирал, эти профили уже сканировали: {skippedNow.map((n) => `@${n}`).join(', ')}.
                </p>
              ) : null}
            </section>
          ) : (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                onClick={() => setCollectOpen(true)}
                className="pop rounded-full bg-panel px-5 py-2.5 text-sm font-bold hover:bg-panel-soft"
              >
                + Добавить авторов
              </button>
              {runMessage ? <span className="text-sm text-muted">{runMessage}</span> : null}
            </div>
          )}

          {hiddenFollowers.length ? (
            <p className="mt-3 rounded-2xl bg-sun/40 p-3 text-sm">
              Instagram скрыл подписчиков у {hiddenFollowers.map((a) => `@${a.username}`).join(', ')}. Без них не
              понять, залетел ролик или нет.{' '}
              <button onClick={() => setTab('accounts')} className="font-bold underline">
                Вписать руками
              </button>
            </p>
          ) : null}

          <section className="mt-6 flex flex-wrap items-center gap-2">
            {(
              [
                ['new', `Новые (${fresh.length})`],
                ['picked', `Отобранные (${picked.length})`],
                ['dropped', `Отклонённые (${dropped.length})`],
                ['viral', `Все виральные (${viral.length})`],
                ['regular', `Обычные (${all.length - viral.length})`],
              ] as [Filter, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setFilter(key)}
                aria-pressed={filter === key}
                className={`pop rounded-full px-4 py-2 text-sm font-bold ${
                  filter === key ? 'bg-accent text-panel' : 'bg-panel text-muted hover:text-text'
                }`}
              >
                {label}
              </button>
            ))}
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Найти автора"
              aria-label="Поиск по автору"
              className="ml-auto w-full text-sm sm:w-56"
            />
          </section>

          {filter === 'new' && fresh.length ? (
            <p className="mt-3 text-sm text-muted">
              Новые залетевшие: в {project.settings.viralityThreshold}+ раз больше просмотров, чем у автора
              подписчиков. Открывай, жми «Беру» или «Мимо», и ролик уйдёт из этого списка.
            </p>
          ) : null}

          <section className="mt-4 space-y-3">
            {reels.length ? (
              groups.map((group) => (
                <div key={group.account || 'all'} className="space-y-3">
                  {group.account ? (
                    <h3 className="flex flex-wrap items-baseline gap-x-3 px-2 pt-3">
                      <AccountLink
                        username={group.account}
                        demo={project.demo}
                        className="font-display text-lg font-bold"
                      />
                      <span className="text-sm text-muted">
                        {group.reels.length} залетело
                        {project.accounts[group.account]?.followers
                          ? `, ${formatNumber(project.accounts[group.account].followers)} подписчиков`
                          : ''}
                      </span>
                    </h3>
                  ) : null}
                  {group.reels.map((reel) => (
                    <ReelRow
                      key={reel.shortcode}
                      reel={reel}
                      index={reels.indexOf(reel) + 1}
                      busy={busy === reel.shortcode}
                      attention={attention.has(reel.shortcode) && reel.status === 'new'}
                      onMark={(shortcode, patch) => apply({ marks: [{ shortcode, ...patch }] })}
                    />
                  ))}
                </div>
              ))
            ) : (
              <p className="rounded-3xl bg-panel p-6 text-center text-muted">
                {search
                  ? 'Такого автора в списке нет.'
                  : project.demo && !all.length
                    ? 'Демо пройдено: все ролики ушли в готовый файл. Начни заново или попробуй на своих авторах.'
                  : !all.length
                    ? 'Роликов пока нет. Вставь ники авторов и нажми «Собрать ролики».'
                    : filter === 'new'
                      ? 'Новых залетевших нет, всё отсмотрено ✓ Вставь новые профили — их залетевшие ролики появятся здесь.'
                      : filter === 'picked'
                        ? 'Пока ничего не отобрано. Открой «Новые» и жми «Беру» на понравившихся.'
                        : 'Здесь пусто.'}
              </p>
            )}
          </section>

          {/* Кнопки под списком: когда решил по последнему ролику, ты как раз здесь.
              Сначала расчёт цены, и только под ним — сам анализ. */}
          {filter === 'new' && (fresh.length || readyToLaunch || launching) ? (
            <section className="mt-6 flex flex-col items-center gap-3 rounded-3xl bg-panel p-5 text-center">
              {launching ? null : shownEstimate ? (
                <EstimatePanel estimate={shownEstimate} />
              ) : (
                <button
                  onClick={prepareAnalysis}
                  disabled={!readyToLaunch || busy === 'estimate'}
                  className="pop rounded-full bg-panel-soft px-8 py-3.5 font-display text-base font-bold"
                >
                  {busy === 'estimate' ? 'Считаю…' : 'Подготовить к анализу'}
                </button>
              )}
              {shownEstimate && !launching ? (
                <button
                  onClick={launchAnalysis}
                  className="pop rounded-full bg-accent px-8 py-3.5 font-display text-base font-bold text-panel"
                >
                  Провести анализ
                </button>
              ) : null}
              <span className="text-sm text-muted">
                {launching
                  ? progress || 'Не закрывай вкладку, пока идёт анализ'
                  : !readyToLaunch
                    ? 'Отметь «Беру» хотя бы у одного ролика'
                    : fresh.length
                      ? `Отобрано ${readyToLaunch}, ещё ${fresh.length} без решения — без решения по ним анализ не начнётся`
                      : shownEstimate
                        ? 'Пока идёт анализ, не закрывай вкладку'
                        : `${readyToLaunch} ${plural(readyToLaunch, 'ролик', 'ролика', 'роликов')} в следующий файл: посчитаю, во что обойдётся`}
              </span>
            </section>
          ) : null}
        </>
      ) : null}

      {tab === 'accounts' ? (
        <section className="mt-4 space-y-2">
          {Object.values(project.accounts)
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
          {accountsCount === 0 ? (
            <p className="rounded-3xl bg-panel p-6 text-center text-muted">
              Авторов пока нет. Добавь их на вкладке «Ролики».
            </p>
          ) : null}
        </section>
      ) : null}

      {tab === 'keys' ? <KeysPanel /> : null}

      {tab === 'settings' ? (
        // key сбрасывает поля при смене проекта: иначе в них остаются значения
        // прошлого проекта и сохраняются в новый при уходе из поля.
        <section key={project.id} className="mt-4 rounded-3xl bg-panel p-5">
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
              onClick={() => {
                if (Object.keys(db.projects).length < 2) {
                  setError('Последний проект удалить нельзя')
                  return
                }
                if (window.confirm(`Удалить проект «${project.name}» со всеми роликами?`)) {
                  patchDb({ deleteProject: project.id }).then(setDb)
                }
              }}
              className="rounded-full px-3 py-1 text-sm text-muted hover:bg-accent-soft hover:text-warn"
            >
              Удалить проект
            </button>
          </div>
        </section>
      ) : null}
    </main>
  )
}

/** Вымышленный ник мог бы совпасть с настоящим, поэтому в демо ссылок нет. */
function AccountLink({ username, demo, className }: { username: string; demo?: boolean; className: string }) {
  if (demo) return <span className={className}>@{username}</span>
  return (
    <a
      href={`https://www.instagram.com/${username}/`}
      target="_blank"
      rel="noreferrer"
      className={`${className} hover:text-accent`}
    >
      @{username}
    </a>
  )
}

/** Меньше цента показываем честно, а не «$0.00». */
function usd(value: number): string {
  return value < 0.01 ? 'меньше $0,01' : `≈ $${value.toFixed(2).replace('.', ',')}`
}

/** Расчёт перед анализом: сколько уйдёт в каждый сервис и что останется на счету. */
function EstimatePanel({ estimate }: { estimate: Estimate }) {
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

function money(value: number): string {
  return value.toFixed(2).replace('.', ',')
}

/** За день бывает несколько сессий — без времени файлы не различить. */
function formatSessionTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return `${date.toLocaleDateString('ru-RU')} в ${date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}

function formatDay(iso: string): string {
  if (!iso) return 'любой даты'
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString('ru-RU')
}

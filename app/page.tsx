'use client'

import { useEffect, useMemo, useState } from 'react'
import { AccountLink } from './components/AccountLink'
import { AccountsTab } from './components/AccountsTab'
import { CollectPanel } from './components/CollectPanel'
import { DemoBanner } from './components/DemoBanner'
import { EstimatePanel } from './components/EstimatePanel'
import { KeysPanel } from './components/KeysPanel'
import { ReelRow } from './components/ReelRow'
import { SessionFiles } from './components/SessionFiles'
import { SettingsTab } from './components/SettingsTab'
import { Steps, type Step } from './components/Steps'
import {
  analyzeReel,
  checkScrape,
  createSession,
  downloadSession,
  fetchDb,
  fetchEstimate,
  patchDb,
  staleReels,
  startScrape,
  waitForScrape,
  type Estimate,
} from '@/lib/client'
import { pendingForSession } from '@/lib/export-md'
import { formatNumber, plural } from '@/lib/format'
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

  function resetDemo() {
    patchDb({ resetDemo: true }).then(setDb).catch((e: Error) => setError(e.message))
    setError('')
    setProgress('')
    setRunMessage('')
    setFilter('new')
    setTab('reels')
  }

  function deleteProject() {
    if (!db || !project) return
    if (Object.keys(db.projects).length < 2) {
      setError('Последний проект удалить нельзя')
      return
    }
    if (window.confirm(`Удалить проект «${project.name}» со всеми роликами?`)) {
      patchDb({ deleteProject: project.id }).then(setDb)
    }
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
  const steps: Step[] = [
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

      {project.demo ? <DemoBanner onCreate={createProject} onReset={resetDemo} /> : null}

      <Steps steps={steps} current={launching ? 2 : stage} launching={launching} />

      {progress && !launching && filter !== 'picked' ? (
        <p className="mt-3 rounded-2xl bg-panel p-3 text-sm font-semibold">{progress}</p>
      ) : null}

      <SessionFiles project={project} />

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
            <CollectPanel
              project={project}
              input={accountsInput}
              own={asOwn}
              running={Boolean(runId)}
              message={runMessage}
              skipped={skippedNow}
              onInput={setAccountsInput}
              onOwn={setAsOwn}
              onCollect={collect}
              onCollapse={stage !== 0 && !runId ? () => setCollectOpen(false) : undefined}
            />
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

      {tab === 'accounts' ? <AccountsTab project={project} apply={apply} /> : null}

      {tab === 'keys' ? <KeysPanel /> : null}

      {tab === 'settings' ? (
        // key сбрасывает поля при смене проекта: иначе в них остаются значения
        // прошлого проекта и сохраняются в новый при уходе из поля.
        <SettingsTab key={project.id} project={project} apply={apply} onDelete={deleteProject} />
      ) : null}
    </main>
  )
}

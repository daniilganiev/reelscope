import { shortcodeOf } from './accounts'
import type { ProfileInfo } from './apify'
import { demoProject } from './demo'
import { recalcProject } from './metrics'
import { newProject, type Database, type Project, type Reel, type ReelStatus, type RunLog, type Settings } from './types'

export type Patch = {
  projectId?: string
  marks?: { shortcode: string; status?: ReelStatus; note?: string }[]
  settings?: Partial<Settings>
  followers?: { account: string; value: number }[]
  own?: { account: string; value: boolean }[]
  removeAccount?: string
  createProject?: string
  renameProject?: string
  deleteProject?: string
  selectProject?: string
  resetDemo?: boolean
}

export function applyPatch(database: Database, patch: Patch): void {
  if (patch.createProject) {
    const created = newProject(patch.createProject)
    database.projects[created.id] = created
    database.activeProjectId = created.id
    return
  }

  if (patch.resetDemo) {
    const demo = demoProject()
    database.projects[demo.id] = demo
    database.activeProjectId = demo.id
    return
  }

  if (patch.deleteProject) {
    if (Object.keys(database.projects).length > 1) {
      delete database.projects[patch.deleteProject]
      if (!database.projects[database.activeProjectId]) {
        database.activeProjectId = Object.keys(database.projects)[0]
      }
    }
    return
  }

  if (patch.selectProject && database.projects[patch.selectProject]) {
    database.activeProjectId = patch.selectProject
    return
  }

  const project = database.projects[patch.projectId || database.activeProjectId]
  if (!project) return

  if (patch.renameProject) project.name = patch.renameProject

  for (const mark of patch.marks ?? []) {
    const reel = project.reels[mark.shortcode]
    if (!reel) continue
    if (mark.status) reel.status = mark.status
    if (mark.note !== undefined) reel.note = mark.note
  }

  // Подписчиков иногда приходится вбивать руками: без логина Instagram их скрывает.
  for (const entry of patch.followers ?? []) {
    const account = project.accounts[entry.account]
    if (!account) continue
    account.followers = entry.value > 0 ? entry.value : null
    account.followersSource = entry.value > 0 ? 'manual' : 'none'
  }

  for (const entry of patch.own ?? []) {
    const account = project.accounts[entry.account]
    if (account) account.isOwn = entry.value
  }

  if (patch.removeAccount) {
    delete project.accounts[patch.removeAccount]
    for (const [code, reel] of Object.entries(project.reels)) {
      if (reel.account === patch.removeAccount) delete project.reels[code]
    }
  }

  if (patch.settings) project.settings = { ...project.settings, ...patch.settings }

  // Метрики пересчитываем только там, где поменялись подписчики: у авторов
  // прошлых заходов ролики удалены, и пересчёт по остаткам исказил бы медиану.
  const changed = new Set((patch.followers ?? []).map((f) => f.account))
  if (changed.size) recalcProject(project, changed)
}

/** Вливает результат сбора в проект: новые ролики, свежие цифры, ошибки по авторам. */
export function mergeScrape(
  project: Project,
  runId: string,
  succeeded: boolean,
  items: Reel[],
  profiles: ProfileInfo[],
): RunLog {
  const log = project.runs.find((r) => r.id === runId)
  if (!log) throw new Error('Запуск не найден')
  // Проверка по таймеру могла сработать дважды: второй раз не вливаем.
  if (log.state !== 'running') return log

  const now = new Date().toISOString()
  let added = 0
  let updated = 0
  let foreign = 0

  for (const profile of profiles) {
    const existing = project.accounts[profile.username]
    project.accounts[profile.username] = {
      username: profile.username,
      followers: profile.followers ?? existing?.followers ?? null,
      followersSource: profile.followers ? 'apify' : (existing?.followersSource ?? 'none'),
      reelsCount: existing?.reelsCount ?? 0,
      medianViews: existing?.medianViews ?? 0,
      avgViews: existing?.avgViews ?? 0,
      maxVirality: existing?.maxVirality ?? null,
      maxOutlier: existing?.maxOutlier ?? null,
      viralCount: existing?.viralCount ?? 0,
      lastReelAt: existing?.lastReelAt ?? null,
      isOwn: existing?.isOwn ?? false,
      feedScanned: existing?.feedScanned ?? false,
      scrapedAt: now,
      error: profile.error,
    }
  }

  const seen = new Set<string>()
  const asked = new Set(log.accounts)
  // Ролик, добавленный по прямой ссылке, берём независимо от автора.
  const askedReels = new Set(log.reelUrls.map(shortcodeOf).filter(Boolean))

  for (const reel of items) {
    // Совместные публикации приходят под ником соавтора. Это чужая лента,
    // в статистику запрошенного аккаунта она не входит.
    if (!asked.has(reel.account) && !askedReels.has(reel.shortcode)) {
      foreign += 1
      continue
    }
    seen.add(reel.account)

    const existing = project.reels[reel.shortcode]
    if (existing) {
      // Разметка и разбор пережили повторный сбор — обновляем только цифры и ссылки.
      project.reels[reel.shortcode] = {
        ...reel,
        // Собранные отдельно лучшие комментарии лента не затирает своими 10 последними.
        topComments:
          reel.topComments.length && !existing.commentsFetchedAt ? reel.topComments : existing.topComments,
        commentsFetchedAt: existing.commentsFetchedAt,
        followers: existing.followers,
        virality: existing.virality,
        outlier: existing.outlier,
        er: existing.er,
        status: existing.status,
        note: existing.note,
        transcript: existing.transcript,
        speech: existing.speech,
        visual: existing.visual,
        analyzedAt: existing.analyzedAt,
        firstSeenAt: existing.firstSeenAt,
        updatedAt: now,
      }
      updated += 1
    } else {
      project.reels[reel.shortcode] = reel
      added += 1
    }

    // Ролик по прямой ссылке выбран руками — сразу в «Беру», мимо отбора.
    const saved = project.reels[reel.shortcode]
    if (askedReels.has(reel.shortcode) && saved.status === 'new') saved.status = 'picked'
  }

  log.state = succeeded ? 'done' : 'failed'
  log.finishedAt = now
  log.reelsAdded = added
  log.reelsUpdated = updated
  log.errors = log.accounts
    .filter((name) => !seen.has(name))
    .map((name) => ({
      account: name,
      reason: 'Ролики не пришли: профиль закрыт, пуст, не существует или нет роликов за выбранный период',
    }))
  log.message = succeeded
    ? `Готово: ${added} новых, ${updated} обновлено` +
      (foreign ? `, ${foreign} пропущено как совместные публикации` : '') +
      (log.errors.length ? `. Ничего не пришло от ${log.errors.map((e) => `@${e.account}`).join(', ')}` : '')
    : 'Apify не смог собрать ролики. Подробности в личном кабинете Apify'

  // Автора, чью ленту сканировали раньше, по одному ролику из ссылки не
  // пересчитываем — его прежняя статистика честнее.
  recalcProject(
    project,
    new Set([...seen].filter((name) => log.accounts.includes(name) || !project.accounts[name]?.feedScanned)),
  )
  for (const name of seen) {
    const account = project.accounts[name]
    if (!account || !log.accounts.includes(name)) continue
    account.feedScanned = true
    if (log.own) account.isOwn = true
  }
  return log
}

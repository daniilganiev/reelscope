import { demoProject } from './demo'
import type { Database, Project } from './types'

/**
 * База лежит в IndexedDB браузера: у каждого посетителя своя, сервер её не
 * видит. localStorage не подходит — сбор по 30 авторам не влезает в его 5 МБ.
 */
const DB_NAME = 'reelscope'
const STORE = 'state'
const KEY = 'db'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(new Error('Браузер не даёт сохранить данные. Возможно, открыто приватное окно'))
  })
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const idb = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = idb.transaction(STORE, mode)
      const request = action(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(new Error('Не удалось сохранить данные: в браузере кончилось место'))
      tx.onerror = () => reject(new Error('Ошибка хранилища браузера'))
    })
  } finally {
    idb.close()
  }
}

function initialDatabase(): Database {
  const demo = demoProject()
  return { version: 1, projects: { [demo.id]: demo }, activeProjectId: demo.id, updatedAt: new Date().toISOString() }
}

export async function loadDb(): Promise<Database> {
  const saved = await run<Database | undefined>('readonly', (store) => store.get(KEY))
  return saved && Object.keys(saved.projects).length ? saved : initialDatabase()
}

// Записи приходят пачками (отметил ролики, тут же запустил разбор), поэтому
// читаем-меняем-пишем по очереди, иначе последняя запись затрёт предыдущую.
let queue: Promise<unknown> = Promise.resolve()

export function updateDb<T>(mutate: (db: Database) => T): Promise<T> {
  const next = queue.then(async () => {
    const db = await loadDb()
    const result = mutate(db)
    db.updatedAt = new Date().toISOString()
    await run('readwrite', (store) => store.put(db, KEY))
    return result
  })
  queue = next.catch(() => undefined)
  return next
}

export function pickProject(db: Database, projectId: string): Project {
  const project = db.projects[projectId]
  if (!project) throw new Error('Проект не найден')
  return project
}

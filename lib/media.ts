export class MediaError extends Error {}

/** Groq принимает до 25 МБ, а тяжёлое видео перед разбором сжимаем. */
export const AUDIO_LIMIT = 24 * 1024 * 1024
export const VIDEO_LIMIT = 90 * 1024 * 1024

/**
 * Адрес файла присылает браузер, поэтому качаем только с серверов Instagram:
 * иначе через этот маршрут можно было бы ходить по любым адресам от имени сервера.
 */
function assertInstagramCdn(url: string): void {
  const parsed = URL.canParse(url) ? new URL(url) : null
  const allowed = parsed?.protocol === 'https:' && /\.(cdninstagram\.com|fbcdn\.net)$/.test(parsed.hostname)
  if (!allowed) throw new MediaError('Ссылка на файл ведёт не на Instagram')
}

/**
 * Ссылки на файлы в CDN Instagram живут несколько часов и подписаны. Если
 * выгрузка старая, скачивание вернёт 403 — аккаунт нужно собрать заново.
 */
export async function fetchMedia(url: string | null, limit: number, what: string): Promise<Uint8Array> {
  if (!url) throw new MediaError(`У ролика нет ссылки на ${what} — пересобери аккаунт`)

  assertInstagramCdn(url)

  const res = await fetch(url, {
    cache: 'no-store',
    redirect: 'error',
    headers: {
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
      accept: '*/*',
    },
  })

  if (res.status === 403 || res.status === 410) {
    throw new MediaError('Ссылка протухла — пересобери аккаунт и повтори')
  }
  if (!res.ok) {
    throw new MediaError(`Не удалось скачать ${what}: ${res.status}`)
  }

  const declared = Number(res.headers.get('content-length') || 0)
  if (declared > limit) {
    throw new MediaError(
      `Файл слишком тяжёлый (${Math.round(declared / 1048576)} МБ при пределе ${Math.round(limit / 1048576)} МБ)`,
    )
  }

  const buffer = new Uint8Array(await res.arrayBuffer())
  if (buffer.byteLength > limit) {
    throw new MediaError(
      `Файл слишком тяжёлый (${Math.round(buffer.byteLength / 1048576)} МБ при пределе ${Math.round(limit / 1048576)} МБ)`,
    )
  }
  if (buffer.byteLength < 1024) {
    throw new MediaError(`Вместо ${what} пришёл пустой ответ`)
  }

  return buffer
}

/**
 * Ужимает ролик под лимит модели: 480 точек по короткой стороне и битрейт под
 * длительность. Для разбора кадров этого хватает — текст на экране читается.
 */
export async function compressVideo(video: Uint8Array, limit: number, durationSec: number | null): Promise<Uint8Array> {
  const { default: ffmpegPath } = await import('ffmpeg-static')
  if (!ffmpegPath) throw new MediaError('ffmpeg не найден — сжать ролик не получится')

  const { execFile } = await import('node:child_process')
  const { promises: fs } = await import('node:fs')
  const os = await import('node:os')
  const path = await import('node:path')

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'reel-'))
  const input = path.join(dir, 'in.mp4')
  const output = path.join(dir, 'out.mp4')
  try {
    await fs.writeFile(input, video)
    // Запас 15% на контейнер и звук, звук отдельно 48 кбит/с.
    const seconds = durationSec && durationSec > 0 ? durationSec : 60
    const videoKbps = Math.max(150, Math.floor(((limit * 8) / 1000 / seconds) * 0.85) - 48)
    await new Promise<void>((resolve, reject) => {
      execFile(
        ffmpegPath,
        [
          '-y', '-i', input,
          '-vf', "scale='if(gt(iw,ih),-2,480)':'if(gt(iw,ih),480,-2)'",
          '-c:v', 'libx264', '-preset', 'veryfast', '-b:v', `${videoKbps}k`, '-maxrate', `${videoKbps}k`,
          '-bufsize', `${videoKbps * 2}k`,
          '-c:a', 'aac', '-b:a', '48k', '-ac', '1',
          '-movflags', '+faststart',
          output,
        ],
        { timeout: 120_000 },
        (error) => (error ? reject(new MediaError(`Не удалось сжать ролик: ${error.message.slice(0, 200)}`)) : resolve()),
      )
    })
    return new Uint8Array(await fs.readFile(output))
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
}

export function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64')
}

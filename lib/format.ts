export function formatNumber(value: number | null): string {
  if (value === null) return '—'
  return value.toLocaleString('ru-RU').replace(/\s/g, ' ')
}

export function formatDate(iso: string): string {
  if (!iso) return '—'
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('ru-RU')
}

export function formatDay(iso: string): string {
  if (!iso) return 'любой даты'
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString('ru-RU')
}

/** За день бывает несколько сессий — без времени файлы не различить. */
export function formatSessionTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return `${date.toLocaleDateString('ru-RU')} в ${date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`
}

/** Меньше цента показываем честно, а не «$0.00». */
export function usd(value: number): string {
  return value < 0.01 ? 'меньше $0,01' : `≈ $${value.toFixed(2).replace('.', ',')}`
}

export function money(value: number): string {
  return value.toFixed(2).replace('.', ',')
}

export function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}

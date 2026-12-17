import { NextResponse } from 'next/server'
import { apifyBalance, type ApifyBalance } from '@/lib/apify'
import { checkGroq } from '@/lib/groq'
import { readKeys } from '@/lib/keys'
import { openrouterBalance } from '@/lib/openrouter'

export const maxDuration = 30

/** null — ключ не вписан, проверять нечего. */
export type Check<T> = { ok: true; value: T } | { ok: false; error: string } | null

export type Balances = {
  apify: Check<ApifyBalance>
  groq: Check<null>
  openrouter: Check<number | null>
}

async function check<T>(key: string, request: (key: string) => Promise<T>): Promise<Check<T>> {
  if (!key) return null
  try {
    return { ok: true, value: await request(key) }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Сервис не ответил' }
  }
}

/** Проверка ключей и остатки на счетах. */
export async function GET(request: Request) {
  const keys = readKeys(request)
  const [apify, groq, openrouter] = await Promise.all([
    check(keys.apify, apifyBalance),
    check(keys.groq, checkGroq),
    check(keys.openrouter, openrouterBalance),
  ])
  return NextResponse.json({ apify, groq, openrouter } satisfies Balances)
}

import { describe, expect, it } from 'vitest'
import { alreadyCollected, parseInput, shortcodeOf } from '@/lib/accounts'
import { account, project } from './helpers'

describe('parseInput', () => {
  it('понимает ники, @ники и ссылки на профиль', () => {
    const { accounts } = parseInput('first\n@Second\nhttps://www.instagram.com/third/?hl=ru')
    expect(accounts).toEqual(['first', 'second', 'third'])
  })

  it('отличает ссылку на ролик от профиля и приводит её к одному виду', () => {
    const { accounts, reels } = parseInput('https://instagram.com/p/AbC_1-2/?igsh=1\nhttps://www.instagram.com/reel/AbC_1-2/')
    expect(accounts).toEqual([])
    expect(reels).toEqual(['https://www.instagram.com/reel/AbC_1-2/'])
    expect(shortcodeOf(reels[0])).toBe('AbC_1-2')
  })

  it('убирает повторы и мусор', () => {
    expect(parseInput('one, ONE; @one\n\nне ник\nhttps://instagram.com/explore/').accounts).toEqual(['one'])
  })
})

describe('alreadyCollected', () => {
  const known = project([], [
    account({ username: 'scanned', feedScanned: true }),
    account({ username: 'single', feedScanned: false }),
    account({ username: 'mine', feedScanned: true, isOwn: true }),
  ])

  it('пропускает только полностью собранные чужие ленты', () => {
    expect(alreadyCollected(known, ['scanned', 'single', 'mine', 'new'], false)).toEqual(['scanned'])
  })

  it('свои аккаунты собирает каждый раз', () => {
    expect(alreadyCollected(known, ['scanned'], true)).toEqual([])
  })
})

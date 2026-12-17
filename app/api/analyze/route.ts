import { NextResponse } from 'next/server'
import { fetchTopComments } from '@/lib/apify'
import { looksLikeSpeech, transcribe } from '@/lib/groq'
import { KeyError, readKeys } from '@/lib/keys'
import { AUDIO_LIMIT, VIDEO_LIMIT, fetchMedia } from '@/lib/media'
import type { Comment, Reel, SpeechKind } from '@/lib/types'
import { cleanTranscript, describeVideo } from '@/lib/vision'

export const maxDuration = 300

type Body = {
  reel?: Pick<Reel, 'shortcode' | 'videoUrl' | 'audioUrl' | 'durationSec' | 'originalAudio' | 'comments'>
  commentsPerReel?: number
  minWordsForSpeech?: number
}

export type Analysis = {
  transcript: string
  speech: SpeechKind
  visual: string
  /** null — собрать не вышло, остаются последние комментарии из ленты. */
  comments: Comment[] | null
  warning: string
}

/**
 * Разбирает один ролик за запрос: речь, видеоряд и лучшие комментарии. Браузер
 * идёт по списку последовательно, чтобы не упереться в лимит времени функции и
 * в минутные квоты Groq и OpenRouter. Сервер ничего не сохраняет.
 */
export async function POST(request: Request) {
  const { reel, commentsPerReel, minWordsForSpeech } = (await request.json()) as Body
  if (!reel || !/^[A-Za-z0-9_-]{1,40}$/.test(reel.shortcode ?? '')) {
    return NextResponse.json({ error: 'Не передан ролик' }, { status: 400 })
  }

  const keys = readKeys(request)
  const openrouter = { key: keys.openrouter, model: keys.model }
  const warnings: string[] = []

  // Без расшифровки или комментариев разбор ещё полезен, поэтому такие сбои —
  // предупреждения. А непринятый ключ сломает и все следующие ролики.
  async function attempt<T>(step: () => Promise<T>, fallback: string): Promise<T | null> {
    try {
      return await step()
    } catch (error) {
      if (error instanceof KeyError) throw error
      warnings.push(error instanceof Error ? error.message : fallback)
      return null
    }
  }

  try {
    if (!keys.openrouter) throw new KeyError('Нужен ключ OpenRouter: впиши его на вкладке «Ключи»')

    let speech: SpeechKind = 'silent'
    let transcript = ''
    // Ролик под чужой трек расшифровывать бессмысленно: распознаватель выдаст
    // слова песни за контент.
    if (reel.originalAudio) {
      speech = 'unknown'
      if (!keys.groq) {
        warnings.push('Ключа Groq нет, поэтому речь не расшифрована')
      } else {
        const result = await attempt(async () => {
          // Звуковая дорожка весит в разы меньше видео, а длинные ролики целиком в
          // лимит Groq не влезают. Видео качаем только если дорожки нет.
          const audio = await fetchMedia(reel.audioUrl || reel.videoUrl, AUDIO_LIMIT, 'аудио')
          return transcribe(keys.groq, audio, reel.shortcode)
        }, 'Не удалось расшифровать речь')
        if (result) {
          speech = looksLikeSpeech(result.text, Number(minWordsForSpeech) || 10) ? 'speech' : 'silent'
          if (speech === 'speech') transcript = await cleanTranscript(openrouter, result.text)
        }
      }
    }

    // Видеоряд разбираем у всех: у говорящих роликов в нём визуальный хук,
    // текст на экране и темп, которых нет в расшифровке.
    const visual = await attempt(async () => {
      const video = await fetchMedia(reel.videoUrl, VIDEO_LIMIT, 'видео')
      return describeVideo(openrouter, video, transcript, reel.durationSec)
    }, 'Не удалось описать видеоряд')

    // Комментарии — самое честное объяснение, почему ролик разошёлся: спор,
    // узнавание, вопросы.
    const limit = Math.min(200, Math.max(0, Math.round(Number(commentsPerReel)) || 0))
    let comments: Comment[] | null = reel.comments > 0 ? null : []
    if (reel.comments > 0 && limit > 0) {
      comments = await attempt(
        () => fetchTopComments(keys.apify, `https://www.instagram.com/reel/${reel.shortcode}/`, limit),
        'Не удалось собрать комментарии',
      )
    }

    // Ничего не вышло — это ошибка, а не разбор: ролик должен остаться в очереди.
    if (!visual && !transcript) throw new Error(warnings.join('. ') || 'Не удалось разобрать ролик')

    const analysis: Analysis = { transcript, speech, visual: visual ?? '', comments, warning: warnings.join('. ') }
    return NextResponse.json(analysis)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Не удалось разобрать ролик'
    return NextResponse.json({ error: message }, { status: error instanceof KeyError ? 401 : 502 })
  }
}

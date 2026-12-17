**English** · [Русский](README.ru.md)

# Reelscope

[![CI](https://github.com/daniilganiev/reelscope/actions/workflows/ci.yml/badge.svg)](https://github.com/daniilganiev/reelscope/actions/workflows/ci.yml)

A tool for content producers. It finds Instagram Reels that got far more views than their author has followers and breaks down why they took off. The result is a single `.md` file to write new scripts from.

**[Open the demo](https://reelscope-livid.vercel.app)** — it works right away, no keys or sign-up. The interface is in Russian.

## Screens

<table>
<tr>
<td width="50%" align="center"><img src="docs/screens/01-pick.png" width="100%" alt="Picking viral Reels"><br><sub>Picking viral Reels</sub></td>
<td width="50%" align="center"><img src="docs/screens/02-analysis.png" width="100%" alt="Reel breakdown"><br><sub>Reel breakdown</sub></td>
</tr>
</table>

<table>
<tr>
<td width="33%" align="center"><img src="docs/screens/03-estimate.png" width="100%" alt="Cost estimate"><br><sub>Cost estimate</sub></td>
<td width="33%" align="center"><img src="docs/screens/04-settings.png" width="100%" alt="Settings"><br><sub>Settings</sub></td>
<td width="34%" align="center"><img src="docs/screens/05-keys.png" width="100%" alt="Your own keys"><br><sub>Your own keys</sub></td>
</tr>
</table>

## Why

Finding out what works in a niche usually means scrolling through dozens of profiles, comparing views with follower counts and rewatching videos with a notebook. Reelscope takes over the routine and leaves the choice of Reels to a person.

1. **Collect.** Paste up to 30 profiles, and the tool gathers their Reels and follower counts.
2. **Pick.** Only the Reels that took off are shown. Keep or skip each one.
3. **Analyze.** It transcribes the speech, describes the video (hook, structure, on-screen text, editing, reusable formula) and collects the most liked comments.
4. **Export.** Everything goes into one `.md` file.

## Try it

The first visit opens a demo with fictional authors. You can go from picking Reels to a finished file without any keys.

To work with real Reels, create a project and add your keys on the «Ключи» (Keys) tab:

| Service | Used for | Required |
|---|---|---|
| [Apify](https://console.apify.com/settings/integrations) | Reels, follower counts, comments | yes |
| [OpenRouter](https://openrouter.ai/settings/keys) | video breakdown, with a choice of models | yes |
| [Groq](https://console.groq.com/keys) | speech transcription | optional |

Before each analysis the tool shows an estimated cost and your remaining balances.

## Run locally

Requires [Node.js](https://nodejs.org) 20.9 or newer.

```
npm install
npm run dev
```

Open `http://localhost:3000`. No environment variables are needed.

## Keys and data

- Keys are kept in `localStorage`, projects and Reels in IndexedDB. Everything stays in the visitor's browser.
- During collection and analysis the keys are sent to the server in request headers, and the server passes them on to the services. It stores nothing.
- The server downloads media only from Instagram hosts, so it cannot be used as an open proxy.

## Decisions that save time and money

- **Each profile is collected once.** Authors already in the project are flagged before the run and left out of it.
- **The audio track is transcribed, not the video.** It is much smaller and fits Groq's limit.
- **Reels set to someone else's music are not transcribed.** Otherwise the lyrics would end up in the file as the author's speech.
- **Virality is measured against followers.** If the count is hidden, the author's median views are used instead.
- **Heavy videos are compressed with ffmpeg,** because OpenRouter does not accept large files.
- **If the chosen model does not respond,** free fallback models take over.

## How it is built

Next.js 16, React 19, TypeScript, Tailwind CSS 4. There is no database.

- `app/page.tsx` — the interface; `app/components` — its panels and tabs
- `app/api/scrape` — starts a collection run and reads the results
- `app/api/analyze` — analyzes a single Reel
- `app/api/balance` — checks keys and balances
- `lib/apify.ts`, `lib/groq.ts`, `lib/openrouter.ts` — external services
- `lib/metrics.ts` — virality, deviation from the median, filters
- `lib/storage.ts`, `lib/mutations.ts` — browser storage and changes to it
- `lib/export-md.ts` — the final file
- `lib/demo.ts` — demo data
- `tests` — metrics, link parsing, merging runs and the final file; run with `npm test`

## License

[MIT](LICENSE)

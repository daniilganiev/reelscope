import type { Metadata } from 'next'
import { Manrope, Unbounded } from 'next/font/google'
import './globals.css'

const manrope = Manrope({
  variable: '--font-manrope',
  subsets: ['latin', 'cyrillic'],
})

const unbounded = Unbounded({
  variable: '--font-unbounded',
  subsets: ['latin', 'cyrillic'],
  weight: ['500', '700', '800'],
})

const title = 'Reelscope'
const description = 'Находит залетевшие Reels и разбирает, почему они набрали просмотры'

export const metadata: Metadata = {
  metadataBase: new URL('https://reelscope-livid.vercel.app'),
  title,
  description,
  openGraph: { title, description, url: '/', siteName: title, locale: 'ru_RU', type: 'website' },
  twitter: { card: 'summary_large_image', title, description },
}

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="ru" className={`${manrope.variable} ${unbounded.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  )
}

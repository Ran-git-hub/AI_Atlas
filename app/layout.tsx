import type { Metadata, Viewport } from 'next'
import { Geist, Geist_Mono } from 'next/font/google'
import { SpeedInsights } from '@vercel/speed-insights/next'
import { ClientAnalytics } from '@/components/client-analytics'
import { AnnouncementBar } from '@/components/announcement-bar'
import { getCachedAnnouncementContent } from '@/lib/data-announcement'
import { jsonLdProps, siteSchema } from '@/lib/structured-data'
import './globals.css'

const _geist = Geist({ subsets: ["latin"] });
const _geistMono = Geist_Mono({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: 'AI Atlas - Daily updates on real-world AI Signals and Use Cases worldwide',
  description: 'Explore leading AI applications worldwide and discover how artificial intelligence is transforming the world',
  generator: 'v0.app',
  metadataBase: new URL('https://ai-atlas.app'),
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: 'https://ai-atlas.app',
    siteName: 'AI Atlas',
    title: 'AI Atlas — Daily updates on real-world AI Signals and Use Cases worldwide',
    description: 'Daily updates on real-world AI Signals and Use Cases worldwide.',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'AI Atlas — Daily updates on real-world AI Signals and Use Cases worldwide',
    description: 'Daily updates on real-world AI Signals and Use Cases worldwide.',
  },
  alternates: {
    canonical: 'https://ai-atlas.app',
  },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      {
        url: '/icon-light-32x32.png',
        media: '(prefers-color-scheme: light)',
      },
      {
        url: '/icon-dark-32x32.png',
        media: '(prefers-color-scheme: dark)',
      },
      {
        url: '/icon.svg',
        type: 'image/svg+xml',
      },
    ],
    apple: '/apple-icon.png',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const announcement = await getCachedAnnouncementContent()
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="font-sans antialiased" suppressHydrationWarning>
        <script {...jsonLdProps(siteSchema())} />
        <AnnouncementBar content={announcement} />
        {children}
        <ClientAnalytics />
        <SpeedInsights />
      </body>
    </html>
  )
}

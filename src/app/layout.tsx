import type { Metadata, Viewport } from 'next'
import './globals.css'

export const metadata: Metadata = {
  // Each page sets its own title, such as a client's name; the tab then reads "Brewline Cafés · Taqtics".
  title: { default: 'Taqtics Implementation', template: '%s · Taqtics' },
  description: 'Onboarding from signed COF to Go-Live Report: plans, client inputs and handovers.',
  applicationName: 'Taqtics Implementation',
  manifest: '/manifest.json',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '48x48' },
      { url: '/icons/icon.svg', type: 'image/svg+xml' },
    ],
    apple: '/icons/apple-touch-icon.png',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Implementation',
  },
  // Internal workspace: keep it out of search results.
  robots: { index: false, follow: false },
}

export const viewport: Viewport = {
  themeColor: '#f5f5f7',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}

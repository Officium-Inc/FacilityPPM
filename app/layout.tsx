import type { Metadata } from 'next'
import TopProgressBar from '@/components/progress/TopProgressBar'
import './globals.css'

export const metadata: Metadata = {
  title: 'Tenant360',
  description: 'Tenant and property maintenance platform',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <body className="antialiased">
        <TopProgressBar />
        {children}
      </body>
    </html>
  )
}

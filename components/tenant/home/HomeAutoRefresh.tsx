'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

/**
 * Refreshes the Home's server data (approvals, costs, schedule) every minute while the page is visible, and when
 * the tab comes back. Background work: it does not show the top progress bar.
 */
export default function HomeAutoRefresh({ intervalMs = 60_000 }: { intervalMs?: number }) {
  const router = useRouter()

  useEffect(() => {
    let last = Date.now()
    const refresh = () => {
      if (document.visibilityState !== 'visible') return
      last = Date.now()
      router.refresh()
    }
    const timer = window.setInterval(refresh, intervalMs)
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - last > intervalMs / 2) refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [router, intervalMs])

  return null
}

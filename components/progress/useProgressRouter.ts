'use client'

import { useEffect, useMemo, useRef, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { progress } from '@/lib/progress/store'

type AppRouter = ReturnType<typeof useRouter>

/**
 * `useRouter()` that shows the top progress bar: `push`, `replace` and `refresh` run in a transition, and the
 * bar runs until the new page (or the refreshed server data) is on screen. Use it instead of `useRouter` in
 * client components.
 */
export function useProgressRouter(): AppRouter {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const started = useRef(false)

  useEffect(() => {
    if (isPending || !started.current) return
    started.current = false
    progress.navDone()
  }, [isPending])

  return useMemo<AppRouter>(() => {
    function track(action: () => void) {
      started.current = true
      progress.navStart()
      startTransition(action)
    }
    return {
      ...router,
      push: (href, options) => track(() => router.push(href, options)),
      replace: (href, options) => track(() => router.replace(href, options)),
      refresh: () => track(() => router.refresh()),
      back: () => {
        progress.navStart()
        router.back()
      },
      forward: () => {
        progress.navStart()
        router.forward()
      },
    }
  }, [router])
}

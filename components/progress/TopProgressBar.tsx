'use client'

import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { cn } from '@/lib/utils'
import { progress } from '@/lib/progress/store'
import { shouldTrackAnchorClick } from '@/lib/progress/links'
import { installFetchTracking } from '@/lib/progress/fetch'

/** Wait this long before showing the bar, so quick operations do not flash it. */
const SHOW_DELAY_MS = 120
/** Time to fill to 100% and fade out after the last task ends. */
const FINISH_MS = 450

type Phase = 'idle' | 'running' | 'finishing'

/** The path and query of the page on screen (hash excluded): back/forward to the same page is not a navigation. */
let committedLocation = ''

function locationKey(pathname: string, search: string) {
  return `${pathname}?${search.replace(/^\?/, '')}`
}

/** Ends the navigation task when the URL on screen changes (a navigation committed, or its loading state did). */
function NavigationEvents() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const key = locationKey(pathname ?? '', searchParams?.toString() ?? '')

  useEffect(() => {
    committedLocation = key
    progress.navDone()
  }, [key])

  return null
}

/**
 * Thin progress bar at the very top of the page (replaces the full-screen loader). It shows during page
 * navigation, server refreshes started through `useProgressRouter`, `/api` operations and uploads. It never
 * blocks the page: no overlay, `pointer-events: none`.
 */
export default function TopProgressBar() {
  const { active, fraction } = useSyncExternalStore(progress.subscribe, progress.getSnapshot, progress.getServerSnapshot)
  const pathname = usePathname() ?? ''
  const blue = pathname.startsWith('/provider') || pathname.startsWith('/org')

  const [phase, setPhase] = useState<Phase>('idle')
  const [width, setWidth] = useState(0)
  const delayTimer = useRef<number | undefined>(undefined)
  const finishTimer = useRef<number | undefined>(undefined)

  // Start navigations on link clicks and back/forward; count `/api` operations
  useEffect(() => {
    function onClick(event: MouseEvent) {
      const target = event.target instanceof Element ? event.target : null
      const anchor = target?.closest('a')
      if (!(anchor instanceof HTMLAnchorElement)) return
      const track = shouldTrackAnchorClick(
        {
          button: event.button,
          metaKey: event.metaKey,
          ctrlKey: event.ctrlKey,
          shiftKey: event.shiftKey,
          altKey: event.altKey,
          href: anchor.getAttribute('href'),
          target: anchor.getAttribute('target'),
          download: anchor.hasAttribute('download'),
          noProgress: Boolean(anchor.closest('[data-no-progress]')),
        },
        window.location.href,
      )
      if (track) progress.navStart()
    }

    function onPopState() {
      if (locationKey(window.location.pathname, window.location.search) !== committedLocation) progress.navStart()
    }

    document.addEventListener('click', onClick, true)
    window.addEventListener('popstate', onPopState)
    const uninstallFetch = installFetchTracking()
    return () => {
      document.removeEventListener('click', onClick, true)
      window.removeEventListener('popstate', onPopState)
      uninstallFetch()
    }
  }, [])

  // Show after a short delay; fill and fade out when the last task ends
  useEffect(() => {
    if (active) {
      window.clearTimeout(finishTimer.current)
      if (phase === 'running') return
      if (phase === 'finishing') {
        setWidth(8)
        setPhase('running')
        return
      }
      delayTimer.current = window.setTimeout(() => {
        setWidth(8)
        setPhase('running')
      }, SHOW_DELAY_MS)
      return () => window.clearTimeout(delayTimer.current)
    }

    window.clearTimeout(delayTimer.current)
    if (phase !== 'running') return
    setWidth(100)
    setPhase('finishing')
    finishTimer.current = window.setTimeout(() => {
      setPhase('idle')
      setWidth(0)
    }, FINISH_MS)
  }, [active, phase])

  // Determinate tasks set the width; otherwise creep toward 90%
  useEffect(() => {
    if (phase !== 'running') return
    if (fraction !== null) {
      setWidth((current) => Math.max(current, 10 + fraction * 85))
      return
    }
    const interval = window.setInterval(() => {
      setWidth((current) => (current >= 90 ? current : current + (90 - current) * 0.08))
    }, 250)
    return () => window.clearInterval(interval)
  }, [phase, fraction])

  useEffect(
    () => () => {
      window.clearTimeout(delayTimer.current)
      window.clearTimeout(finishTimer.current)
    },
    [],
  )

  return (
    <>
      <Suspense fallback={null}>
        <NavigationEvents />
      </Suspense>
      {phase !== 'idle' && (
        <div className="pointer-events-none fixed inset-x-0 top-0 z-[10000] h-[3px]" aria-hidden={phase === 'finishing'}>
          <div
            role="progressbar"
            aria-label="Loading"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={fraction !== null ? Math.round(width) : undefined}
            className={cn(
              'h-full rounded-r-full transition-[width,opacity] ease-out motion-reduce:transition-none',
              blue
                ? 'bg-blue-600 shadow-[0_0_8px_rgba(37,99,235,0.55)]'
                : 'bg-green-600 shadow-[0_0_8px_rgba(22,163,74,0.55)]',
              phase === 'finishing' ? 'opacity-0 duration-300 [transition-delay:0ms,150ms]' : 'opacity-100 duration-200',
            )}
            style={{ width: `${width}%` }}
          />
        </div>
      )}
    </>
  )
}

import { shouldTrackRequest } from './links'
import { progress, type ProgressStore } from './store'

const TRACKED = Symbol.for('tenant360.progressFetch')

type TrackedFetch = typeof fetch & { [TRACKED]?: true }

/**
 * Shows the top progress bar while same-origin `/api/*` requests that change something are in flight (see
 * `shouldTrackRequest`). Installed once by the top progress bar; returns a function that restores `fetch`.
 */
export function installFetchTracking(store: ProgressStore = progress): () => void {
  if (typeof window === 'undefined') return () => {}
  const current = window.fetch as TrackedFetch
  if (current[TRACKED]) return () => {}

  const original = current.bind(window)
  const tracked: TrackedFetch = async (input, init) => {
    if (!shouldTrackRequest(input, init, window.location.origin)) return original(input, init)
    const task = store.begin('op')
    try {
      return await original(input, init)
    } finally {
      task.done()
    }
  }
  tracked[TRACKED] = true
  window.fetch = tracked

  return () => {
    if (window.fetch === tracked) window.fetch = current
  }
}

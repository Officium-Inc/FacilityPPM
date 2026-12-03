/**
 * Which clicks and requests start the top progress bar (pure, client-safe).
 */

export interface AnchorClick {
  button: number
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
  /** The anchor's raw `href` attribute. */
  href: string | null
  target: string | null
  /** The anchor has a `download` attribute. */
  download: boolean
  /** The anchor (or an ancestor) opted out with `data-no-progress`. */
  noProgress: boolean
}

function parseUrl(value: string, base: string) {
  try {
    return new URL(value, base)
  } catch {
    return null
  }
}

/**
 * Whether a click on an anchor starts an in-app navigation that the bar should show: a plain left click on a
 * same-origin page link that changes the path or the query. Downloads, new tabs, other sites, `mailto:`/`tel:`,
 * `/api/*` links (PDFs and files open without a page navigation) and hash-only links are ignored, so the bar is
 * never left waiting for a navigation that does not happen.
 */
export function shouldTrackAnchorClick(click: AnchorClick, currentHref: string): boolean {
  if (click.button !== 0) return false
  if (click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return false
  if (click.download || click.noProgress) return false
  if (click.target && click.target !== '_self') return false
  if (!click.href || click.href.startsWith('#')) return false

  const current = parseUrl(currentHref, currentHref)
  const next = parseUrl(click.href, currentHref)
  if (!current || !next) return false
  if (next.protocol !== 'http:' && next.protocol !== 'https:') return false
  if (next.origin !== current.origin) return false
  if (next.pathname === '/api' || next.pathname.startsWith('/api/')) return false
  return next.pathname !== current.pathname || next.search !== current.search
}

/** Header a request sets to stay off the bar (autosave, read tracking and other background calls). */
export const NO_PROGRESS_HEADER = 'x-no-progress'

/**
 * Whether a `fetch` call counts as an operation for the bar: a same-origin `/api/*` request that changes
 * something (not GET or HEAD) and has not opted out with the `x-no-progress` header. Page data (RSC) requests
 * and Supabase calls are never `/api/*` on this origin, so they are not counted.
 */
export function shouldTrackRequest(input: RequestInfo | URL, init: RequestInit | undefined, origin: string): boolean {
  const request = typeof Request !== 'undefined' && input instanceof Request ? input : null
  const method = (init?.method ?? request?.method ?? 'GET').toUpperCase()
  if (method === 'GET' || method === 'HEAD') return false

  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : request?.url ?? ''
  const url = parseUrl(raw, origin)
  if (!url || url.origin !== origin) return false
  if (url.pathname !== '/api' && !url.pathname.startsWith('/api/')) return false

  const headers = new Headers(init?.headers ?? request?.headers)
  return headers.get(NO_PROGRESS_HEADER) !== '1'
}

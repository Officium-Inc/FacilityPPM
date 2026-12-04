/** Escaping for text placed into HTML (emails). Client-safe. */

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

/** Escapes text for HTML element content and attribute values. */
export function escapeHtml(value: string | null | undefined) {
  return (value ?? '').replace(/[&<>"']/g, (char) => HTML_ESCAPES[char])
}

/** Escaped text with line breaks kept as <br>. */
export function escapeMultiline(value: string | null | undefined) {
  return escapeHtml(value).replace(/\r?\n/g, '<br>')
}

/** A URL for an href: only http(s) and mailto links, escaped; anything else becomes '#'. */
export function safeHref(value: string | null | undefined) {
  const url = (value ?? '').trim()
  return /^(https?:\/\/|mailto:)/i.test(url) ? escapeHtml(url) : '#'
}

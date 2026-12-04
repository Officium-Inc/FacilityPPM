import { createHash, timingSafeEqual } from 'node:crypto'

/** Shortest secret accepted for the scheduler (the route refuses every call with a shorter one). */
export const MIN_CRON_SECRET_LENGTH = 32

function digest(value: string) {
  return createHash('sha256').update(value).digest()
}

/**
 * Whether an `Authorization: Bearer <secret>` header carries the scheduler secret (`CRON_SECRET`). Constant-time
 * comparison of hashes, so neither the length nor the content leaks through timing.
 */
export function isValidCronAuthorization(header: string | null | undefined, secret: string | null | undefined) {
  if (!secret || secret.length < MIN_CRON_SECRET_LENGTH) return false
  const match = /^Bearer\s+(.+)$/i.exec(header?.trim() ?? '')
  if (!match) return false
  return timingSafeEqual(digest(match[1].trim()), digest(secret))
}

'use client'

import { useEffect } from 'react'

/** Marks the announcement read when its own page is opened (in the browser, never during prefetch). */
export default function AnnouncementSeen({ slug, id }: { slug: string; id: string }) {
  useEffect(() => {
    void fetch(`/api/properties/${encodeURIComponent(slug)}/announcements/reads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-no-progress': '1' },
      body: JSON.stringify({ ids: [id] }),
    }).catch(() => undefined)
  }, [slug, id])
  return null
}

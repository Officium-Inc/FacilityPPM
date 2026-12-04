import { FileSpreadsheet, FileText, Image as ImageIcon, Paperclip } from 'lucide-react'
import type { ClientAttachment } from '@/lib/announcements/types'

export function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function iconFor(mime: string) {
  if (mime.startsWith('image/')) return ImageIcon
  if (mime.includes('sheet') || mime.includes('excel')) return FileSpreadsheet
  if (mime === 'application/pdf' || mime.includes('word')) return FileText
  return Paperclip
}

/** An announcement's file attachments (downloads through the authenticated file route). */
export default function AttachmentList({ attachments, actions }: { attachments: ClientAttachment[]; actions?: (attachment: ClientAttachment) => React.ReactNode }) {
  const files = attachments.filter((attachment) => attachment.kind === 'attachment')
  if (files.length === 0) return null
  return (
    <ul className="flex flex-wrap gap-2">
      {files.map((attachment) => {
        const Icon = iconFor(attachment.mimeType)
        return (
          <li key={attachment.id} className="flex items-center gap-1 rounded-lg border border-gray-200 bg-gray-50 pr-1">
            <a
              href={attachment.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-w-0 items-center gap-2 px-3 py-1.5 text-xs text-gray-700 hover:text-green-700"
            >
              <Icon className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
              <span className="max-w-[14rem] truncate font-medium">{attachment.name}</span>
              <span className="shrink-0 text-gray-400">{formatFileSize(attachment.size)}</span>
            </a>
            {actions?.(attachment)}
          </li>
        )
      })}
    </ul>
  )
}

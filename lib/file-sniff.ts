/**
 * The real type of an uploaded file, from its first bytes (never trust the browser's content type). SVG and HTML
 * are never accepted: they can carry scripts. Pure; Buffer only.
 */

export type SniffedFile =
  | { kind: 'image'; mime: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp' | 'image/avif'; ext: string }
  | { kind: 'pdf'; mime: 'application/pdf'; ext: 'pdf' }
  | { kind: 'office'; mime: string; ext: 'docx' | 'xlsx' | 'doc' | 'xls' }

const OFFICE_MIME = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
} as const

function startsWith(buffer: Buffer, bytes: number[], offset = 0) {
  return buffer.length >= offset + bytes.length && bytes.every((byte, index) => buffer[offset + index] === byte)
}

function extensionOf(fileName: string) {
  return (fileName.split('.').pop() ?? '').toLowerCase()
}

export function sniffFile(buffer: Buffer, fileName: string): SniffedFile | null {
  if (startsWith(buffer, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { kind: 'pdf', mime: 'application/pdf', ext: 'pdf' }
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return { kind: 'image', mime: 'image/jpeg', ext: 'jpg' }
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { kind: 'image', mime: 'image/png', ext: 'png' }
  if (startsWith(buffer, [0x47, 0x49, 0x46, 0x38])) return { kind: 'image', mime: 'image/gif', ext: 'gif' }
  if (startsWith(buffer, [0x52, 0x49, 0x46, 0x46]) && startsWith(buffer, [0x57, 0x45, 0x42, 0x50], 8)) {
    return { kind: 'image', mime: 'image/webp', ext: 'webp' }
  }
  if (startsWith(buffer, [0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66], 4)) return { kind: 'image', mime: 'image/avif', ext: 'avif' }

  const ext = extensionOf(fileName)
  // Office files: a ZIP container (docx, xlsx) or an OLE compound file (doc, xls); the extension picks which
  if (startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]) && (ext === 'docx' || ext === 'xlsx')) return { kind: 'office', mime: OFFICE_MIME[ext], ext }
  if (startsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]) && (ext === 'doc' || ext === 'xls')) {
    return { kind: 'office', mime: OFFICE_MIME[ext], ext }
  }
  return null
}

/** A file name safe to show and to offer as a download name. */
export function cleanFileName(name: string, fallback = 'file') {
  const cleaned = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200)
  return cleaned || fallback
}

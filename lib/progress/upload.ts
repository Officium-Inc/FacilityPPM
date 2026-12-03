import { progress } from './store'

export interface UploadResult<T = unknown> {
  ok: boolean
  status: number
  /** The parsed JSON body, or null when the response had none. */
  data: T | null
}

export interface UploadOptions {
  /** Upload progress, 0–1 (only when the browser can measure it). */
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
  method?: 'POST' | 'PUT'
}

/**
 * Sends `body` with XMLHttpRequest so the upload reports real progress: the top bar shows it as determinate
 * progress and `onProgress` can drive a progress bar next to the file. Resolves like a JSON `fetch`; rejects on
 * network errors and when aborted.
 */
export function uploadWithProgress<T = unknown>(url: string, body: FormData, options: UploadOptions = {}): Promise<UploadResult<T>> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new DOMException('The upload was cancelled.', 'AbortError'))
      return
    }

    const xhr = new XMLHttpRequest()
    const task = progress.begin('op', { determinate: true })
    const abort = () => xhr.abort()

    function finish() {
      task.done()
      options.signal?.removeEventListener('abort', abort)
    }

    xhr.open(options.method ?? 'POST', url)
    xhr.responseType = 'text'
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable || event.total <= 0) return
      const fraction = event.loaded / event.total
      task.set(fraction)
      options.onProgress?.(fraction)
    }
    xhr.onload = () => {
      finish()
      let data: T | null = null
      try {
        data = xhr.responseText ? (JSON.parse(xhr.responseText) as T) : null
      } catch {
        data = null
      }
      resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, data })
    }
    xhr.onerror = () => {
      finish()
      reject(new Error('Network error while uploading.'))
    }
    xhr.onabort = () => {
      finish()
      reject(new DOMException('The upload was cancelled.', 'AbortError'))
    }
    options.signal?.addEventListener('abort', abort, { once: true })
    xhr.send(body)
  })
}

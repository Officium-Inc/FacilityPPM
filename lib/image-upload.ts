import sharp from 'sharp'

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']

// Images are converted to WebP at 80% quality, max 1920px on the longest side
const IMAGE_MAX_PX = 1920
const IMAGE_QUALITY = 80

export async function optimizeImage(raw: Buffer) {
  return sharp(raw)
    .rotate() // auto-orient from EXIF
    .resize(IMAGE_MAX_PX, IMAGE_MAX_PX, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: IMAGE_QUALITY })
    .toBuffer()
}

/** PDF renderers cannot embed WebP, so photos are converted to a small JPEG first. */
export async function toPdfJpeg(raw: Buffer, maxPx = 900) {
  return sharp(raw)
    .rotate()
    .resize(maxPx, maxPx, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 75 })
    .toBuffer()
}

// Report logos (Report Settings) are stored as PNG, which keeps transparency and embeds in PDFs
const LOGO_MAX_WIDTH = 1200
const LOGO_MAX_HEIGHT = 400

/** Normalizes an uploaded logo: auto-oriented PNG within 1200 x 400 px. Throws unless it is a PNG, JPEG or WebP image. */
export async function prepareReportLogo(raw: Buffer) {
  const image = sharp(raw)
  // The browser's MIME type is only a hint: check the content (no SVG or other formats)
  const { format } = await image.metadata()
  if (format !== 'png' && format !== 'jpeg' && format !== 'webp') throw new Error('Unsupported image format')
  return image
    .rotate()
    .resize(LOGO_MAX_WIDTH, LOGO_MAX_HEIGHT, { fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer()
}

/** A stored logo as a PNG for the PDF, with its pixel size (the PDF fits it into the letterhead). */
export async function toPdfLogo(raw: Buffer) {
  const { data, info } = await sharp(raw)
    .resize(600, 200, { fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

/** A plain grey picture standing in for report photos in the sample PDF (Report Settings preview). */
export async function samplePhotoJpeg() {
  return sharp({ create: { width: 448, height: 336, channels: 3, background: '#e5e7eb' } })
    .jpeg({ quality: 70 })
    .toBuffer()
}

/** Images of document form templates (D38): PNG, so the browser and the PDF (no WebP) show the same file. */
export async function toFormImagePng(raw: Buffer, maxPx = 1600) {
  return sharp(raw)
    .rotate()
    .resize(maxPx, maxPx, { fit: 'inside', withoutEnlargement: true })
    .png({ compressionLevel: 9 })
    .toBuffer()
}

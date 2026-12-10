import fs from 'node:fs'
import path from 'node:path'
import { Font } from '@react-pdf/renderer'
import { FONTS, type FontFamily } from './document-style'

/**
 * The document form fonts in react-pdf (D38): the same TTF files the browser loads (public/fonts/forms), so text
 * takes the same room on paper as on screen. Server-only. next.config.mjs includes the folder in the functions.
 */

const missing = new Set<string>()
let registered = false

/** The folder of the font files (the repository's public/fonts/forms; process.cwd() is the app root). */
export function formFontDir() {
  return path.join(process.cwd(), 'public', 'fonts', 'forms')
}

/**
 * Registers the document fonts once per process. Hyphenation stays off (react-pdf hyphenates English words by
 * default, the browser doesn't), so lines break where they break on screen; the PDF modules already turn it off
 * (components/pdf/forms/primitives.tsx), this keeps it so when the fonts are registered first. A family whose files
 * are missing prints in Helvetica.
 */
export function ensureFormFonts() {
  if (registered) return
  registered = true
  Font.registerHyphenationCallback((word) => [word])
  const dir = formFontDir()
  for (const font of FONTS) {
    const file = (style: string) => path.join(dir, `${font.family}-${style}.ttf`)
    const files = { regular: file('Regular'), bold: file('Bold'), italic: file('Italic'), boldItalic: file('BoldItalic') }
    if (!Object.values(files).every((name) => fs.existsSync(name))) {
      console.error(`[forms] font files of ${font.family} are missing in ${dir}; it prints in Helvetica`)
      missing.add(font.family)
      continue
    }
    Font.register({
      family: font.family,
      fonts: [
        { src: files.regular, fontWeight: 'normal', fontStyle: 'normal' },
        { src: files.bold, fontWeight: 'bold', fontStyle: 'normal' },
        { src: files.italic, fontWeight: 'normal', fontStyle: 'italic' },
        { src: files.boldItalic, fontWeight: 'bold', fontStyle: 'italic' },
      ],
    })
  }
}

/** The family to print a document font with (Helvetica when its files were missing). */
export function pdfFontFamily(family: FontFamily) {
  return missing.has(family) ? 'Helvetica' : family
}

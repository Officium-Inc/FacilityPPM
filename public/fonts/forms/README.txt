Fonts of the document form editor (D38)
=======================================

The same files are used on screen (@font-face in app/globals.css) and in the PDF (lib/forms/pdf-fonts.ts registers
them with react-pdf), so text takes the same room in the editor, on the tenant's screen and in the PDF. The catalog
(ids, labels, files) is FONTS in lib/forms/document-style.ts. next.config.mjs includes this folder in the serverless
functions that render PDFs.

Static TTF files (Regular, Bold, Italic, BoldItalic), unmodified, all under the SIL Open Font License 1.1
(OFL-<Family>.txt beside them):

  Arimo    metric-compatible with Arial            googlefonts/Arimo  4a6255f269916ae7ad3fc2706b0935e7621396b8  fonts/ttf/
  Carlito  metric-compatible with Calibri          google/fonts       1179807583d55291a13604e30b6affd988d08bb4  ofl/carlito/
  Tinos    metric-compatible with Times New Roman  google/fonts       1179807583d55291a13604e30b6affd988d08bb4  ofl/tinos/
           (licence text from googlefonts/tinos 4106aab86ddefe26d58a69745e04ae9479d22993, OFL.txt)
  Caladea  metric-compatible with Cambria          google/fonts       1179807583d55291a13604e30b6affd988d08bb4  ofl/caladea/
  Cousine  metric-compatible with Courier New      google/fonts       1179807583d55291a13604e30b6affd988d08bb4  ofl/cousine/

Downloaded 2026-12-10. Google Fonts publishes Arimo only as a variable font, which react-pdf cannot use, so Arimo comes
from its upstream repository's static build.

Coverage: every family has Latin with accents (e.g. ñ). Caladea has no peso sign (₱); the other four do.

To update: download the same file names from a newer pinned commit, check them (static, not variable), and update the
commits above.

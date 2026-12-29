// Mette sotto ogni marcatore `<!-- screenshot: id | route | ruolo | didascalia -->` l'immagine
// src/assets/screenshot/<id>.png, se il PNG esiste, e la toglie se il PNG non c'è più (STILE.md §8).
// L'immagine è una riga Markdown `![didascalia](percorso relativo)` subito dopo il marcatore, che
// Astro ottimizza nel build. Lo script è idempotente: rilanciarlo non cambia niente.
//
//   node scripts/screenshot-immagini.mjs            scrive le pagine
//   node scripts/screenshot-immagini.mjs --check    exit 1 se una pagina va aggiornata
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DOCS = join(ROOT, 'src', 'content', 'docs')
const SCREENSHOTS = join(ROOT, 'src', 'assets', 'screenshot')
const MARKER = /^<!--\s*screenshot:\s*(.+?)\s*-->\s*$/
const IMAGE = /^!\[[^\]]*\]\([^)]*assets\/screenshot\/[^)]+\.png\)\s*$/
const check = process.argv.includes('--check')

const pages = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name)
  if (entry.isDirectory()) return pages(path)
  return /\.mdx?$/.test(entry.name) ? [path] : []
})

const imageLine = (page, id, caption) => {
  const url = relative(dirname(page), join(SCREENSHOTS, `${id}.png`)).split(sep).join('/')
  return `![${caption.replace(/[[\]]/g, '')}](${url})`
}

let changed = 0
let images = 0
for (const page of pages(DOCS)) {
  const lines = readFileSync(page, 'utf8').split('\n')
  const out = []
  for (let i = 0; i < lines.length; i += 1) {
    out.push(lines[i])
    const match = MARKER.exec(lines[i])
    if (!match) continue
    const [id, , , caption = ''] = match[1].split('|').map((part) => part.trim())
    // the image, if any, sits after one blank line below the marker
    const hasImage = lines[i + 1] === '' && IMAGE.test(lines[i + 2] ?? '')
    if (hasImage) i += 2
    if (id && existsSync(join(SCREENSHOTS, `${id}.png`))) {
      out.push('', imageLine(page, id, caption))
      images += 1
    }
  }
  const text = out.join('\n')
  if (text !== lines.join('\n')) {
    changed += 1
    if (check) console.error(`da aggiornare: ${relative(ROOT, page)}`)
    else writeFileSync(page, text)
  }
}
console.error(`${images} immagini nelle pagine, ${changed} pagine ${check ? 'da aggiornare' : 'aggiornate'}`)
if (check && changed) process.exit(1)

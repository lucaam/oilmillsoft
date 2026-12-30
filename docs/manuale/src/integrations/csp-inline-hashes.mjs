// Completa la CSP che Astro mette nel <meta> di ogni pagina (security.csp): Astro calcola gli hash
// dei suoi script e stili, non quelli degli script is:inline di Starlight (tema, ricerca, barra
// laterale). A fine build questa integrazione calcola l'hash di ogni <script> e <style> inline
// della pagina e aggiunge quelli che mancano, così nessun hash si scrive a mano e un aggiornamento
// di Starlight non rompe il manuale in silenzio. Il build fallisce su una pagina senza la CSP.
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const META = /(<meta http-equiv="content-security-policy" content=")([^"]*)(")/
const INLINE = { 'script-src': /<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g, 'style-src': /<style[^>]*>([\s\S]*?)<\/style>/g }

const hashOf = (text) => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`

export function completeCsp(html) {
  const meta = html.match(META)
  if (!meta) return null
  const directives = meta[2].split(';').map((part) => part.trim()).filter(Boolean)
  for (const [name, pattern] of Object.entries(INLINE)) {
    const hashes = [...new Set([...html.matchAll(pattern)].map((match) => match[1]).filter((body) => body.trim()).map(hashOf))]
    const index = directives.findIndex((directive) => directive.split(/\s+/)[0] === name)
    if (index < 0) {
      if (hashes.length) directives.push([name, "'self'", ...hashes].join(' '))
      continue
    }
    const sources = directives[index].split(/\s+/)
    directives[index] = [...sources, ...hashes.filter((hash) => !sources.includes(hash))].join(' ')
  }
  return html.replace(META, `$1${directives.join('; ')};$3`)
}

async function* htmlFiles(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* htmlFiles(path)
    else if (entry.name.endsWith('.html')) yield path
  }
}

export default function cspInlineHashes() {
  return {
    name: 'oilmill-csp-inline-hashes',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        let pages = 0
        for await (const file of htmlFiles(fileURLToPath(dir))) {
          const html = await readFile(file, 'utf8')
          const completed = completeCsp(html)
          if (completed === null) throw new Error(`Pagina senza CSP nel <meta>: ${file}`)
          if (completed !== html) await writeFile(file, completed)
          pages += 1
        }
        logger.info(`CSP completata con gli hash degli script e degli stili inline in ${pages} pagine`)
      },
    },
  }
}

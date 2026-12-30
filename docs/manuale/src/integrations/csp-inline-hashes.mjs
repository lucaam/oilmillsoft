// Completa la CSP che Astro mette nel <meta> di ogni pagina (security.csp): Astro calcola gli hash
// dei suoi script e stili, non quelli degli script is:inline di Starlight (tema, ricerca, barra
// laterale). A fine build questa integrazione calcola l'hash di ogni <script> e <style> inline
// della pagina e aggiunge quelli che mancano, così nessun hash si scrive a mano e un aggiornamento
// di Starlight non rompe il manuale in silenzio. Una CSP nel <meta> vale solo per quello che viene
// dopo: il meta va subito dopo <meta charset>, prima dello script del tema di Starlight. Il build
// fallisce su una pagina senza la CSP o con uno script o uno stile prima di lei.
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const META = /<meta http-equiv="content-security-policy" content="([^"]*)"\s*\/?>/
const CHARSET = /<meta charset="[^"]*"\s*\/?>/
const ACTIVE = /<script\b|<style\b|<link\b[^>]*rel="stylesheet"/i
const INLINE = { 'script-src': /<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script\s*>/gi, 'style-src': /<style[^>]*>([\s\S]*?)<\/style\s*>/gi }

const hashOf = (text) => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`

export function completeCsp(html) {
  const meta = html.match(META)
  if (!meta) return null
  const directives = meta[1].split(';').map((part) => part.trim()).filter(Boolean)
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
  const tag = `<meta http-equiv="content-security-policy" content="${directives.join('; ')};">`
  const rest = html.replace(META, '')
  const charset = rest.match(CHARSET)
  const at = charset ? charset.index + charset[0].length : rest.indexOf('>', rest.indexOf('<head')) + 1
  return rest.slice(0, at) + tag + rest.slice(at)
}

// The CSP of the <meta> covers only what comes after it: nothing that runs or styles before it.
export function activeBeforeCsp(html) {
  const head = html.slice(html.indexOf('<head'), html.indexOf('</head>'))
  const before = head.slice(0, head.search(META))
  return ACTIVE.test(before)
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
          if (activeBeforeCsp(completed)) throw new Error(`Uno script o uno stile prima della CSP nel <head>: ${file}`)
          if (completed !== html) await writeFile(file, completed)
          pages += 1
        }
        logger.info(`CSP completata con gli hash degli script e degli stili inline in ${pages} pagine`)
      },
    },
  }
}

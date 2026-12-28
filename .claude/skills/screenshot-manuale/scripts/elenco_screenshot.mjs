#!/usr/bin/env node
// Builds the capture list of the manual's screenshots (input of cattura-pagine) from the markers
// in the pages, and checks markers, docs/manuale/screenshot.json and the PNG files. No dependencies.
//
//   node elenco_screenshot.mjs [--manuale <docs/manuale>] [--mancanti | --id a,b] [--out <file.json>]
//                              [--uscita <dir>] [--rigoroso]
//
//   marker in a page (STILE.md §8):  <!-- screenshot: <id> | <route> | <ruolo> | <didascalia> -->
//   docs/manuale/screenshot.json (optional), extra fields by id:
//     {"<id>": {"viewport": "desktop|tablet|phone", "attendi": "<data-test-subj>",
//               "nascondi": ["<data-test-subj>"], "azioni": [...], "pagina_intera": true}}
//   --mancanti   only the ids without a PNG       --id a,b   only these ids
//   --out        write the list to a file (default: stdout)
//   --uscita     output folder of the PNGs, relative to the root of the checkout where the capture
//                runs (default: docs/manuale/src/assets/screenshot, i.e. the same checkout)
//   --rigoroso   missing and orphan PNGs are errors too (for a release check)
//
// Report on stderr. Exit code: 0 ok, 1 errors, 2 bad arguments or missing folders.

import { execSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const argv = process.argv.slice(2)
const options = { manuale: null, mancanti: false, ids: null, out: null, uscita: null, rigoroso: false }
for (let i = 0; i < argv.length; i += 1) {
  const arg = argv[i]
  if (arg === '--manuale') options.manuale = argv[++i]
  else if (arg === '--mancanti') options.mancanti = true
  else if (arg === '--id') options.ids = new Set(argv[++i].split(',').map((s) => s.trim()).filter(Boolean))
  else if (arg === '--out') options.out = argv[++i]
  else if (arg === '--uscita') options.uscita = argv[++i]
  else if (arg === '--rigoroso') options.rigoroso = true
  else if (arg === '--help' || arg === '-h') {
    console.log(readFileSync(new URL(import.meta.url)).toString().split('\n').slice(1, 19).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'))
    process.exit(0)
  } else {
    console.error(`Argomento sconosciuto: ${arg} (vedi --help)`)
    process.exit(2)
  }
}

let root = process.cwd()
try {
  root = execSync('git rev-parse --show-toplevel', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
} catch { /* not a git checkout: the current folder */ }
const MANUALE = path.resolve(options.manuale || path.join(root, 'docs/manuale'))
const CONTENT = path.join(MANUALE, 'src/content/docs')
const ASSETS = path.join(MANUALE, 'src/assets/screenshot')
const EXTRA = path.join(MANUALE, 'screenshot.json')
// The capture spec runs from the root of the checkout that holds the manual: paths relative to it.
const REPO = path.resolve(MANUALE, '../..')
if (!existsSync(CONTENT)) {
  console.error(`Cartella delle pagine non trovata: ${CONTENT}`)
  process.exit(2)
}

const ROLES = new Set(['office', 'admin', 'superuser', 'tablet', 'forklift', 'viewer', 'anonimo'])
const VIEWPORTS = new Set(['desktop', 'tablet', 'phone'])
const EXTRA_FIELDS = new Set(['viewport', 'attendi', 'nascondi', 'azioni', 'pagina_intera'])
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/

const errors = []
const warnings = []

function walk(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else if (/\.mdx?$/.test(name)) out.push(full)
  }
  return out
}

// ── Markers ────────────────────────────────────────────────────────────────────────────────
const markers = new Map() // valid markers: id -> { id, route, ruolo, didascalia, where }
const seen = new Map() // every id found -> where, for the duplicates
for (const file of walk(CONTENT).sort()) {
  const rel = path.relative(CONTENT, file)
  read(file).split('\n').forEach((line, index) => {
    for (const match of line.matchAll(/<!--\s*screenshot:(.*?)-->/g)) {
      const where = `${rel}:${index + 1}`
      const fields = match[1].split('|').map((s) => s.trim())
      if (fields.length !== 4 || fields.some((f) => !f)) {
        errors.push(`${where}  marcatore malformato: servono 4 campi "id | route | ruolo | didascalia" (STILE §8)`)
        continue
      }
      const [id, route, ruolo, didascalia] = fields
      const before = errors.length
      if (!ID.test(id)) errors.push(`${where}  id non valido «${id}»: solo minuscole, cifre e trattini`)
      if (!route.startsWith('/')) errors.push(`${where}  route non valida «${route}»: deve iniziare con /`)
      if (!ROLES.has(ruolo)) errors.push(`${where}  ruolo «${ruolo}» fuori elenco: ${[...ROLES].join('|')}`)
      if (seen.has(id)) errors.push(`${where}  id duplicato «${id}»: già in ${seen.get(id)}`)
      else seen.set(id, where)
      // an invalid marker stays out of the capture list
      if (errors.length === before) markers.set(id, { id, route, ruolo, didascalia, where })
    }
  })
}

function read(file) {
  return readFileSync(file, 'utf8')
}

// ── screenshot.json ────────────────────────────────────────────────────────────────────────
let extra = {}
if (existsSync(EXTRA)) {
  try {
    extra = JSON.parse(read(EXTRA))
  } catch (error) {
    errors.push(`screenshot.json non è JSON valido: ${error.message}`)
  }
  for (const [id, fields] of Object.entries(extra)) {
    if (!seen.has(id)) errors.push(`screenshot.json: la voce «${id}» non ha un marcatore in nessuna pagina`)
    for (const key of Object.keys(fields || {})) if (!EXTRA_FIELDS.has(key)) errors.push(`screenshot.json «${id}»: campo sconosciuto «${key}» (ammessi: ${[...EXTRA_FIELDS].join(', ')})`)
    if (fields?.viewport && !VIEWPORTS.has(fields.viewport)) errors.push(`screenshot.json «${id}»: viewport «${fields.viewport}» non valida (${[...VIEWPORTS].join('|')})`)
    if (fields?.nascondi && !Array.isArray(fields.nascondi)) errors.push(`screenshot.json «${id}»: nascondi deve essere un elenco di data-test-subj`)
    if (fields?.azioni && !Array.isArray(fields.azioni)) errors.push(`screenshot.json «${id}»: azioni deve essere un elenco`)
  }
}

// ── PNG ────────────────────────────────────────────────────────────────────────────────────
const pngs = existsSync(ASSETS) ? new Set(readdirSync(ASSETS).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4))) : new Set()
const missing = [...markers.keys()].filter((id) => !pngs.has(id))
const orphans = [...pngs].filter((id) => !seen.has(id))
const sink = options.rigoroso ? errors : warnings
for (const id of missing) sink.push(`${markers.get(id).where}  manca il PNG src/assets/screenshot/${id}.png`)
for (const id of orphans) sink.push(`src/assets/screenshot/${id}.png  nessun marcatore lo cita`)
if (options.ids) for (const id of options.ids) if (!markers.has(id)) errors.push(`--id ${id}: nessun marcatore con questo id`)

// ── Capture list ───────────────────────────────────────────────────────────────────────────
const selected = [...markers.values()].filter((m) => (options.ids ? options.ids.has(m.id) : true) && (options.mancanti ? !pngs.has(m.id) : true))
const list = {
  uscita: options.uscita || path.relative(REPO, ASSETS),
  voci: selected.map((m) => ({
    id: m.id,
    route: m.route,
    ruolo: m.ruolo,
    viewport: extra[m.id]?.viewport || 'desktop',
    // optional fields of cattura-pagine: absent when screenshot.json does not set them
    ...(extra[m.id]?.attendi ? { attendi: extra[m.id].attendi } : {}),
    ...(extra[m.id]?.nascondi ? { nascondi: extra[m.id].nascondi } : {}),
    ...(extra[m.id]?.azioni ? { azioni: extra[m.id].azioni } : {}),
    ...(extra[m.id]?.pagina_intera ? { pagina_intera: true } : {}),
    didascalia: m.didascalia,
  })),
}
const json = `${JSON.stringify(list, null, 2)}\n`
if (options.out) writeFileSync(options.out, json)
else process.stdout.write(json)

const report = [
  `Manuale: ${MANUALE}`,
  `Marcatori: ${markers.size}  PNG: ${pngs.size}  mancanti: ${missing.length}  orfani: ${orphans.length}  nell'elenco: ${selected.length}${options.out ? ` (scritto in ${options.out})` : ''}`,
  ...errors.map((e) => `ERRORE  ${e}`),
  ...warnings.map((w) => `AVVISO  ${w}`),
]
console.error(report.join('\n'))
// exitCode, not exit(): exit() would cut stdout short on a pipe
process.exitCode = errors.length ? 1 : 0
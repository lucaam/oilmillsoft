#!/usr/bin/env node
// Checks the pages of the OilMillSoft manual (docs/manuale, Astro Starlight) against the code
// and against docs/manuale/STILE.md. No dependencies: Node 18+.
//
//   node verifica_manuale.mjs [--manuale <docs/manuale>] [--codice <checkout root>] [--json] [pagine...]
//
//   --manuale  the manual folder (default: <root of the current git checkout>/docs/manuale)
//   --codice   the checkout whose code is the truth (default: the current checkout). Use it to
//              check the manual against another branch, e.g. the UI redesign worktree.
//   --json     machine-readable output
//   pagine     files or folder prefixes, relative to src/content/docs (default: all pages)
//
// Exit code: 0 no errors, 1 errors found, 2 bad arguments or missing folders.
// Internal links are not checked: the Starlight build does it (starlight-links-validator).

import { execSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

// ── Arguments ──────────────────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2)
const options = { manuale: null, codice: null, json: false, pagine: [] }
for (let i = 0; i < argv.length; i += 1) {
  const arg = argv[i]
  if (arg === '--manuale') options.manuale = argv[++i]
  else if (arg === '--codice') options.codice = argv[++i]
  else if (arg === '--json') options.json = true
  else if (arg === '--help' || arg === '-h') {
    console.log(readFileSync(new URL(import.meta.url)).toString().split('\n').slice(1, 15).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'))
    process.exit(0)
  } else options.pagine.push(arg)
}

function gitRoot() {
  try {
    return execSync('git rev-parse --show-toplevel', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return process.cwd()
  }
}

const ROOT = gitRoot()
const MANUALE = path.resolve(options.manuale || path.join(ROOT, 'docs/manuale'))
const CODICE = path.resolve(options.codice || ROOT)
const CONTENT = path.join(MANUALE, 'src/content/docs')
// The repository that holds the manual (docs/manuale/../..): repository paths cited in the pages
// may exist only there (e.g. docs/manuale/STILE.md) and not yet in the code checkout.
const MANUALE_REPO = path.resolve(MANUALE, '../..')

for (const [label, dir] of [['--manuale (src/content/docs)', CONTENT], ['--codice', CODICE]]) {
  if (!existsSync(dir)) {
    console.error(`Cartella non trovata per ${label}: ${dir}`)
    process.exit(2)
  }
}

const read = (file) => readFileSync(file, 'utf8')
const readIf = (file) => (existsSync(file) ? read(file) : '')
const fromCode = (rel) => path.join(CODICE, rel)

function walk(dir, filter) {
  if (!existsSync(dir)) return []
  const out = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) out.push(...walk(full, filter))
    else if (filter(full)) out.push(full)
  }
  return out
}

// ── Truth from the code ────────────────────────────────────────────────────────────────────
const normalizeLabel = (text) => text
  .replace(/<\/?\d+>|<\/?[a-z]+\s*\/?>/g, '') // <1>…</1> of <Trans>, <br/>
  .replace(/\s+/g, ' ')
  .trim()
  .replace(/(\s*(\.\.\.|…|[:.;,]))+$/u, '')
  .trim()

// The Italian locale: one translation.json, or one <namespace>.json per area (the redesign splits
// it): every JSON file under locales/it is read, translation.json included while it exists.
const localeDir = fromCode('apps/web-ui/src/locales/it')
const localeFiles = walk(localeDir, (f) => f.endsWith('.json'))
if (!localeFiles.length) {
  console.error(`nessun file di traduzione in ${localeDir}`)
  process.exit(2)
}
const namespaces = Object.fromEntries(localeFiles.map((f) => [path.relative(localeDir, f).replace(/\.json$/, ''), JSON.parse(read(f))]))
const translation = namespaces.translation || {}

// i18next nesting: "Canale non abilitato in $t(nav.admin)" shows the text of nav.admin. The keys
// form one tree; "$t(ns:key)" names the namespace explicitly. A reference that does
// not resolve stays as a placeholder.
// Each <namespace>.json of the redesign wraps its own branch ({"nav": {...}}): the tree is the union
// of all the files at the root. A file that does not wrap its branch is also reachable by its name.
const tree = Object.assign({}, ...Object.values(namespaces))
for (const [name, content] of Object.entries(namespaces)) if (!(name in tree)) tree[name] = content
const lookup = (node, keyPath) => keyPath.split('.').reduce((at, part) => (at && typeof at === 'object' ? at[part] : undefined), node)
function expandNesting(value, depth = 0) {
  return value.replace(/\$t\(([^)]+)\)/g, (whole, ref) => {
    const key = ref.split(',')[0].trim().replace(/^['"]|['"]$/g, '')
    const [ns, inner] = key.includes(':') ? key.split(':', 2) : [null, key]
    const found = ns ? lookup(namespaces[ns], inner) : lookup(tree, key)
    return typeof found === 'string' && depth < 3 ? expandNesting(found, depth + 1) : '{{nested}}'
  })
}
;(function expandAll(node) {
  for (const [key, value] of Object.entries(node)) {
    if (typeof value === 'string' && value.includes('$t(')) node[key] = expandNesting(value)
    else if (value && typeof value === 'object') expandAll(value)
  }
})(namespaces)
const labelValues = [] // normalized values without placeholders
const templates = [] // { re, value } for values with {{placeholders}}
const NUMERIC_PLACEHOLDER = /^(count|n|num|number|kg|liters|litres|amount|total|days|hours|minutes|qty|quantity|units|percent|min|max|size|year|available|available_kg|threshold|value|seconds|liters|litres)$/i
const labelSet = new Set()
const labelLower = new Map()
;(function collect(node) {
  for (const value of Object.values(node)) {
    if (typeof value === 'string') {
      // A value that is almost only placeholders ("{{campaign}}: {{value}}") would become a pattern
      // matching nearly anything: it is a template only with at least 4 fixed letters.
      const fixedLetters = value.replace(/\{\{[^}]+\}\}/g, '').replace(/[^\p{L}]/gu, '')
      if (/\{\{[^}]+\}\}/.test(value) && fixedLetters.length >= 4) {
        // a placeholder matches what it can hold: a number for {{count}}, {{kg}}, {{amount}}...
        // ("{{count}} in attesa" must not swallow "Nessuna correzione dell'olio in attesa"),
        // at most four words for a name or a term ("Limite ridotto: {{material}}")
        const pieces = normalizeLabel(value).split(/\{\{\s*([^}]+?)\s*\}\}/)
        const pattern = pieces.map((piece, index) => {
          // text after a placeholder: "{{seconds}}s" also as "N s"
          if (index % 2 === 0) return (index ? '\\s?' : '') + piece.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          const name = piece.split(/[,\s]/)[0]
          // a number, or the manual's own placeholder for one (N, M, T, AAAA), with the unit the
          // formatter may add ("{{kg}}" shows "12,500 kg")
          return NUMERIC_PLACEHOLDER.test(name)
            ? '(?:[-+]?[\\d.,]+|[A-Z]{1,4})(?:\\s*(?:%|€|kg|g|q|t|l|L|lt|litri|s|min|ore|h|gg|giorni))?'
            : '\\S+(?:\\s+\\S+){0,3}'
        }).join('')
        templates.push({ re: new RegExp(`^${pattern}$`, 'u'), value, fixed: fixedLetters.length })
        const fixed = normalizeLabel(value.replace(/\{\{[^}]+\}\}/g, ' '))
        if (fixed) { labelSet.add(fixed); labelValues.push(fixed) }
      }
      const label = normalizeLabel(value)
      if (!label) continue
      labelSet.add(label)
      labelValues.push(label)
      if (!labelLower.has(label.toLowerCase())) labelLower.set(label.toLowerCase(), label)
    } else if (value && typeof value === 'object') collect(value)
  }
})(namespaces)

const stringsOf = (node) => (typeof node === 'string' ? [node] : node && typeof node === 'object' ? Object.values(node).flatMap(stringsOf) : [])

const navLabels = new Set([...stringsOf(translation.nav), ...stringsOf(namespaces.nav)].map(normalizeLabel))
const roleLabels = new Set(Object.values(namespaces).flatMap((ns) => Object.entries(ns))
  .filter(([k, v]) => k.startsWith('role_') && typeof v === 'string').map(([, v]) => v))

// Text of the backend (the `detail` of the errors, the warnings, the titles of the PDFs): a bold
// run may quote it instead of a UI label, a symptom of "Problemi frequenti" often does.
// String literals of 3+ words.
const backendSources = walk(fromCode('apps/backend/oilmill'), (f) => f.endsWith('.py') && !/[\\/](tests|migrations)[\\/]/.test(f)).map(read)
const backendMessages = backendSources
  .flatMap((text) => [...text.matchAll(/(["'])((?:(?!\1)[^\\\n]){8,300})\1/g)].map((m) => m[2]))
  .filter((text) => /\p{L}+\s+\p{L}+\s+\p{L}+/u.test(text))
  .map((text) => normalizeLabel(text.replace(/\{[^}]*\}|%\(?\w*\)?[sd]/g, '{{x}}')))
// the titles of the PDFs (pdf.mill_header(..., title="Cartello del recipiente")): text the user
// sees as it is, accepted anywhere
const backendTitles = new Set(backendSources
  .flatMap((text) => [...text.matchAll(/\btitle\s*=\s*(["'])([^"'\n]{3,120})\1/g)].map((m) => normalizeLabel(m[2]))))

// "…" or "..." inside a quoted label stands for a value ("Giacenza insufficiente: disponibili …").
// The pages also write a value as "N" ("Analisi N registrata", "#N") or as a word in «»
// ("Aggiungi la cultivar «nome»"): both count as "…".
const PLACEHOLDER = /\s*(?:…|\.\.\.)\s*|(?<=#|\s|^)N(?=\s|$)|(?<=«)[^»]+(?=»)/u
const wildcard = (label) => (new RegExp(PLACEHOLDER.source, 'u').test(label)
  ? new RegExp(`^${label.split(new RegExp(PLACEHOLDER.source, 'gu')).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'u')
  : null)
const matchesWildcard = (re, pool) => pool.some((value) => re.test(value.replace(/\{\{[^}]+\}\}/g, '…')) || re.test(value))

const routeSources = ['apps/web-ui/src/routes.jsx', 'apps/web-ui/src/main.jsx'].map((rel) => readIf(fromCode(rel))).join('\n')
const routes = new Set()
for (const match of routeSources.matchAll(/\bpath\s*[:=]\s*\{?\s*['"`](\/[^'"`]*)['"`]/g)) routes.add(match[1].replace(/\/$/, '') || '/')

// Paths answered by the server, not by the UI router (/healthz): config/urls.py and the nginx files.
const serverText = [
  'apps/backend/config/urls.py',
  ...walk(fromCode('apps/web-ui/nginx'), () => true).map((f) => path.relative(CODICE, f)),
  ...walk(fromCode('infra'), () => true).map((f) => path.relative(CODICE, f)),
].map((rel) => readIf(fromCode(rel))).join('\n')
const serverPaths = new Set()
for (const match of serverText.matchAll(/path\(\s*["']([a-z0-9_\-/]+)["']|location\s*=?\s*(\/[a-z0-9_\-/]+)/g)) serverPaths.add(`/${(match[1] || match[2]).replace(/^\//, '').replace(/\/$/, '')}`)

const ENV_RE = /\b(?:OILMILL|POSTGRES|REDIS|DJANGO|VITE|SCALE|FORKLIFT|E2E|CELERY|PLAYWRIGHT|KEEP|VERIFICA)_[A-Z0-9_]+\b/g
const upperTokens = (text) => new Set(text.match(/\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/g) || [])
const prodEnvText = [
  '.env.example', 'ENV_CONFIG.md', 'docker-compose.prod.yml',
  // os.getenv in any backend module (the scale reader reads SCALE_* in oilmill/socket_reader_service.py)
  ...walk(fromCode('apps/backend'), (f) => f.endsWith('.py') && !/\/(tests|migrations)\//.test(f) && !/oilmill_dev/.test(f)).map((f) => path.relative(CODICE, f)),
  ...walk(fromCode('services/ingestion'), (f) => /\.(py|toml|sh)$/.test(f)).map((f) => path.relative(CODICE, f)),
  ...walk(fromCode('infra'), () => true).map((f) => path.relative(CODICE, f)),
  ...walk(fromCode('scripts'), () => true).map((f) => path.relative(CODICE, f)),
].map((rel) => readIf(fromCode(rel))).join('\n')
const prodEnv = upperTokens(prodEnvText)
const devEnvText = [
  'docker-compose.yml', 'playwright.config.js',
  ...walk(fromCode('dev'), (f) => /\.(ya?ml|sh|js|py|md|env)$/.test(f)).map((f) => path.relative(CODICE, f)),
  ...walk(fromCode('apps/web-ui'), (f) => /vite\.config|\.env/.test(f)).map((f) => path.relative(CODICE, f)),
].map((rel) => readIf(fromCode(rel))).join('\n')
const devEnv = upperTokens(devEnvText)

const commandsOf = (app) => new Set(walk(fromCode(`apps/backend/${app}/management/commands`), (f) => f.endsWith('.py') && !f.endsWith('__init__.py')).map((f) => path.basename(f, '.py')))
const appCommands = commandsOf('oilmill')
const devCommands = commandsOf('oilmill_dev')
const DJANGO_COMMANDS = new Set([
  'check', 'compilemessages', 'createcachetable', 'dbshell', 'diffsettings', 'dumpdata', 'flush', 'inspectdb',
  'loaddata', 'makemessages', 'makemigrations', 'migrate', 'optimizemigration', 'runserver', 'sendtestemail',
  'shell', 'showmigrations', 'sqlflush', 'sqlmigrate', 'sqlsequencereset', 'squashmigrations', 'startapp',
  'startproject', 'test', 'testserver', 'createsuperuser', 'changepassword', 'clearsessions', 'collectstatic',
  'findstatic', 'remove_stale_contenttypes',
])

// ── Rules from STILE.md ────────────────────────────────────────────────────────────────────
const USER_SECTIONS = /^(index|per-iniziare|ruoli|funzioni|amministrazione|riferimento)(\/|\.|$)/
// Technical pages (STILE §4 and §7): they write URLs as values and may say that Debug and
// oilmill_dev do not exist in production.
const TECH_PAGES = /^(installazione(\/|$)|riferimento\/(variabili|comandi)(\.|\/|$))/
const ROUTE_SECTIONS = /^(riferimento|amministrazione|installazione)(\/|$)/
const NON_ROUTE_PREFIX = /^\/(api|admin|media|static|manuale|ws|etc|var|srv|opt|home|tmp|usr|run|root|mnt|proc|sys|bin|sbin|lib|boot|app|work|src|data|backup|backups)(\/|$)/
const OFFICIAL_HOSTS = /(\.gov\.it|\.europa\.eu|europa\.eu|normattiva\.it|gazzettaufficiale\.it|agenziaentrate\.gov\.it|sian\.it|masaf\.gov\.it|politicheagricole\.it|agea\.gov\.it|fatturapa\.gov\.it|garanteprivacy\.it|camera\.it|senato\.it|regione\.[a-z]+\.it)$/
const EXAMPLE_EMAIL = /@(example|esempio)\.[a-z.]+$|\.(test|invalid|local|example)$|@localhost$/
const REPO_PATH = /^(apps|scripts|infra|docs|dev|services|tests)\/[^\s<>*]*$|^(docker-compose[\w.-]*\.ya?ml|\.env\.example|ENV_CONFIG\.md|README\.md|CLAUDE\.md|playwright\.config\.js|package\.json)$/

const FORBIDDEN = [
  [/\bin pochi clic\b/i, 'in pochi clic'],
  [/\bsemplicemente\b/i, 'semplicemente'],
  [/\bfacilmente\b/i, 'facilmente'],
  [/è importante notare che/i, 'è importante notare che'],
  [/in questa sezione vedremo/i, 'in questa sezione vedremo'],
  [/(^|[.?:]\s+)ricorda che\b/i, '"ricorda che" a inizio frase'],
]
const WARN_WORDS = [
  // not in STILE.md §2, from the AI-writing catalogues: warnings, not errors
  [/\b(spero (ti|che)|fammi sapere|ottima domanda)/i, 'residuo di chat'],
  [/^\s*Questo (documento|file|capitolo|manuale|testo) (descrive|spiega|illustra|contiene)/i, 'testo sul documento invece che sul contenuto: comincia dal contenuto'],
  [/\b(potent[ei]|intuitiv[oaie]|modern[oaie])\b/i, 'aggettivo promozionale (STILE §2)'],
  // "elenco completo", "nome completo", "vendita veloce" are descriptions: only the promotional use
  [/\b(è|sono|risulta|resta|diventa|in modo|molto)\s+(molto\s+|più\s+)?(semplic[ei]|veloc[ei]|complet[oaie])\b/i, 'aggettivo promozionale (STILE §2): di\' cosa succede'],
  [/(?<!non )\bbasta\s+(che|un[oa]?|\w+(are|ere|ire))\b/i, '"basta ...": di\' cosa fare (STILE §2)'],
  [/\b(fondamentale|cruciale|robust[oaie]|ecosistema|a 360 gradi|sinergi[ae]|in modo efficace)\b/i, 'vocabolario generico'],
  [/,\s*(garantendo|assicurando|permettendo|consentendo)\b/i, 'coda in -ndo: scrivi il fatto'],
  [/\bnon (è )?solo\b[^.]*\bma (anche|è)\b/i, 'parallelismo "non solo... ma"'],
]
const EMOJI = /\p{Extended_Pictographic}/u

// ── Findings ───────────────────────────────────────────────────────────────────────────────
const findings = []
const add = (level, file, line, type, element, hint = '') => findings.push({ level, file, line, type, element, hint })

function levenshtein(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j += 1) {
      const current = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1))
      previous = current
    }
  }
  return row[b.length]
}

function nearest(text, pool) {
  let best = null
  let bestScore = Infinity
  const lower = text.toLowerCase()
  for (const candidate of pool) {
    if (Math.abs(candidate.length - text.length) > Math.max(4, text.length * 0.5) || candidate.length > 90) continue
    const score = levenshtein(lower, candidate.toLowerCase())
    if (score < bestScore) { bestScore = score; best = candidate }
  }
  return best && bestScore <= Math.max(2, Math.ceil(text.length * 0.4)) ? best : null
}

const uniqueLabels = [...new Set(labelValues)]
const inSentence = (text) => {
  if (text.length < 3) return null
  const re = new RegExp(`(^|[^\\p{L}])${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\p{L}]|$)`, 'u')
  return uniqueLabels.find((value) => value.length > text.length && value.length < 140 && re.test(value)) || null
}

// A bold run that opens a paragraph or a list item and ends with "." or ":" ("**Esattezza.** Un
// riepilogo...", "- **Periodo**: ...") may be a UI label or a run-in heading of the text: when it
// is not a label it is a warning, not an error.
function checkLabel(raw, rel, lineNo, { leadIn = false, installation = false, symptoms = false } = {}) {
  const inner = raw.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').replace(/^[«"“](.*)[»"”]$/u, '$1') // quotes around the whole label only
  // trailing punctuation off, as normalizeLabel does for the values (a trailing "…" is a placeholder: kept)
  const re = wildcard(inner.replace(/\s+/g, ' ').trim().replace(/\s*[.:;,!?]+$/u, ''))
  if (re && (matchesWildcard(re, uniqueLabels) || matchesWildcard(re, backendMessages))) return
  const label = normalizeLabel(inner)
  if (!label || label.length === 1) return
  // numbers, quantities, "#12", "#—", SIAN and document codes (T10, O0, TD24, A1): not labels
  const CODE = '[A-Z]{1,3}\\d{0,3}[A-Z]?\\d{0,2}'
  if (/^[#\d\s.,%€kgl/—–-]+$/i.test(label) || new RegExp(`^${CODE}(\\s*[·/,]\\s*${CODE})*$`).test(label)) return
  if (roleLabels.has(label) || labelSet.has(label)) return
  if (templates.some(({ re }) => re.test(label))) return
  if (backendTitles.has(label)) return
  if (symptoms) {
    if (backendMessages.includes(label)) return
    return add('avviso', rel, lineNo, 'sintomo-non-trovato', label, 'sintomo di "Problemi frequenti": non è un\'etichetta né un messaggio del backend; se cita un messaggio, copialo dal codice')
  }
  const lower = labelLower.get(label.toLowerCase())
  if (lower) return add('avviso', rel, lineNo, 'etichetta-maiuscole', label, `nelle traduzioni (it): «${lower}»`)
  const sentence = inSentence(label)
  if (sentence) return add('avviso', rel, lineNo, 'etichetta-parziale', label, `compare solo dentro «${sentence.slice(0, 80)}»`)
  // a message of an API, not a UI string: the UI may show its own text instead (an i18n key)
  if (backendMessages.includes(label)) return add('avviso', rel, lineNo, 'testo-del-backend', label, 'esiste solo come messaggio del backend: controlla che la UI lo mostri così e non con un suo testo')
  const close = nearest(label, uniqueLabels)
  if (installation) return add('avviso', rel, lineNo, 'grassetto-non-etichetta', label, 'nell\'installazione programmi, file e comandi vanno tra backtick (STILE §3)')
  if (leadIn) return add('avviso', rel, lineNo, 'grassetto-titoletto', label, close ? `titoletto o etichetta? Se è un'etichetta, forse «${close}»` : 'titoletto del paragrafo, non un\'etichetta: va bene solo se non è un\'etichetta della UI')
  add('errore', rel, lineNo, 'etichetta-inesistente', label, close ? `forse «${close}»` : 'non trovata nelle traduzioni (locales/it); se è enfasi, togli il grassetto (STILE §3)')
}

function checkPersonalData(text, rel, lineNo) {
  const checks = [
    [/\b[A-Z]{6}\d{2}[A-EHLMPRST]\d{2}[A-Z]\d{3}[A-Z]\b/g, 'codice fiscale'],
    [/(?<![\d/])\d{11}(?![\d/])/g, 'partita IVA (11 cifre)'],
    [/\bIT\d{2}[A-Z]\d{10}[0-9A-Z]{12}\b/g, 'IBAN'],
    [/(?<![\w/])(?:\+39[\s.]?)?3\d{2}[\s.]?\d{3}[\s.]?\d{3,4}(?![\w/])/g, 'cellulare'],
    [/(?<![\w/])(?:\+39[\s.]?)?0\d{1,3}[\s./-]\d{5,8}(?![\w/])/g, 'telefono fisso'],
  ]
  for (const [re, what] of checks) {
    for (const match of text.matchAll(re)) add('errore', rel, lineNo, 'dato-personale', match[0], `${what} dall'aspetto reale: usa un dato inventato e riconoscibile (STILE §9)`)
  }
  // a real e-mail ends with an alphabetic top-level domain: "cloudflare@v0.2.4" is a Go module version
  for (const match of text.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}\b/g)) {
    if (!EXAMPLE_EMAIL.test(match[0].toLowerCase())) add('errore', rel, lineNo, 'dato-personale', match[0], 'email reale: usa un dominio example.com (STILE §9)')
  }
}

function checkTechnical(text, rel, lineNo, { userSection }) {
  for (const match of text.matchAll(ENV_RE)) {
    const name = match[0]
    if (prodEnv.has(name)) continue
    if (devEnv.has(name)) add('avviso', rel, lineNo, 'variabile-sviluppo', name, 'esiste solo nella configurazione di sviluppo o E2E')
    else add('errore', rel, lineNo, 'variabile-inesistente', name, 'non trovata in .env.example, ENV_CONFIG.md, settings, compose di produzione, infra, scripts, ingestion')
  }
  for (const match of text.matchAll(/manage\.py\s+([a-z][a-z0-9_]*)/g)) {
    const command = match[1]
    if (appCommands.has(command) || DJANGO_COMMANDS.has(command)) continue
    if (devCommands.has(command)) add(userSection ? 'errore' : 'avviso', rel, lineNo, 'comando-sviluppo', `manage.py ${command}`, 'comando di oilmill_dev: non esiste in produzione')
    else add('errore', rel, lineNo, 'comando-inesistente', `manage.py ${command}`, `comandi di oilmill: ${[...appCommands].sort().join(', ')}`)
  }
}

// ── Pages ──────────────────────────────────────────────────────────────────────────────────
let pages = walk(CONTENT, (f) => /\.mdx?$/.test(f))
if (options.pagine.length) {
  const wanted = options.pagine.map((p) => path.resolve(path.isAbsolute(p) ? p : path.join(CONTENT, p)))
  pages = pages.filter((file) => wanted.some((w) => file === w || file.startsWith(w.endsWith(path.sep) ? w : w + path.sep) || file.startsWith(w)))
}
const daVerificare = []

for (const file of pages.sort()) {
  const rel = path.relative(CONTENT, file)
  const userSection = USER_SECTIONS.test(rel)
  const routeSection = ROUTE_SECTIONS.test(rel)
  const glossary = /glossario/.test(rel)
  const lines = read(file).split('\n')

  // Frontmatter
  let start = 0
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1)
    const front = lines.slice(1, end).join('\n')
    if (!/^title:\s*\S/m.test(front)) add('errore', rel, 1, 'frontmatter', 'title', 'manca title (STILE §5)')
    if (!/^description:\s*\S/m.test(front)) add('errore', rel, 1, 'frontmatter', 'description', 'manca description (STILE §5)')
    start = end + 1
  } else add('errore', rel, 1, 'frontmatter', '---', 'la pagina non ha il frontmatter (STILE §5)')

  let fence = null
  let inComment = false
  let section = ''
  let admonitions = 0
  let admonitionLine = 0
  let reportedSection = false
  let carry = null // a bold run opened on a previous line of the paragraph: { text, line, atStart }
  let lastMarker = null // the last <!-- screenshot: id | route | ruolo | didascalia --> of the page

  for (let i = start; i < lines.length; i += 1) {
    const lineNo = i + 1
    let line = lines[i]
    if (!line.trim() || /^\s*(#{1,6}\s|```|~~~|:::)/.test(line)) carry = null // a bold never crosses a paragraph

    // Code blocks: only technical checks and personal data
    const fenceMatch = line.match(/^\s*(```|~~~)/)
    if (fenceMatch) {
      fence = fence === fenceMatch[1] ? null : (fence || fenceMatch[1])
      continue
    }
    if (fence) {
      checkTechnical(line, rel, lineNo, { userSection })
      checkPersonalData(line, rel, lineNo)
      continue
    }

    // HTML comments (screenshot markers, DA VERIFICARE): collected, then removed from the text
    const marker = line.match(/<!--\s*screenshot:\s*([^|]+?)\s*\|\s*[^|]*\|\s*[^|]*\|\s*(.*?)\s*-->/)
    if (marker) lastMarker = { id: marker[1], caption: marker[2], line: lineNo }
    for (const match of line.matchAll(/DA VERIFICARE:?\s*(.*?)\s*(?:-->|$)/g)) daVerificare.push({ file: rel, line: lineNo, text: match[1].trim() })
    if (inComment) {
      const close = line.indexOf('-->')
      if (close < 0) continue
      inComment = false
      line = line.slice(close + 3)
    }
    line = line.replace(/<!--.*?-->/g, '')
    if (line.includes('<!--')) { inComment = true; line = line.slice(0, line.indexOf('<!--')) }

    checkPersonalData(line, rel, lineNo)

    // Sections and admonitions
    const heading = line.match(/^(#{2,6})\s+(.*)$/)
    if (heading && heading[1] === '##') {
      section = heading[2].trim()
      admonitions = 0
      reportedSection = false
    }
    if (/^:::(note|tip|caution|danger)\b/.test(line)) {
      admonitions += 1
      if (admonitions === 3) admonitionLine = lineNo
      if (admonitions > 2 && !reportedSection) {
        add('errore', rel, admonitionLine, 'avvisi', section || '(introduzione)', 'più di due avvisi nella stessa sezione (STILE §6)')
        reportedSection = true
      }
    }

    // Inline code: technical checks, routes, repository paths
    const codeSpans = [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1])
    for (const span of codeSpans) {
      checkTechnical(span, rel, lineNo, { userSection })
      const token = span.trim()
      if (/^\/[a-z_]+(\/[a-z_]+)*\/?(\?\S*)?$/.test(token) && !NON_ROUTE_PREFIX.test(token)) {
        const route = token.replace(/\?.*$/, '').replace(/\/$/, '') || '/'
        // in the installation pages "/data/forklift" is a host path, not a route
        if (!routes.has(route) && !serverPaths.has(route) && /^installazione(\/|$)/.test(rel)) continue
        if (!routes.has(route) && !serverPaths.has(route)) add('errore', rel, lineNo, 'route-inesistente', token, 'non è in routes.jsx, tra le route pubbliche di main.jsx, in config/urls.py o nella configurazione nginx')
        else if (!routes.has(route)) continue // a server path (/healthz): fine anywhere
        else if (!routeSection) add('avviso', rel, lineNo, 'route-fuori-posto', token, 'le route vanno solo in riferimento e amministrazione (STILE §3)')
      }
      if (REPO_PATH.test(token)) {
        const clean = token.replace(/[),.;:]+$/, '')
        if (!existsSync(path.join(CODICE, clean)) && !existsSync(path.join(MANUALE_REPO, clean))) add('errore', rel, lineNo, 'file-inesistente', clean, 'il percorso non esiste nel repository')
      }
    }
    let text = line.replace(/`[^`]*`/g, ' ')

    // Bold labels and menu entries
    for (const match of text.matchAll(/Dal menu apri \*\*([^*]+)\*\*/g)) {
      const entry = normalizeLabel(match[1])
      if (!navLabels.has(entry)) {
        const close = nearest(entry, [...navLabels])
        add('errore', rel, lineNo, 'menu-inesistente', entry, close ? `voce di menu più vicina: «${close}»` : `non è una voce di menu (nav) nelle traduzioni`)
      }
    }
    const symptoms = /problemi frequenti/i.test(section)
    const rulesSection = symptoms || /regole e controlli/i.test(section)
    const installation = /^installazione(\/|$)/.test(rel)
    // The pages wrap at ~100 columns, so a bold run may open on one line and close on the next:
    // pair the ** across the lines of a paragraph and report the run at the line where it opens.
    const startsItem = (before) => /^\s*(?:[-*]|\d+\.)?\s*$/.test(before)
    const runs = []
    let rest = text
    if (carry) {
      const close = rest.indexOf('**')
      if (close >= 0) {
        runs.push({ label: `${carry.text} ${rest.slice(0, close)}`, line: carry.line, atStart: carry.atStart, after: rest.slice(close + 2) })
        rest = '\u0001'.repeat(close + 2) + rest.slice(close + 2)
        carry = null
      } else {
        carry.text += ` ${rest}`
        rest = ''
      }
    }
    if ((rest.match(/\*\*/g) || []).length % 2 === 1) {
      const open = rest.lastIndexOf('**')
      carry = { text: rest.slice(open + 2), line: lineNo, atStart: startsItem(rest.slice(0, open)) }
      rest = rest.slice(0, open)
    }
    for (const match of rest.matchAll(/\*\*([^*]+?)\*\*/g)) {
      runs.push({ label: match[1], line: lineNo, atStart: startsItem(rest.slice(0, match.index)), after: rest.slice(match.index + match[0].length) })
    }
    for (const run of runs) {
      if (glossary) continue
      if (symptoms && run.atStart) continue // the symptom at the start of an item (STILE §5)
      // In "Regole e controlli" and "Problemi frequenti" a bold run opening a paragraph or an item
      // is a run-in heading (STILE §5): a warning, never an error.
      const leadIn = run.atStart && (rulesSection || /[.:]\s*$/.test(run.label) || /^\s*([.:—–]|\(|-\s)/.test(run.after))
      checkLabel(run.label, rel, run.line, { leadIn, installation, symptoms })
    }
    // Images written by the manual's screenshot script under each marker: the PNG must exist, the
    // file and the alt must be the marker's id and caption. Removed before the links, or the "!" of
    // "![" would stay in the text and count as an exclamation mark.
    for (const match of text.matchAll(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const [, alt, src] = match
      if (/^https?:/.test(src)) continue
      const target = path.resolve(path.dirname(file), src.split('#')[0])
      if (!existsSync(target)) add('errore', rel, lineNo, 'immagine-mancante', src, 'il file dell\'immagine non esiste')
      if (/assets\/screenshot\//.test(src)) {
        const id = path.basename(src).replace(/\.png$/i, '')
        const near = lastMarker && lineNo - lastMarker.line <= 3 ? lastMarker : null
        if (!near) add('avviso', rel, lineNo, 'immagine-senza-marcatore', src, 'uno screenshot va sotto il suo marcatore <!-- screenshot: ... --> (STILE §8)')
        else {
          if (near.id !== id) add('avviso', rel, lineNo, 'immagine-id', src, `il marcatore sopra ha id «${near.id}»`)
          if (normalizeLabel(near.caption) !== normalizeLabel(alt)) add('avviso', rel, lineNo, 'immagine-didascalia', alt, `la didascalia del marcatore è «${near.caption}»`)
        }
      }
    }
    text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, ' ')
    text = text.replace(/\*\*[^*]+?\*\*/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1 ')

    // External links
    // a URL in backticks is a value (http://backend:8010), not a link
    for (const match of line.replace(/`[^`]*`/g, ' ').matchAll(/https?:\/\/([^/\s)>\]]+)[^\s)>\]]*/g)) {
      const host = match[1].toLowerCase()
      if (userSection && !TECH_PAGES.test(rel) && !OFFICIAL_HOSTS.test(host) && !/^(localhost|127\.0\.0\.1|oilmill\.local|<)/.test(host)) add('errore', rel, lineNo, 'link-esterno', match[0], 'nelle sezioni utente solo fonti normative ufficiali (STILE §7)')
    }

    // Debug and oilmill_dev in the user sections
    // the reference may name them (the variable that enables the debug endpoints), the user pages not
    if (userSection && !TECH_PAGES.test(rel) && /\bDebug\b|oilmill_dev|seed_e2e|`\/debug`/.test(line)) add('errore', rel, lineNo, 'solo-sviluppo', line.match(/\bDebug\b|oilmill_dev|seed_e2e|\/debug/)[0], 'la pagina Debug e oilmill_dev esistono solo negli stack di sviluppo (STILE §4)')

    // Style
    const prose = text.replace(/https?:\/\/\S+/g, ' ')
    for (const [re, what] of FORBIDDEN) if (re.test(prose)) add('errore', rel, lineNo, 'stile', prose.match(re)[0].trim(), `vietato: ${what} (STILE §2)`)
    for (const [re, what] of WARN_WORDS) if (re.test(prose)) add('avviso', rel, lineNo, 'stile', prose.match(re)[0].trim(), what)
    if (EMOJI.test(prose)) add('errore', rel, lineNo, 'stile', prose.match(EMOJI)[0], 'emoji (STILE §2)')
    const bang = prose.replace(/!\[|!=|<!/g, '')
    if (/!/.test(bang) && !/^\s*import\b/.test(prose)) add('errore', rel, lineNo, 'stile', '!', 'punto esclamativo (STILE §2)')
  }
}

// ── Output ─────────────────────────────────────────────────────────────────────────────────
const errors = findings.filter((f) => f.level === 'errore')
const summary = {}
for (const finding of findings) summary[`${finding.level}:${finding.type}`] = (summary[`${finding.level}:${finding.type}`] || 0) + 1

if (options.json) {
  console.log(JSON.stringify({ manuale: MANUALE, codice: CODICE, pagine: pages.length, findings, daVerificare, summary }, null, 2))
} else {
  console.log(`Manuale: ${MANUALE}\nCodice:  ${CODICE}\nPagine:  ${pages.length}\n`)
  let current = null
  for (const f of [...findings].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)) {
    if (f.file !== current) { current = f.file; console.log(`\n${f.file}`) }
    console.log(`  ${f.file}:${f.line}  ${f.level.toUpperCase()} ${f.type}: ${f.element}${f.hint ? `  → ${f.hint}` : ''}`)
  }
  if (daVerificare.length) {
    console.log('\nDA VERIFICARE ancora aperti:')
    for (const d of daVerificare) console.log(`  ${d.file}:${d.line}  ${d.text}`)
  }
  console.log('\nRiepilogo:')
  for (const [key, count] of Object.entries(summary).sort()) console.log(`  ${key.padEnd(34)} ${count}`)
  console.log(`  ${'errori'.padEnd(34)} ${errors.length}`)
}
// exitCode, not exit(): exit() would cut stdout short on a pipe
process.exitCode = errors.length ? 1 : 0
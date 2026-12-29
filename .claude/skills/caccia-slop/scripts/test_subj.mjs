#!/usr/bin/env node
// Inventario dei data-test-subj della web-ui e dei loro usi nei test (catalogo F9 di caccia-slop).
// Sola lettura, nessuna dipendenza.
//
//   node test_subj.mjs                 # inventario della testa (working tree)
//   node test_subj.mjs --base <ref>    # cosa è sparito rispetto a <ref>, e quali test lo usano
//   node test_subj.mjs --base main --json
//
// Definizioni (in apps/web-ui/src, test esclusi):
//   - data-test-subj="x", data-test-subj={'x'}, data-test-subj={cond ? 'a' : 'b'};
//   - data-test-subj={`riga-${id}`}       -> prefisso dinamico "riga-";
//   - 'data-test-subj': 'x' (oggetti di props), testSubj="x", fooTestSubj: 'x' (props che lo inoltrano).
//   Un valore che arriva da una variabile o da una mappa di costanti non si vede: conta come
//   "variabile". Per questo, in --base, una stringa ancora presente nel codice come letterale
//   non si dà per rimossa, ma si segnala da controllare.
// Usi (tests/e2e/**, apps/web-ui/src/**/__tests__/**, *.test.*):
//   - [data-test-subj="x"], [data-test-subj^="x"] (prefisso), anche dentro template literal;
//   - getByTestId('x') e varianti (query/find/All), anche con template literal;
//   - ogni stringa letterale dei test uguale a una definizione (helper come subj(page, 'x')).
//
// Uscita 1 in --base se un data-test-subj definito alla base manca alla testa ed è usato da un
// test, della testa (il test si rompe) o della base (rinominato anche nei test: la regola dice
// che i data-test-subj restano identici).

import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const args = process.argv.slice(2)
const baseIndex = args.indexOf('--base')
const BASE = baseIndex >= 0 ? args[baseIndex + 1] : null
const JSON_OUT = args.includes('--json')
if (baseIndex >= 0 && !BASE) {
  console.error('uso: test_subj.mjs [--base <ref>] [--json]')
  process.exit(2)
}

const ROOT = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
const SRC = 'apps/web-ui/src'
const E2E = 'tests/e2e'
const isCode = (path) => /\.(jsx?|mjs)$/.test(path) && !path.includes('node_modules')
const isTest = (path) => path.startsWith(`${E2E}/`) || path.includes('/__tests__/') || /\.test\.[jm]?jsx?$/.test(path)
const SUBJ = /^[A-Za-z0-9_.:-]+$/

// ---------- lettura dei file: working tree o un ref di git ----------
function walk(dir) {
  const out = []
  let entries
  try {
    entries = readdirSync(join(ROOT, dir))
  } catch {
    return out
  }
  for (const name of entries) {
    const path = `${dir}/${name}`
    const stat = statSync(join(ROOT, path))
    if (stat.isDirectory()) {
      if (name !== 'node_modules' && !name.startsWith('.')) out.push(...walk(path))
    } else if (isCode(path)) out.push(path)
  }
  return out
}

function readTree() {
  const files = new Map()
  for (const path of [...walk(SRC), ...walk(E2E)]) files.set(path, readFileSync(join(ROOT, path), 'utf8'))
  return files
}

function readRef(ref) {
  const list = execFileSync('git', ['ls-tree', '-r', '--name-only', ref, '--', SRC, E2E], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 })
  const paths = list.split('\n').filter((path) => path && isCode(path))
  const batch = execFileSync('git', ['cat-file', '--batch'], {
    cwd: ROOT,
    input: paths.map((path) => `${ref}:${path}`).join('\n') + '\n',
    maxBuffer: 1 << 28,
  })
  const files = new Map()
  let offset = 0
  for (const path of paths) {
    const headerEnd = batch.indexOf(10, offset)
    const header = batch.subarray(offset, headerEnd).toString('utf8')
    const size = Number(header.split(' ')[2])
    files.set(path, batch.subarray(headerEnd + 1, headerEnd + 1 + size).toString('utf8'))
    offset = headerEnd + 1 + size + 1
  }
  return files
}

// ---------- parsing minimo dei valori JavaScript ----------
const lineOf = (text, index) => text.slice(0, index).split('\n').length

// Legge una stringa tra apici o un template literal da `start` (sul carattere di apertura).
// Restituisce { end, value, prefix }: value se statica, prefix se template con ${...}.
function readString(text, start) {
  const quote = text[start]
  let i = start + 1
  let value = ''
  if (quote !== '`') {
    while (i < text.length && text[i] !== quote && text[i] !== '\n') {
      if (text[i] === '\\') i++
      value += text[i++]
    }
    return { end: i + 1, value }
  }
  let prefix = null
  while (i < text.length && text[i] !== '`') {
    if (text[i] === '\\') {
      value += text[i + 1]
      i += 2
      continue
    }
    if (text[i] === '$' && text[i + 1] === '{') {
      if (prefix === null) prefix = value
      let depth = 1
      i += 2
      while (i < text.length && depth > 0) {
        if (text[i] === '{') depth++
        else if (text[i] === '}') depth--
        i++
      }
      value += '\u0000'
      continue
    }
    value += text[i++]
  }
  return prefix === null ? { end: i + 1, value } : { end: i + 1, prefix }
}

// Tutte le stringhe e i template literal dentro un'espressione { ... } bilanciata.
function literalsInBraces(text, start) {
  const found = []
  let depth = 0
  let i = start
  const limit = Math.min(text.length, start + 400)
  while (i < limit) {
    const ch = text[i]
    if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) break
    } else if (ch === "'" || ch === '"' || ch === '`') {
      const read = readString(text, i)
      found.push(read)
      i = read.end
      continue
    }
    i++
  }
  return found
}

// Le stringhe di un'espressione che finisce alla prima , } ) ; o a capo di profondità zero
// ('data-test-subj': row.provisional ? 'a' : `b-${n}`).
function literalsInExpression(text, start) {
  const found = []
  let depth = 0
  let i = start
  const limit = Math.min(text.length, start + 300)
  while (i < limit) {
    const ch = text[i]
    if ("([{".includes(ch)) depth++
    else if (")]}".includes(ch)) {
      if (depth === 0) break
      depth--
    } else if ((ch === ',' || ch === ';' || ch === '\n') && depth === 0) break
    else if (ch === "'" || ch === '"' || ch === '`') {
      const read = readString(text, i)
      found.push(read)
      i = read.end
      continue
    }
    i++
  }
  return found
}

// Template literal dei costruttori di data-test-subj, sulle righe che parlano di subj o testId:
//   const subj = (field) => `stock-${kind}-${field}`   -> prefisso "stock-"
//   data-test-subj={`${testSubj}-value`}               -> suffisso "-value" (composto con un altro)
function buildersOf(path, text, into) {
  const lines = text.split('\n')
  let offset = 0
  for (const line of lines) {
    if (/subj|testid/i.test(line)) {
      for (let i = line.indexOf('`'); i >= 0 && i < line.length; ) {
        const read = readString(text, offset + i)
        const raw = text.slice(offset + i + 1, read.end - 1)
        if (read.prefix && SUBJ.test(read.prefix)) add(into.prefixes, read.prefix, { path, line: lineOf(text, offset + i) })
        if (read.prefix === '') {
          const suffix = raw.slice(raw.indexOf('}') + 1).split('${')[0]
          if (suffix && SUBJ.test(suffix)) into.suffixes.add(suffix)
        }
        const next = line.indexOf('`', read.end - offset)
        i = next
      }
    }
    offset += line.length + 1
  }
}

// Definizioni in un file sorgente.
const DEFINITION = /(?:['"]data-test-subj['"]|\bdata-test-subj|\b[A-Za-z]*[tT]estSubj[A-Za-z]*)\s*(?:=(?!=)|:)\s*/g
function definitionsOf(path, text, into) {
  for (const match of text.matchAll(DEFINITION)) {
    if (text[match.index - 1] === '[') continue // un selettore CSS [data-test-subj="x"], non una definizione
    const at = match.index + match[0].length
    const ch = text[at]
    const line = lineOf(text, match.index)
    let reads = []
    if (ch === "'" || ch === '"' || ch === '`') reads = [readString(text, at)]
    else if (ch === '{') reads = literalsInBraces(text, at)
    else reads = literalsInExpression(text, at)
    if (!reads.length) {
      into.variables.push({ path, line })
      continue
    }
    for (const read of reads) {
      if (read.value !== undefined && SUBJ.test(read.value)) add(into.statics, read.value, { path, line })
      else if (read.prefix && SUBJ.test(read.prefix)) add(into.prefixes, read.prefix, { path, line })
    }
  }
}

// Usi in un file di test.
const SELECTOR = /data-test-subj\s*([\^$*~|]?)=\s*\\?["']/g
const BY_TEST_ID = /\b(?:get|query|find)(?:All)?ByTestId\(\s*/g
const LITERAL = /(['"])([A-Za-z0-9_.:-]+)\1/g
function usesOf(path, text, into) {
  for (const match of text.matchAll(SELECTOR)) {
    const at = match.index + match[0].length
    let value = ''
    let i = at
    while (i < text.length && !/["'\]\\\n`]/.test(text[i])) {
      if (text[i] === '$' && text[i + 1] === '{') break
      value += text[i++]
    }
    const dynamic = text[i] === '$'
    const op = dynamic ? '^' : match[1] || '='
    if (value) into.push({ value, op, path, line: lineOf(text, match.index) })
  }
  for (const match of text.matchAll(BY_TEST_ID)) {
    const at = match.index + match[0].length
    const ch = text[at]
    if (ch !== "'" && ch !== '"' && ch !== '`') continue
    const read = readString(text, at)
    if (read.value && SUBJ.test(read.value)) into.push({ value: read.value, op: '=', path, line: lineOf(text, match.index) })
    else if (read.prefix) into.push({ value: read.prefix, op: '^', path, line: lineOf(text, match.index) })
  }
  for (const match of text.matchAll(LITERAL)) {
    into.push({ value: match[2], op: 'literal', path, line: lineOf(text, match.index) })
  }
}

// Componenti che costruiscono i loro data-test-subj da un prop, come ReasonModal di src/ui:
//   export default function ReasonModal({ testSubj, ... })  ... data-test-subj={`${testSubj}-reason`}
//   export default function ErrorAlert({ 'data-test-subj': testSubj = 'error-alert' }) ... `${testSubj}-retry`
// Da ogni uso (<ReasonModal testSubj="recon-void" />) derivano recon-void-reason, -confirm, ...; senza
// il prop, il valore di default. In più l'annotazione nei commenti: // test-subj: a-modal a-reason
function componentsOf(path, text, into) {
  const name = (text.match(/export\s+default\s+function\s+([A-Z]\w*)/) || text.match(/export\s+default\s+([A-Z]\w*)\s*;?\s*$/m) || [])[1]
  if (!name) return
  // Two ways to receive the subject: a `testSubj` prop or `'data-test-subj': x`. A file can have
  // both (ReasonModal takes testSubj and passes 'data-test-subj': modalTestSubj to the Modal): keep
  // the one whose variable really builds suffixes, testSubj first.
  const viaProp = text.match(/[{,]\s*(testSubj)(?:\s*=\s*['"]([A-Za-z0-9_.:-]+)['"])?\s*[,}=]/)
  const viaData = text.match(/['"]data-test-subj['"]\s*:\s*([A-Za-z_]\w*)(?:\s*=\s*['"]([A-Za-z0-9_.:-]+)['"])?/)
  const candidates = [
    viaProp && { prop: 'testSubj', variable: viaProp[1], fallback: viaProp[2] },
    viaData && { prop: 'data-test-subj', variable: viaData[1], fallback: viaData[2] },
  ].filter(Boolean)
  if (!candidates.length) return
  const suffixesOf = (variable) => {
    const found = new Set()
    for (const match of text.matchAll(new RegExp(`\\$\\{${variable}\\}(-[A-Za-z0-9_-]+)`, 'g'))) found.add(match[1])
    return found
  }
  const scored = candidates.map((candidate) => ({ ...candidate, own: suffixesOf(candidate.variable) }))
  const chosen = scored.find((candidate) => candidate.own.size) || scored[0]
  const { own: suffixes, ...found } = chosen
  // also without suffixes of its own: it may forward the subject to another component (VoidModal -> ReasonModal)
  into.set(path, { ...found, name, suffixes: [...suffixes], path, text })
}

// The attribute `prop` of each <Name ...> tag: a string, a literal in braces, or a template prefix.
function tagValues(text, name, prop) {
  const values = []
  for (const match of text.matchAll(new RegExp(`<${name}(?=[\\s/>])`, 'g'))) {
    let depth = 0
    let end = match.index + match[0].length
    for (; end < text.length; end++) {
      const ch = text[end]
      if (ch === '{') depth++
      else if (ch === '}') depth--
      else if (ch === '>' && depth === 0) break
    }
    const tag = text.slice(match.index, end)
    const attr = new RegExp(`(?:^|\\s)${prop.replace(/-/g, '\\-')}=(?:"([^"]*)"|'([^']*)'|\\{\\s*['"]([^'"]*)['"]\\s*\\}|\\{\\s*\`([^\`$]*)\\$\\{)`)
    const found = tag.match(attr)
    values.push({
      value: found ? found[1] ?? found[2] ?? found[3] : undefined,
      prefix: found ? found[4] : undefined,
      present: Boolean(found) || new RegExp(`\\s${prop}=`).test(tag),
      line: lineOf(text, match.index),
    })
  }
  return values
}

// The component file a tag refers to, from the imports of the file that uses it: a relative import
// (./ReasonModal), a barrel (../ui, whose index re-exports it) or, without an import, any file that
// default-exports a component with that name.
const dirOf = (file) => file.slice(0, file.lastIndexOf('/'))
function normalize(parts) {
  const out = []
  for (const part of parts) {
    if (part === '..') out.pop()
    else if (part !== '.' && part !== '') out.push(part)
  }
  return out.join('/')
}
function importedFiles(path, text, name, components) {
  const specs = []
  for (const match of text.matchAll(/import\s+([A-Za-z_]\w*)\s*(?:,\s*\{[^}]*\})?\s*from\s*['"]([^'"]+)['"]/g)) if (match[1] === name) specs.push(match[2])
  for (const match of text.matchAll(/import\s*(?:[A-Za-z_]\w*\s*,\s*)?\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)) {
    if (match[1].split(',').some((item) => item.trim().split(/\s+as\s+/).pop() === name)) specs.push(match[2])
  }
  const all = [...components.values()].filter((component) => component.name === name)
  if (!specs.length) return all
  const found = []
  for (const spec of specs) {
    if (!spec.startsWith('.')) continue
    const target = normalize(`${dirOf(path)}/${spec}`.split('/'))
    for (const component of all) {
      const file = component.path.replace(/\.(jsx?|mjs)$/, '')
      if (file === target || file === `${target}/index` || dirOf(component.path) === target) found.push(component)
    }
  }
  return found.length ? found : all
}

// A component that passes its own subject on (<ReasonModal testSubj={testSubj}> or
// testSubj={`${testSubj}-inner`}) gets the suffixes of the component it renders, prefixed with
// "-inner" if any: VoidModal of features/credits builds -kind and -corrective-date itself and gets
// -modal, -reason, -confirm, -cancel from ReasonModal of src/ui. Repeated until nothing changes.
function forwardSuffixes(components) {
  const names = new Set([...components.values()].map((component) => component.name))
  for (let round = 0; round < 5; round++) {
    let changed = false
    for (const component of components.values()) {
      const own = new Set(component.suffixes)
      for (const name of names) {
        if (!component.text.includes(`<${name}`)) continue
        for (const inner of importedFiles(component.path, component.text, name, components)) {
          if (inner.path === component.path) continue
          for (const match of component.text.matchAll(new RegExp(`<${name}(?=[\\s/>])`, 'g'))) {
            const tag = tagText(component.text, match.index)
            const prop = inner.prop.replace(/-/g, '\\-')
            const plain = new RegExp(`(?:^|\\s)${prop}=\\{\\s*${component.variable}\\s*\\}`).test(tag)
            const template = tag.match(new RegExp(`(?:^|\\s)${prop}=\\{\\s*\`\\$\\{${component.variable}\\}([^\`$]*)\`\\s*\\}`))
            if (!plain && !template) continue
            const middle = plain ? '' : template[1]
            for (const suffix of inner.suffixes) own.add(middle + suffix)
            if (middle && !middle.endsWith('-')) own.add(middle)
          }
        }
      }
      if (own.size !== component.suffixes.length) {
        component.suffixes = [...own]
        changed = true
      }
    }
    if (!changed) break
  }
}

// The text of a JSX tag from its "<" to the ">" that closes it (braces counted: "=>" inside).
function tagText(text, start) {
  let depth = 0
  let end = start + 1
  for (; end < text.length; end++) {
    const ch = text[end]
    if (ch === '{') depth++
    else if (ch === '}') depth--
    else if (ch === '>' && depth === 0) break
  }
  return text.slice(start, end)
}

function derivedOf(files, defs) {
  const components = new Map()
  for (const [path, text] of files) if (path.startsWith(`${SRC}/`) && !isTest(path)) componentsOf(path, text, components)
  forwardSuffixes(components)
  for (const [path, text] of files) {
    if (!path.startsWith(`${SRC}/`) || isTest(path)) continue
    for (const match of text.matchAll(/(?:\/\/|\/\*)\s*test-subj:\s*([A-Za-z0-9_.: -]+)/g)) {
      for (const value of match[1].trim().split(/\s+/)) if (SUBJ.test(value)) add(defs.statics, value, { path, line: lineOf(text, match.index) })
    }
    const names = new Set([...components.values()].map((component) => component.name))
    for (const name of names) {
      if (!text.includes(`<${name}`)) continue
      for (const component of importedFiles(path, text, name, components)) {
      if (component.path === path) continue
      for (const use of tagValues(text, name, component.prop)) {
        const base = use.value ?? (use.present ? undefined : component.fallback)
        for (const suffix of component.suffixes) {
          // a suffix ending with "-" goes on dynamically (`${testSubj}-code-${i}`): a prefix
          if (base !== undefined && suffix.endsWith('-') && SUBJ.test(base + suffix)) add(defs.prefixes, base + suffix, { path, line: use.line })
          else if (base !== undefined && SUBJ.test(base + suffix)) add(defs.statics, base + suffix, { path, line: use.line })
          else if (use.prefix && SUBJ.test(use.prefix)) add(defs.prefixes, use.prefix, { path, line: use.line })
        }
      }
      }
    }
  }
  defs.components = components
}

function add(map, key, where) {
  if (!map.has(key)) map.set(key, [])
  map.get(key).push(where)
}

function inventory(files) {
  const defs = { statics: new Map(), prefixes: new Map(), suffixes: new Set(), variables: [] }
  const testDefs = new Map() // per file di test: i componenti finti valgono solo nel loro file
  const uses = []
  const literals = new Set()
  for (const [path, text] of files) {
    if (path.startsWith(`${SRC}/`) && !isTest(path)) {
      definitionsOf(path, text, defs)
      buildersOf(path, text, defs)
      for (const match of text.matchAll(/(['"`])([A-Za-z0-9_.:-]+)\1/g)) literals.add(match[2])
    } else if (isTest(path)) {
      usesOf(path, text, uses)
      const own = { statics: new Map(), prefixes: new Map(), suffixes: new Set(), variables: [] }
      definitionsOf(path, text, own) // componenti finti dei vitest
      testDefs.set(path, own)
    }
  }
  derivedOf(files, defs)
  // le stringhe letterali dei test contano solo se coincidono con una definizione
  const real = uses.filter((use) => use.op !== 'literal' || defs.statics.has(use.value))
  return { defs, testDefs, uses: real, allUses: uses, literals }
}

const startsWithAny = (value, prefixes) => [...prefixes].some((prefix) => value.startsWith(prefix))

// Un uso dei test risolto da un insieme di definizioni?
function resolvesValue(value, defs) {
  return defs.statics.has(value) || startsWithAny(value, defs.prefixes.keys())
}
function resolves(use, defs) {
  if (use.op === '=' || use.op === 'literal') {
    if (resolvesValue(use.value, defs)) return true
    // composizione: `${testSubj}-value` con testSubj="dashboard-metric-weighings"
    return [...defs.suffixes].some((suffix) => use.value.endsWith(suffix) && resolvesValue(use.value.slice(0, -suffix.length), defs))
  }
  if (use.op === '^') {
    return [...defs.statics.keys(), ...defs.prefixes.keys()].some((def) => def.startsWith(use.value) || use.value.startsWith(def))
  }
  return true // $= *= ~= |=: non valutati
}

// Usi che puntano a una definizione (statica o prefisso).
function usesOfDefinition(def, isPrefix, uses) {
  return uses.filter((use) => {
    if (isPrefix) return (use.op === '^' && (use.value.startsWith(def) || def.startsWith(use.value))) || ((use.op === '=' || use.op === 'literal') && use.value.startsWith(def))
    if (use.op === '=' || use.op === 'literal') return use.value === def
    if (use.op === '^') return def.startsWith(use.value)
    return false
  })
}

const where = (list, max = 3) => {
  const unique = [...new Map(list.map((item) => [`${item.path}:${item.line}`, item])).values()]
  const shown = unique.slice(0, max).map((item) => `${item.path}:${item.line}`).join(', ')
  return unique.length > max ? `${shown} (+${unique.length - max})` : shown
}

// I data-test-subj nostri sono kebab-case; quelli in camelCase sono della libreria (EUI).
const kind = (value) => (/^\^?[a-z]+[A-Z]/.test(value) ? 'interno della libreria' : 'composto o rotto: controlla')

// ---------- esecuzione ----------
const head = inventory(readTree())
const report = {
  head: {
    statici: head.defs.statics.size,
    prefissi: head.defs.prefixes.size,
    variabili: head.defs.variables.length,
    usi_nei_test: head.uses.length,
    file_di_test: new Set(head.uses.map((use) => use.path)).size,
  },
}

const unresolved = new Map()
let testLocal = 0
let asLiteral = 0
for (const use of head.uses) {
  if (use.op === 'literal' || resolves(use, head.defs)) continue
  if (head.testDefs.has(use.path) && resolves(use, head.testDefs.get(use.path))) {
    testLocal++
    continue
  }
  if (use.op === '=' && head.literals.has(use.value)) {
    asLiteral++ // passato a un helper: select('campo', 'policy-stock-multi-owner')
    continue
  }
  add(unresolved, `${use.op === '^' ? '^' : ''}${use.value}`, use)
}
report.head.usi_di_componenti_finti_dei_test = testLocal
report.head.usi_risolti_come_stringa_nel_codice = asLiteral
report.head.usi_senza_definizione = unresolved.size

const usedStatics = new Set(head.uses.map((use) => use.value))
const unusedStatics = [...head.defs.statics.keys()].filter((def) => !usedStatics.has(def) && !head.uses.some((use) => use.op === '^' && def.startsWith(use.value)))
report.head.statici_mai_usati_dai_test = unusedStatics.length

let failing = []
if (BASE) {
  const base = inventory(readRef(BASE))
  const removed = []
  for (const [def, defined] of base.defs.statics) {
    if (head.defs.statics.has(def)) continue
    const status = startsWithAny(def, head.defs.prefixes.keys()) ? 'ora dinamico?' : head.literals.has(def) ? 'ancora come stringa: controlla' : 'rimosso'
    removed.push({ def, prefix: false, status, defined, headUses: usesOfDefinition(def, false, head.uses), baseUses: usesOfDefinition(def, false, base.uses) })
  }
  for (const [def, defined] of base.defs.prefixes) {
    if (head.defs.prefixes.has(def)) continue
    const still = [...head.defs.prefixes.keys(), ...head.defs.statics.keys()].some((other) => other.startsWith(def) || def.startsWith(other))
    removed.push({ def: `${def}…`, prefix: true, status: still ? 'prefisso cambiato?' : 'rimosso', defined, headUses: usesOfDefinition(def, true, head.uses), baseUses: usesOfDefinition(def, true, base.uses) })
  }
  const added = [...head.defs.statics.keys()].filter((def) => !base.defs.statics.has(def))
  failing = removed.filter((item) => item.status === 'rimosso' && (item.headUses.length || item.baseUses.length))
  report.base = { ref: BASE, rimossi: removed.length, rimossi_usati_dai_test: failing.length, aggiunti: added.length }
  report.rimossi = removed.map(({ def, status, defined, headUses, baseUses }) => ({
    data_test_subj: def,
    stato: status,
    definito_alla_base: where(defined, 2),
    usato_dai_test_della_testa: where(headUses),
    usato_dai_test_della_base: where(baseUses),
  }))
}

if (JSON_OUT) {
  report.usi_senza_definizione = [...unresolved].map(([value, list]) => ({ valore: value, tipo: kind(value), usi: list.length, dove: where(list) }))
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
} else {
  const h = report.head
  console.log('## data-test-subj: inventario della testa\n')
  console.log('| Voce | Numero |\n|---|---|')
  console.log(`| Definizioni statiche | ${h.statici} |`)
  console.log(`| Prefissi dinamici (template literal) | ${h.prefissi} |`)
  console.log(`| Definizioni da variabile (non viste) | ${h.variabili} |`)
  console.log(`| Usi nei test (${h.file_di_test} file) | ${h.usi_nei_test} |`)
  console.log(`| Statici mai usati dai test (informativo: restano, sono contratto) | ${h.statici_mai_usati_dai_test} |`)
  console.log(`| Usi risolti da componenti finti definiti nei test | ${h.usi_di_componenti_finti_dei_test} |`)
  console.log(`| Usi risolti come stringa passata a un helper del codice | ${h.usi_risolti_come_stringa_nel_codice} |`)
  console.log(`| Valori usati dai test senza definizione nel nostro codice | ${h.usi_senza_definizione} |`)
  if (unresolved.size) {
    console.log('\n### Usi senza definizione\nSelettori interni della libreria UI (da sostituire con data-test-subj nostri), definizioni da variabile o selettori rotti.\n')
    console.log('| Valore | Tipo | Usi | Dove |\n|---|---|---|---|')
    for (const [value, list] of [...unresolved].sort((a, b) => b[1].length - a[1].length).slice(0, 40)) {
      console.log(`| \`${value}\` | ${kind(value)} | ${list.length} | ${where(list)} |`)
    }
    if (unresolved.size > 40) console.log(`| … | | altri ${unresolved.size - 40} valori (usa --json) |`)
  }
  if (BASE) {
    const b = report.base
    console.log(`\n## Confronto con ${b.ref}\n`)
    console.log(`Definizioni presenti alla base e assenti alla testa: ${b.rimossi}; usate dai test: **${b.rimossi_usati_dai_test}**; definizioni nuove: ${b.aggiunti}.`)
    if (report.rimossi.length) {
      console.log('\n| data-test-subj | Stato | Definito alla base | Test della testa | Test della base |\n|---|---|---|---|---|')
      for (const row of report.rimossi) {
        console.log(`| \`${row.data_test_subj}\` | ${row.stato} | ${row.definito_alla_base} | ${row.usato_dai_test_della_testa || '—'} | ${row.usato_dai_test_della_base || '—'} |`)
      }
    }
  }
}
// exitCode, not exit(): exit() would cut stdout short on a pipe
process.exitCode = failing.length ? 1 : 0
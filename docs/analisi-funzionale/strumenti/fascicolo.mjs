#!/usr/bin/env node
// Fascicoli di revisione dell'analisi funzionale: dai casi d'uso in Markdown (docs/analisi-funzionale/casi-uso)
// genera un file HTML autonomo per ruolo, da aprire nel browser o stampare, con le caselle di risposta su ogni
// regola e il pulsante che scarica le risposte in Markdown (docs/analisi-funzionale/revisioni/).
// Nessuna dipendenza: solo Node. Legge solo la parte per gli utenti (prima di `<!-- tecnico -->`).
//
//   node docs/analisi-funzionale/strumenti/fascicolo.mjs              tutti i fascicoli in fascicoli/
//   node docs/analisi-funzionale/strumenti/fascicolo.mjs --ruolo Ufficio
//   node docs/analisi-funzionale/strumenti/fascicolo.mjs --breve      solo i fascicoli brevi (le domande di ogni ruolo)
//   node docs/analisi-funzionale/strumenti/fascicolo.mjs --controlla  controlla i casi d'uso, non genera nulla
//   node docs/analisi-funzionale/strumenti/fascicolo.mjs --riepiloghi scrive indice.md, domande-aperte.md, differenze-trovate.md e scelte-provvisorie.md
//                                                                     (esce con 1 se vi resta un collegamento rotto)
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, join, relative, resolve, basename } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const UC_DIR = join(ROOT, 'casi-uso')
const OUT_DIR = join(ROOT, 'fascicoli')
const ROLES = ['Titolare', 'Amministrazione', 'Ufficio', 'Pesatore', 'Mulettista', 'Molitura', 'Banco', 'Socio']
const TYPES = ['Blocco', 'Conferma', 'Avviso', 'Calcolo', 'Automatico', 'Permesso', 'Registro']
const TECH_MARK = '<!-- tecnico -->'
// A value inside a RegExp, with its special characters escaped: roles, IDs and headings become literal text
// (the role may come from the command line).
const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// Whether a «Per chi» cell names the role as a whole word.
const namesRole = (cell, role) => new RegExp(`\\b${escapeRegExp(role)}\\b`, 'i').test(cell || '')
const EXTRA_DOCS = [{ file: 'regole-configurabili.md', roles: ['Titolare', 'Amministrazione'] }]

// ── lettura ──────────────────────────────────────────────────────────────────────────────────────────────
function walk(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walk(path) : name.endsWith('.md') ? [path] : []
  })
}

function frontMatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/)
  if (!m) return { meta: {}, body: text }
  const meta = {}
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([\w-]+):\s*(.*)$/)
    if (!kv) continue
    const value = kv[2].trim()
    meta[kv[1]] = value.startsWith('[') ? value.slice(1, -1).split(',').map((s) => s.trim()).filter(Boolean) : value
  }
  return { meta, body: text.slice(m[0].length) }
}

function load(path) {
  const text = readFileSync(path, 'utf8')
  const { meta, body } = frontMatter(text)
  const cut = body.indexOf(TECH_MARK)
  return { path, meta, body, user: cut >= 0 ? body.slice(0, cut) : body, hasTech: cut >= 0 }
}

// ── Markdown (il sottoinsieme del modello) ───────────────────────────────────────────────────────────────
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function inline(text, ctx) {
  const codes = []
  let s = esc(text).replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`)
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => ctx.link(label, href))
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`)
}

function splitRow(line) {
  const cells = []
  let cur = ''
  let inCode = false
  const body = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]
    if (ch === '\\' && body[i + 1] === '|') { cur += '|'; i++; continue }
    if (ch === '`') inCode = !inCode
    if (ch === '|' && !inCode) { cells.push(cur.trim()); cur = ''; continue }
    cur += ch
  }
  cells.push(cur.trim())
  return cells
}

function typeCell(cell, ctx) {
  const parts = cell.split('·').map((p) => p.trim()).filter(Boolean)
  return parts.map((p, i) => {
    if (i === 0 && TYPES.includes(p)) return `<span class="tipo tipo-${p.toLowerCase()}">${esc(p)}</span>`
    if (/provvisoria/.test(p)) return `<span class="tag tag-provvisoria">${esc(p)}</span>`
    if (/^decisa/.test(p)) return `<span class="tag tag-decisa">${esc(p)}</span>`
    if (/^obbligo di legge/.test(p)) return `<span class="tag tag-obbligo">${esc(p)}</span>`
    if (/^cambiata/.test(p)) return `<span class="tag tag-cambiata">${esc(p)}</span>`
    if (/configurabile/.test(p)) return `<span class="tag">${esc(p)}</span>`
    return inline(p, ctx)
  }).join(' ')
}

function table(lines, ctx) {
  const rows = lines.map(splitRow)
  const head = rows[0]
  const data = rows.slice(2)
  const review = head[0] === 'ID' && ctx.review
  const typeCol = head.indexOf('Tipo')
  const whoCol = head.indexOf('Per chi')
  const whyCol = head.findIndex((h) => h.startsWith('Perché'))
  let html = '<table><thead><tr>' + head.map((h) => `<th>${inline(h, ctx)}</th>`).join('')
  if (review) html += '<th class="risposta">La vostra risposta</th>'
  html += '</tr></thead><tbody>'
  for (const row of data) {
    const id = row[0]
    const key = `${ctx.ucId}/${id}`
    const forYou = whoCol >= 0 && ctx.role && namesRole(row[whoCol], ctx.role)
    const decided = whyCol >= 0 && isDecided(row[whyCol])
    const classes = [forYou && 'per-voi', decided && 'decisa'].filter(Boolean).join(' ')
    html += `<tr id="${esc(key)}"${classes ? ` class="${classes}"` : ''}>`
    row.forEach((cell, i) => {
      if (i === 0 && head[0] === 'ID') html += `<td class="id">${esc(cell)}</td>`
      else if (i === typeCol) html += `<td class="tipo-col">${typeCell(cell, ctx)}</td>`
      else html += `<td>${inline(cell, ctx)}</td>`
    })
    if (review) html += `<td class="risposta">${controls(key, /^D\d/.test(id), ctx, decided)}</td>`
    html += '</tr>'
    if (review) ctx.items.push({ key, uc: ctx.ucId, id, text: row[1] || '' })
  }
  return html + '</tbody></table>'
}

// A question already decided (on the owner's delegation): its «Perché» opens with this, and the
// booklets and domande-aperte.md list it apart from the open ones.
const DECIDED = /^(Decisa (dall'integratore|dal titolare)|Obbligo di legge)\b/
function isDecided(why) {
  return DECIDED.test((why || '').trim())
}

function controls(key, question, ctx, decided = false) {
  const k = esc(key)
  if (question) {
    const hint = decided ? 'Solo se qualcosa non va' : 'La vostra risposta'
    return `<textarea data-key="${k}" data-kind="risposta" rows="2" placeholder="${hint}"></textarea>`
  }
  const opt = (value, label) =>
    `<label><input type="radio" name="${k}" data-key="${k}" value="${value}"> ${label}</label>`
  return `<div class="scelte">${opt('giusta', 'Giusta')}${opt('da-cambiare', 'Da cambiare')}${opt('non-so', 'Non so')}</div>` +
    `<textarea data-key="${k}" data-kind="nota" rows="1" placeholder="Come funziona da voi? (facoltativo)"></textarea>`
}

function markdown(src, ctx) {
  const lines = src.split('\n')
  const out = []
  let para = []
  const lists = [] // stack di { type, indent }
  const flushPara = () => { if (para.length) out.push(`<p>${inline(para.join(' '), ctx)}</p>`); para = [] }
  const closeLists = (indent = -1) => {
    while (lists.length && lists.at(-1).indent > indent) out.push(`</li></${lists.pop().type}>`)
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^\s*<!--.*-->\s*$/.test(line)) continue
    if (line.startsWith('```')) {
      flushPara(); closeLists()
      const code = []
      while (++i < lines.length && !lines[i].startsWith('```')) code.push(lines[i])
      out.push(`<pre>${esc(code.join('\n'))}</pre>`)
      continue
    }
    if (!line.trim()) { flushPara(); continue }
    const h = line.match(/^(#{1,4})\s+(.*)$/)
    if (h) {
      flushPara(); closeLists()
      const level = Math.min(h[1].length + 1, 5) // il titolo del caso d'uso diventa h2 nel fascicolo
      out.push(`<h${level}>${inline(h[2], ctx)}</h${level}>`)
      continue
    }
    if (line.trim().startsWith('|')) {
      flushPara(); closeLists()
      const block = []
      while (i < lines.length && lines[i].trim().startsWith('|')) block.push(lines[i++])
      i--
      out.push(table(block, ctx))
      continue
    }
    const li = line.match(/^(\s*)([-*]|\d+\.)\s+(.*)$/)
    if (li) {
      flushPara()
      const indent = li[1].length
      const type = /\d/.test(li[2]) ? 'ol' : 'ul'
      if (lists.length && lists.at(-1).indent > indent) closeLists(indent)
      if (!lists.length || lists.at(-1).indent < indent) {
        lists.push({ type, indent })
        out.push(`<${type}><li>${inline(li[3], ctx)}`)
      } else {
        out.push(`</li><li>${inline(li[3], ctx)}`)
      }
      continue
    }
    if (line.startsWith('>')) { flushPara(); closeLists(); out.push(`<blockquote>${inline(line.replace(/^>\s?/, ''), ctx)}</blockquote>`); continue }
    if (lists.length && /^\s+\S/.test(line)) { out.push(' ' + inline(line.trim(), ctx)); continue }
    closeLists()
    para.push(line.trim())
  }
  flushPara(); closeLists()
  return out.join('\n')
}

// ── fascicolo ────────────────────────────────────────────────────────────────────────────────────────────
function linker(doc, included) {
  return (label, href) => {
    if (/^https?:/.test(href)) return `<a href="${esc(href)}">${label}</a>`
    const target = resolve(dirname(doc.path), href.split('#')[0])
    const hit = included.get(target)
    return hit ? `<a href="#${esc(hit)}">${label}</a>` : `<span class="rif">${label}</span>`
  }
}

function render(title, role, docs) {
  const included = new Map(docs.map((d) => [d.path, d.meta.id || basename(d.path, '.md')]))
  const items = []
  const sections = docs.map((doc) => {
    const ucId = doc.meta.id || basename(doc.path, '.md')
    const ctx = { ucId, role, review: true, items, link: linker(doc, included) }
    const meta = doc.meta.id
      ? `<p class="meta">Versione ${esc(doc.meta.versione || '1')} · aggiornato il ${esc(doc.meta.aggiornato || '')} · ` +
        `revisori: ${esc([].concat(doc.meta.revisori || []).join(', '))}</p>`
      : ''
    return `<section class="uc" id="${esc(ucId)}" data-uc="${esc(ucId)}" data-versione="${esc(doc.meta.versione || '1')}" ` +
      `data-titolo="${esc(doc.meta.titolo || ucId)}">${markdown(doc.user, ctx).replace(/<\/h2>/, `</h2>${meta}`)}</section>`
  })
  const toc = docs.map((d) => {
    const id = d.meta.id || basename(d.path, '.md')
    return `<li><a href="#${esc(id)}">${esc(d.meta.id ? `${d.meta.id} · ${d.meta.titolo}` : 'Regole configurabili')}</a></li>`
  }).join('')
  const commit = [...new Set(docs.map((d) => d.meta.codice).filter(Boolean))].join(', ')
  const values = {
    TITLE: esc(title),
    ROLE: esc(role || 'tutti'),
    COMMIT: esc(commit),
    COUNT: String(items.length),
    TOC: toc,
    BODY: sections.join('\n'),
    STORE: JSON.stringify(`analisi-funzionale:${role || 'tutti'}:${commit}`),
  }
  return PAGE.replace('{{INTRO}}', INTRO_FULL).replace(/\{\{(\w+)\}\}/g, (_, name) => values[name])
}


// ── fascicolo breve: solo le domande del ruolo, con le regole che citano ────────────────────────────────
function section(text, heading) {
  const m = text.match(new RegExp(`^## ${escapeRegExp(heading)}\\s*\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm'))
  return m ? m[1].trim() : ''
}

function renderBrief(title, role, docs) {
  const items = []
  const included = new Map(docs.map((d) => [d.path, d.meta.id]))
  const sections = []
  for (const doc of docs) {
    const ucId = doc.meta.id
    const ctx = { ucId, role, review: false, items, link: linker(doc, included) }
    const rules = new Map(tablesAfter(doc.user, 'Regole').map((r) => [r[0], r[1]]))
    const variants = new Map(tablesAfter(doc.user, 'Varianti').map((r) => [r[0], `${r[1]}: ${r[2] || ''}`]))
    const questions = tablesAfter(doc.user, 'Domande per il frantoio')
      .filter((q) => !role || namesRole(q[2], role))
    if (!questions.length) continue
    // the open questions first; the decided ones after, under their own heading
    const open = questions.filter((q) => !isDecided(q[3]))
    const decided = questions.filter((q) => isDecided(q[3]))
    let rows = ''
    for (const [index, [id, question, , why]] of [...open, ...decided].entries()) {
      const isDone = index >= open.length
      if (isDone && index === open.length) {
        rows += '<tr class="gruppo"><td colspan="3">Già decise, o obblighi di legge: scrivete solo se qualcosa non va</td></tr>'
      }
      const key = `${ucId}/${id}`
      const refs = [...new Set(`${question} ${why || ''}`.match(/\b[RV]\d+\b/g) || [])]
      const cited = refs.map((r) => rules.has(r) ? `<li><strong>${r}</strong> ${inline(rules.get(r), ctx)}</li>`
        : variants.has(r) ? `<li><strong>${r}</strong> ${inline(variants.get(r), ctx)}</li>` : '').join('')
      rows += `<tr id="${esc(key)}"${isDone ? ' class="decisa"' : ''}><td class="id">${esc(id)}</td><td><p class="domanda">${inline(question, ctx)}</p>` +
        `<p class="perche">${inline(why || '', ctx)}</p>${cited ? `<ul class="citate">${cited}</ul>` : ''}</td>` +
        `<td class="risposta">${controls(key, true, ctx, isDone)}</td></tr>`
      items.push({ key, uc: ucId, id, text: question })
    }
    const intro = section(doc.user, 'In breve')
    sections.push(`<section class="uc" id="${esc(ucId)}" data-uc="${esc(ucId)}" data-versione="${esc(doc.meta.versione || '1')}" ` +
      `data-titolo="${esc(doc.meta.titolo)}"><h2>${esc(ucId)} · ${esc(doc.meta.titolo)}</h2>${markdown(intro, ctx)}` +
      `<table><thead><tr><th>ID</th><th>Domanda, perché la facciamo e regole citate</th><th class="risposta">La vostra risposta</th></tr></thead>` +
      `<tbody>${rows}</tbody></table></section>`)
  }
  if (!sections.length) return null
  const toc = [...sections.keys()].length ? docs.filter((d) => sections.some((s) => s.includes(`id="${d.meta.id}"`)))
    .map((d) => `<li><a href="#${esc(d.meta.id)}">${esc(`${d.meta.id} · ${d.meta.titolo}`)}</a></li>`).join('') : ''
  const commit = [...new Set(docs.map((d) => d.meta.codice).filter(Boolean))].join(', ')
  const values = {
    TITLE: esc(title), ROLE: esc(role || 'tutti'), COMMIT: esc(commit), COUNT: String(items.length), TOC: toc,
    BODY: sections.join('\n'), STORE: JSON.stringify(`analisi-funzionale:breve:${role || 'tutti'}:${commit}`),
  }
  return PAGE.replace('{{INTRO}}', INTRO_BRIEF).replace(/\{\{(\w+)\}\}/g, (_, name) => values[name])
}

// ── controllo ────────────────────────────────────────────────────────────────────────────────────────────
const TECH_WORDS = /\b(endpoint|API|backend|frontend|serializer|viewset|select_for_update|AdminPolicy|JSON|HTTP|websocket|payload)\b|\b(errore|codice|stato) [45]\d\d\b|\.py\b|\.jsx?\b|\b[a-z]+_[a-z_]+\b/

function check(docs) {
  const problems = []
  const ids = new Map()
  for (const doc of docs) {
    const rel = relative(ROOT, doc.path)
    const add = (msg) => problems.push(`${rel}: ${msg}`)
    const id = doc.meta.id
    for (const field of ['id', 'titolo', 'area', 'attori', 'revisori', 'stato', 'versione', 'aggiornato', 'codice']) {
      if (!doc.meta[field]) add(`manca il campo "${field}" nell'intestazione`)
    }
    if (id && !basename(doc.path).startsWith(id + '-')) add(`il nome del file non inizia con ${id}-`)
    if (id && ids.has(id)) add(`ID ${id} già usato in ${ids.get(id)}`)
    if (id) ids.set(id, rel)
    for (const r of [].concat(doc.meta.revisori || [])) if (!ROLES.includes(r)) add(`revisore sconosciuto "${r}"`)
    if (!doc.hasTech) add(`manca la riga ${TECH_MARK}`)
    if (!new RegExp(`^# ${escapeRegExp(id)} · `, 'm').test(doc.body)) add(`il titolo non è "# ${id} · …"`)
    if (!/^## Regole$/m.test(doc.user)) add('manca la sezione "## Regole"')
    // ID unici per tabella e tipi ammessi
    const seen = new Set()
    for (const line of doc.user.split('\n')) {
      if (!/^\|\s*[A-Z]+\d+\s*\|/.test(line)) continue
      const cells = splitRow(line)
      if (seen.has(cells[0])) add(`ID ${cells[0]} ripetuto`)
      seen.add(cells[0])
      if (/^R\d/.test(cells[0]) && cells.length >= 3) {
        const type = cells[2].split('·')[0].trim()
        if (!TYPES.includes(type)) add(`${cells[0]}: tipo "${type}" non ammesso`)
      }
      if (/^D\d/.test(cells[0]) && cells.length < 4) add(`${cells[0]}: manca la colonna «Per chi»`)
    }
    // termini tecnici nella parte per gli utenti (fuori dai collegamenti)
    doc.user.split('\n').forEach((line, n) => {
      const plain = line.replace(/\]\([^)]*\)/g, ']').replace(/^---$/, '')
      const m = plain.match(TECH_WORDS)
      if (m && !line.startsWith('---') && !/^(id|titolo|area|attori|revisori|stato|versione|aggiornato|codice):/.test(line)) {
        add(`riga ${n + 1}: termine tecnico "${m[0]}" nella parte per gli utenti`)
      }
    })
    // collegamenti
    for (const m of doc.body.matchAll(/\]\(([^)\s#]+\.md)(#[^)]*)?\)/g)) {
      if (!existsSync(resolve(dirname(doc.path), m[1]))) add(`collegamento rotto: ${m[1]}`)
    }
  }
  return problems
}


// ── riepiloghi ───────────────────────────────────────────────────────────────────────────────────────────
// A cell copied from a use case into a summary at ROOT: its relative links, written from the use case's
// folder, are rebased on ROOT. URLs, anchors and absolute paths stay as they are.
function rebaseLinks(text, fromDir) {
  return (text || '').replace(/\]\(([^)\s]+)\)/g, (all, href) => {
    if (/^([a-z][a-z0-9+.-]*:|#|\/)/i.test(href)) return all
    const cut = href.indexOf('#')
    const [path, anchor] = cut < 0 ? [href, ''] : [href.slice(0, cut), href.slice(cut)]
    return `](${relative(ROOT, resolve(fromDir, path))}${anchor})`
  })
}

// The relative links of a generated summary whose file does not exist.
function deadLinks(file) {
  const text = readFileSync(join(ROOT, file), 'utf8')
  return [...text.matchAll(/\]\(([^)\s#]+)(#[^)]*)?\)/g)]
    .map((m) => m[1])
    .filter((href) => !/^([a-z][a-z0-9+.-]*:|\/)/i.test(href) && !existsSync(resolve(ROOT, href)))
}

function tablesAfter(text, heading) {
  const start = text.search(new RegExp(`^## ${escapeRegExp(heading)}\\s*$`, 'm'))
  if (start < 0) return []
  const rest = text.slice(start).split('\n').slice(1)
  const rows = []
  for (const line of rest) {
    if (line.startsWith('## ')) break
    if (/^\|\s*[A-Z]+\d+\s*\|/.test(line)) rows.push(splitRow(line))
  }
  return rows
}


const AREAS = [
  ['accesso', 'Accesso, ruoli e funzionamento senza rete'],
  ['clienti', 'Clienti'],
  ['conferimento', 'Conferimento e pesate'],
  ['molitura', 'Coda e molitura'],
  ['olio', 'Olio: ritiro, molenda, botti, autoconsumo'],
  ['pagamenti', 'Prezzi, addebiti e pagamenti'],
  ['fatture', 'Fatture elettroniche e registratore telematico'],
  ['prodotto', 'Confezionamento, etichette e vendita'],
  ['sottoprodotti', 'Sottoprodotti'],
  ['qualita', 'Qualità e HACCP'],
  ['sian', 'Registro SIAN'],
  ['conto-proprio', 'Conto proprio'],
  ['cooperativa', 'Cooperativa'],
  ['comunicazione', 'Comunicazione con clienti e ufficio'],
  ['controllo', 'Controllo e regole'],
]

function countRows(doc, prefix) {
  return doc.user.split('\n').filter((l) => new RegExp(`^\\|\\s*${escapeRegExp(prefix)}\\d+\\s*\\|`).test(l)).length
}

function writeIndex(docs) {
  const before = existsSync(join(ROOT, 'indice.md')) ? readFileSync(join(ROOT, 'indice.md'), 'utf8') : ''
  const planned = new Set([...before.matchAll(/^\| (UC-[A-Z]+-\d+) \|/gm)].map((m) => m[1]))
  let out = '<!-- Generato da strumenti/fascicolo.mjs --riepiloghi dalle intestazioni dei casi d\'uso: non modificare a mano. -->\n\n' +
    '# Indice dei casi d\'uso\n\nOgni riga è un lavoro del frantoio. «Revisori» dice chi deve leggerlo e confermarlo; ' +
    '«Regole» e «Domande» quante righe ci sono da controllare.\n'
  let total = { uc: 0, r: 0, d: 0 }
  for (const [folder, title] of AREAS) {
    const mine = docs.filter((d) => relative(UC_DIR, d.path).startsWith(folder + '/'))
    if (!mine.length) continue
    out += `\n## ${title}\n| ID | Caso d'uso | Revisori | Regole | Domande | Stato |\n|---|---|---|---|---|---|\n`
    for (const d of mine) {
      const r = countRows(d, 'R'); const q = countRows(d, 'D')
      total.uc++; total.r += r; total.d += q
      planned.delete(d.meta.id)
      out += `| ${d.meta.id} | [${d.meta.titolo}](${relative(ROOT, d.path)}) | ${[].concat(d.meta.revisori || []).join(', ')} | ${r} | ${q} | ${d.meta.stato || ''} |\n`
    }
  }
  out += `\nTotale: ${total.uc} casi d'uso, ${total.r} regole, ${total.d} domande.\n\n## Documenti di supporto\n` +
    '- [Regole configurabili](regole-configurabili.md): ogni impostazione delle «Regole amministrative», con il valore iniziale e i casi d\'uso che cambia.\n' +
    '- [Domande aperte](domande-aperte.md): tutte le domande dei casi d\'uso, per persona.\n' +
    '- [Sintesi delle differenze](sintesi-differenze.md): i probabili errori più importanti, in ordine di gravità.\n' +
    '- [Scelte provvisorie](scelte-provvisorie.md): le scelte ancora da confermare e quelle decise dall\'integratore su delega del titolare, con la domanda collegata.\n' +
    '- [Differenze trovate](differenze-trovate.md): per chi sviluppa, i probabili errori trovati durante l\'analisi.\n' +
    '- [Glossario](glossario.md) e [Attori](attori.md).\n'
  if (planned.size) out += `\n## Casi d'uso previsti e non ancora scritti\n${[...planned].map((id) => `- ${id}`).join('\n')}\n`
  writeFileSync(join(ROOT, 'indice.md'), out)
  console.log(`indice.md: ${total.uc} casi d'uso, ${total.r} regole, ${total.d} domande` + (planned.size ? `; mancano ${[...planned].join(', ')}` : ''))
}

// ── elenco delle scelte provvisorie ─────────────────────────────────────────────────────────────────────
function writeProvisional(docs) {
  const rows = []
  const decidedRows = []
  const lawRows = []
  const settings = existsSync(join(ROOT, 'regole-configurabili.md')) ? load(join(ROOT, 'regole-configurabili.md')) : null
  for (const doc of docs) {
    const fix = (text) => rebaseLinks(text, dirname(doc.path))
    const rules = tablesAfter(doc.user, 'Regole')
    const questions = tablesAfter(doc.user, 'Domande per il frantoio')
    for (const [id, text, type] of rules) {
      const provisional = /provvisoria/.test(type || '')
      const law = /obbligo di legge/.test(type || '')
      if (!provisional && !law && !/decisa dall'integratore/.test(type || '')) continue
      const linked = questions.filter((q) => new RegExp(`\\b${escapeRegExp(id)}\\b`).test(`${q[1]} ${q[3] || ''}`)).map((q) => `${q[0]} (${q[2]})`)
      ;(provisional ? rows : law ? lawRows : decidedRows).push(`| [${doc.meta.id}](${relative(ROOT, doc.path)})/${id} | ${fix(text)} | ${linked.join(', ') || '—'} |`)
    }
  }
  const coming = []
  for (const doc of docs) {
    const fix = (text) => rebaseLinks(text, dirname(doc.path))
    for (const [id, question, who, why] of tablesAfter(doc.user, 'Domande per il frantoio')) {
      if (/correzione in arrivo/i.test(`${question} ${why || ''}`)) coming.push(`| [${doc.meta.id}](${relative(ROOT, doc.path)})/${id} | ${fix(question)} | ${who || ''} |`)
    }
  }
  const settingRows = []
  const decidedSettings = []
  if (settings) {
    for (const line of settings.user.split('\n')) {
      if (!/^\|\s*[A-Z]{3}\d+\s*\|/.test(line)) continue
      const provisional = /provvisoria/.test(line)
      if (!provisional && !/decisa dall'integratore/.test(line)) continue
      const c = splitRow(line)
      ;(provisional ? settingRows : decidedSettings).push(`| ${c[0]} | ${c[1]} | ${c[2]} | ${c[5] || ''} |`)
    }
  }
  const out = '<!-- Generato da strumenti/fascicolo.mjs --riepiloghi: non modificare a mano, si riscrive. -->\n\n' +
    '# Scelte provvisorie e scelte decise\n\n' +
    'Sono le cose che il programma fa in un certo modo perché qualcuno ha dovuto decidere prima di poterle chiedere al titolare: ' +
    'gli sviluppatori (le scelte di `piano-ripresa.md` §4.2), il parere di rilascio, o un pacchetto di correzioni.\n\n' +
    '- **Ancora provvisorie**: aspettano una domanda in pausa (consulenti, commercialista, collegamenti esterni) o un dato del frantoio ' +
    '(`piano-ripresa.md` §8). Ciascuna ha una domanda nel fascicolo del titolare.\n' +
    '- **Decise dall\'integratore il 30/12/2026**: il titolare ha chiesto di risolvere le domande aperte nel modo migliore, e le ha decise ' +
    'l\'integratore (`piano-ripresa.md` §4.3). Il titolare può sempre cambiarle; la loro domanda resta nei fascicoli, tra le «già decise».\n\n' +
    'Una scelta che non va bene diventa una modifica (vedi [README](README.md#dalla-revisione-alla-modifica)).\n\n' +
    `## Ancora provvisorie nei casi d'uso (${rows.length})\n\n| Regola | Che cosa fa oggi il programma | Domanda (per chi) |\n|---|---|---|\n${rows.join('\n')}\n\n` +
    `## Ancora provvisorie nelle impostazioni (${settingRows.length})\n\n| ID | Impostazione | Valore iniziale | Casi d'uso |\n|---|---|---|---|\n${settingRows.join('\n')}\n\n` +
    `## Decise dall'integratore nei casi d'uso (${decidedRows.length})\n\n| Regola | Che cosa fa il programma | Domanda (per chi) |\n|---|---|---|\n${decidedRows.join('\n')}\n\n` +
    `## Decise dall'integratore nelle impostazioni (${decidedSettings.length})\n\n| ID | Impostazione | Valore iniziale | Casi d'uso |\n|---|---|---|---|\n${decidedSettings.join('\n')}\n\n` +
    `## Obblighi di legge (${lawRows.length})\n\nNon sono scelte: il programma li applica perché lo chiede una norma, citata nella domanda collegata, e nessuna impostazione li toglie.\n\n| Regola | Che cosa fa il programma | Domanda (per chi) |\n|---|---|---|\n${lawRows.join('\n')}\n\n` +
    `## Nelle correzioni in arrivo (${coming.length})\n\nScelte già prese per correzioni non ancora nel rilascio: la regola si scriverà quando il codice entra.\n\n| Domanda | Testo | Per chi |\n|---|---|---|\n${coming.join('\n')}\n`
  writeFileSync(join(ROOT, 'scelte-provvisorie.md'), out)
  console.log(`scelte-provvisorie.md: provvisorie ${rows.length} regole e ${settingRows.length} impostazioni, ` +
    `decise ${decidedRows.length} regole e ${decidedSettings.length} impostazioni, obblighi di legge ${lawRows.length}, ${coming.length} in arrivo`)
}

function summaries(docs) {
  writeIndex(docs)
  writeProvisional(docs)
  const link = (doc) => `[${doc.meta.id}](${relative(ROOT, doc.path)})`
  const byRole = new Map(ROLES.map((r) => [r, { open: [], decided: [] }]))
  const findings = []
  for (const doc of docs) {
    const fix = (text) => rebaseLinks(text, dirname(doc.path))
    for (const [id, question, who, why] of tablesAfter(doc.user, 'Domande per il frantoio')) {
      for (const role of ROLES) {
        if (!namesRole(who, role)) continue
        byRole.get(role)[isDecided(why) ? 'decided' : 'open'].push(`| ${link(doc)}/${id} | ${fix(question)} | ${fix(why)} |`)
      }
    }
    const tech = doc.body.slice(doc.body.indexOf(TECH_MARK) + TECH_MARK.length)
    for (const [id, where, what, proposal] of tablesAfter(tech, 'Differenze trovate')) {
      findings.push(`| ${link(doc)}/${id} | ${fix(where)} | ${fix(what)} | ${fix(proposal)} |`)
    }
  }
  const head = '<!-- Generato da strumenti/fascicolo.mjs --riepiloghi: non modificare a mano, si riscrive. -->\n\n'
  let q = head + '# Domande aperte\n\nTutte le domande dei casi d\'uso, divise per la persona a cui le chiediamo. ' +
    'Una domanda per più persone compare in ciascuna. Le risposte si danno nel fascicolo di revisione. ' +
    'Per ogni persona vengono prima le domande aperte, poi quelle già decise dall\'integratore su delega del titolare ' +
    'e gli obblighi di legge, che si riaprono solo se qualcosa non va.\n'
  const tableOf = (rows) => `| Domanda | Testo | Perché la chiediamo |\n|---|---|---|\n${rows.join('\n')}\n`
  for (const [role, { open, decided }] of byRole) {
    if (!open.length && !decided.length) continue
    q += `\n## ${role} (${open.length} aperte, ${decided.length} già decise)\n\n`
    if (open.length) q += tableOf(open)
    if (decided.length) q += `\n### ${role}: già decise (${decided.length})\n\n${tableOf(decided)}`
  }
  writeFileSync(join(ROOT, 'domande-aperte.md'), q)
  const f = head + '# Differenze trovate\n\nPer chi sviluppa: comportamenti del codice che non seguono la specifica o sembrano errori, ' +
    'trovati scrivendo i casi d\'uso. Ognuno rimanda alla regola del caso d\'uso e, se serve una decisione, alla domanda collegata. ' +
    'Si correggono solo dopo la revisione del frantoio (vedi [README](README.md#dalla-revisione-alla-modifica)).\n\n' +
    `| Riferimento | Regola | Differenza | Proposta |\n|---|---|---|---|\n${findings.join('\n')}\n`
  writeFileSync(join(ROOT, 'differenze-trovate.md'), f)
  const count = (kind) => [...byRole.values()].reduce((n, r) => n + r[kind].length, 0)
  console.log(`domande-aperte.md: ${count('open')} righe aperte e ${count('decided')} già decise; differenze-trovate.md: ${findings.length} differenze`)
}

// ── main ──────────────────────────────────────────────────────────────────────────────────────────────────
function main() {
  const args = process.argv.slice(2)
  const docs = walk(UC_DIR).sort().map(load)

  if (args.includes('--riepiloghi')) {
    summaries(docs)
    const dead = ['indice.md', 'scelte-provvisorie.md', 'domande-aperte.md', 'differenze-trovate.md']
      .flatMap((file) => deadLinks(file).map((href) => `${file}: collegamento rotto: ${href}`))
    for (const line of dead) console.log(line)
    if (dead.length) process.exit(1)
    return
  }
  if (args.includes('--controlla')) {
    const problems = check(docs)
    for (const p of problems) console.log(p)
    console.log(`${docs.length} casi d'uso, ${problems.length} problemi`)
    process.exit(problems.length ? 1 : 0)
  }

  const roleArg = args.includes('--ruolo') ? args[args.indexOf('--ruolo') + 1] : null
  const brief = args.includes('--breve')
  if (roleArg !== null && !ROLES.includes(roleArg)) {
    console.error(`Ruolo sconosciuto: ${roleArg}. Ruoli: ${ROLES.join(', ')}.`)
    process.exit(2)
  }
  const roles = roleArg ? [roleArg] : [...ROLES, null]
  mkdirSync(OUT_DIR, { recursive: true })
  const extras = EXTRA_DOCS.filter((e) => existsSync(join(ROOT, e.file))).map((e) => ({ ...load(join(ROOT, e.file)), roles: e.roles }))
  const index = []
  for (const role of roles) {
    const label = esc(role || 'tutti i ruoli')
    const parts = []
    if (!brief) {
      const mine = docs.filter((d) => !role || [].concat(d.meta.revisori || []).includes(role))
      const extra = extras.filter((e) => !role || e.roles.includes(role))
      if (mine.length || extra.length) {
        const file = `fascicolo-${(role || 'completo').toLowerCase()}.html`
        const title = role ? `Revisione dell'analisi funzionale · ${role}` : 'Analisi funzionale · fascicolo completo'
        writeFileSync(join(OUT_DIR, file), render(title, role, [...mine, ...extra]))
        parts.push(`<a href="${file}">regole</a> (${mine.length} casi d'uso${extra.length ? ' e le regole configurabili' : ''})`)
        console.log(`${file}: ${mine.length} casi d'uso`)
      }
    }
    const html = renderBrief(`Decisioni da prendere · ${role || 'tutti i ruoli'}`, role, docs)
    if (html) {
      const file = `domande-${(role || 'tutti').toLowerCase()}.html`
      writeFileSync(join(OUT_DIR, file), html)
      const n = (html.match(/data-kind="risposta"/g) || []).length
      parts.unshift(`<a href="${file}">domande</a> (${n})`)
      console.log(`${file}: ${n} domande`)
    }
    if (parts.length) index.push(`<li><strong>${label}</strong>: ${parts.join(' · ')}</li>`)
  }
  writeFileSync(join(OUT_DIR, 'index.html'), `<!doctype html><html lang="it"><meta charset="utf-8"><title>Fascicoli di revisione</title>` +
    `<style>body{font:17px/1.5 system-ui,sans-serif;max-width:40rem;margin:3rem auto;color:#362518}a{color:#a95a18}</style>` +
    `<h1>Fascicoli di revisione</h1><p>Per ogni ruolo ci sono due fascicoli. Cominciate dalle <strong>domande</strong> (primo giro, breve); ` +
    `poi rivedete le <strong>regole</strong> (secondo giro, completo).</p><ul>${index.join('')}</ul></html>`)
}

// ── pagina ───────────────────────────────────────────────────────────────────────────────────────────────

const INTRO_FULL = `  <ol>
    <li>Leggete «In breve» e «Come si svolge».</li>
    <li>Per ogni regola scegliete <strong>Giusta</strong>, <strong>Da cambiare</strong> o <strong>Non so</strong>. Se è da cambiare, scrivete in due parole come funziona da voi.</li>
    <li>Rispondete alle domande: quelle evidenziate sono per voi (ruolo: {{ROLE}}). Quelle che iniziano con «Decisa dall'integratore» hanno già una risposta, data su delega del titolare, e quelle con «Obbligo di legge» non sono scelte: scrivete solo se qualcosa non va.</li>
    <li>Alla fine premete <strong>Scarica le risposte</strong> e consegnate il file. Le risposte restano salvate in questo browser anche se chiudete la pagina.</li>
  </ol>`
const INTRO_BRIEF = `  <p>Questo è il <strong>primo giro</strong>: ci sono solo le domande per voi (ruolo: {{ROLE}}), con le regole a cui si riferiscono. Le regole complete le rivedrete dopo, nel fascicolo del vostro ruolo.</p>
  <ol>
    <li>Leggete la domanda e il perché la facciamo.</li>
    <li>Scrivete la risposta come la direste a voce. «Non so» o «chiedere a …» vanno benissimo.</li>
    <li>In fondo a ogni caso d'uso ci sono le domande già decise su delega del titolare, e gli obblighi di legge: scrivete solo se qualcosa non va.</li>
    <li>Potete fermarvi e riprendere quando volete: le risposte restano salvate in questo browser.</li>
    <li>Alla fine premete <strong>Scarica le risposte</strong> e consegnate il file.</li>
  </ol>`

const PAGE = `<!doctype html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{{TITLE}}</title>
<style>
:root{--fondo:#fffaf0;--carta:#fff;--testo:#362518;--primario:#a95a18;--oliva:#9e9c5c;--beige:#f8edd8;--bordo:#e6d7bd}
*{box-sizing:border-box}
body{margin:0;background:var(--fondo);color:var(--testo);font:17px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
header.barra{position:sticky;top:0;z-index:2;background:var(--testo);color:#fff;padding:.6rem 1rem;display:flex;gap:1rem;align-items:center;flex-wrap:wrap}
header.barra h1{font-size:1.05rem;margin:0;flex:1 1 20rem}
header.barra input{font:inherit;padding:.3rem .5rem;border-radius:.3rem;border:0;width:11rem}
header.barra button{font:inherit;padding:.35rem .8rem;border-radius:.3rem;border:0;background:var(--primario);color:#fff;cursor:pointer}
header.barra .stato{font-size:.9rem;opacity:.9}
main{max-width:72rem;margin:0 auto;padding:1rem 1.25rem 4rem}
.intro{background:var(--carta);border:1px solid var(--bordo);border-radius:.5rem;padding:1rem 1.25rem;margin:1rem 0}
.intro ol{margin:.3rem 0 .3rem 1.2rem;padding:0}
nav.indice ul{columns:2;padding-left:1.2rem}
section.uc{background:var(--carta);border:1px solid var(--bordo);border-radius:.5rem;padding:.5rem 1.5rem 1.5rem;margin:1.5rem 0}
h2{color:var(--primario);font-size:1.5rem;margin:1rem 0 .2rem}
h3{font-size:1.15rem;margin:1.6rem 0 .4rem;border-bottom:2px solid var(--beige);padding-bottom:.2rem}
p.meta{margin:0 0 1rem;color:#7a6650;font-size:.9rem}
table{border-collapse:collapse;width:100%;margin:.5rem 0 1rem;font-size:.95rem}
th,td{border:1px solid var(--bordo);padding:.4rem .55rem;vertical-align:top;text-align:left}
th{background:var(--beige)}
td.id{font-weight:700;white-space:nowrap}
tr.per-voi td{background:#fff3d6}
tr.per-voi td.id::after{content:" · per voi";font-weight:400;color:var(--primario);font-size:.8rem}
td.risposta,th.risposta{width:17rem;background:#fcfbf7}
.scelte{display:flex;flex-wrap:wrap;gap:.2rem .7rem;font-size:.9rem}
.scelte label{cursor:pointer;white-space:nowrap}
textarea{width:100%;font:inherit;font-size:.9rem;margin-top:.3rem;padding:.25rem .4rem;border:1px solid var(--bordo);border-radius:.25rem;resize:vertical}
tr.risposto td.risposta{background:#eef3e1}
@media screen{tr:not(.mostra-nota) textarea[data-kind=nota]{display:none}}
tr.da-cambiare td.risposta{background:#fde8d8}
.tipo{display:inline-block;padding:.05rem .45rem;border-radius:1rem;font-size:.8rem;font-weight:600;background:#eee}
.tipo-blocco{background:#f6d1cc;color:#7a1d10}.tipo-conferma{background:#fbe0c2;color:#6e3a05}.tipo-avviso{background:#fbf0b8;color:#5f4b00}
.tipo-calcolo{background:#d8e6f3;color:#16395a}.tipo-automatico{background:#e4e4e4;color:#333}.tipo-permesso{background:#e6dcf2;color:#3f2161}
.tipo-registro{background:#dfeccd;color:#2f4a12}
.tag{display:inline-block;font-size:.75rem;border:1px solid var(--oliva);color:#5c5a2c;border-radius:1rem;padding:0 .4rem}
.tag-provvisoria{border-color:var(--primario);color:var(--primario);font-weight:600}
.tag-cambiata{border-color:#2f4a12;background:#dfeccd;color:#2f4a12;font-weight:600}
.tag-decisa{border-color:#5f5a52;color:#4a463f;font-weight:600}
.tag-obbligo{border-color:#5f5a52;background:#eeeae3;color:#3d3a34;font-weight:600}
tr.decisa td{background:#f7f5f0}
tr.decisa p.domanda{font-weight:500}
tr.gruppo td{background:var(--beige);font-weight:600;font-size:.92rem}
code{background:var(--beige);padding:0 .25rem;border-radius:.2rem}
p.domanda{margin:0 0 .3rem;font-weight:600}
p.perche{margin:0 0 .3rem;color:#5a4632;font-size:.92rem}
ul.citate{margin:.2rem 0 0;padding-left:1.1rem;font-size:.88rem;color:#4a3a2a}
.rif{text-decoration:underline dotted}
a{color:var(--primario)}
@media print{
  header.barra,nav.indice,.solo-schermo{display:none}
  body{background:#fff;font-size:11pt}
  main{max-width:none;padding:0}
  section.uc{border:0;padding:0;margin:0;page-break-before:always}
  td.risposta{width:6.5cm}
  textarea{border:0;border-bottom:1px solid #999;border-radius:0;min-height:1.6cm;resize:none}
  tr{page-break-inside:avoid}
}
</style></head>
<body>
<header class="barra">
  <h1>{{TITLE}}</h1>
  <label>Chi risponde <input id="chi" placeholder="ruolo e iniziali"></label>
  <span class="stato"><span id="fatte">0</span> risposte su {{COUNT}}</span>
  <button id="scarica" type="button">Scarica le risposte</button>
  <button type="button" onclick="window.print()">Stampa</button>
</header>
<main>
<div class="intro">
  <p><strong>Che cos'è.</strong> Ogni sezione descrive un lavoro del frantoio e come lo fa <em>oggi</em> il gestionale (versione del programma {{COMMIT}}). Ci serve sapere se è giusto.</p>
{{INTRO}}
  <p class="solo-schermo">Preferite la carta? Premete <strong>Stampa</strong>: le caselle e le righe per le note escono sul foglio.</p>
</div>
<nav class="indice"><strong>Indice</strong><ul>{{TOC}}</ul></nav>
{{BODY}}
</main>
<script>
(() => {
  const STORE = {{STORE}}
  const saved = JSON.parse(localStorage.getItem(STORE) || '{}')
  const chi = document.getElementById('chi')
  chi.value = saved['__chi'] || ''
  const save = () => localStorage.setItem(STORE, JSON.stringify(saved))
  const paint = (key) => {
    const row = document.getElementById(key)
    if (!row) return
    const v = saved[key] || {}
    row.classList.toggle('risposto', Boolean(v.esito || v.risposta))
    row.classList.toggle('da-cambiare', v.esito === 'da-cambiare')
    row.classList.toggle('mostra-nota', v.esito === 'da-cambiare' || v.esito === 'non-so' || Boolean(v.nota))
  }
  const count = () => {
    document.getElementById('fatte').textContent =
      Object.entries(saved).filter(([k, v]) => k !== '__chi' && (v.esito || v.risposta)).length
  }
  document.querySelectorAll('[data-key]').forEach((el) => {
    const key = el.dataset.key
    const v = saved[key] || {}
    if (el.type === 'radio') el.checked = v.esito === el.value
    else el.value = v[el.dataset.kind] || ''
    paint(key)
    el.addEventListener(el.type === 'radio' ? 'change' : 'input', () => {
      saved[key] = saved[key] || {}
      if (el.type === 'radio') saved[key].esito = el.value
      else saved[key][el.dataset.kind] = el.value
      save(); paint(key); count()
    })
  })
  chi.addEventListener('input', () => { saved['__chi'] = chi.value; save() })
  count()
  const ESITI = { 'giusta': 'Giusta', 'da-cambiare': 'Da cambiare', 'non-so': 'Non so' }
  const cell = (s) => (s || '').replace(/\\|/g, '\\\\|').replace(/\\n+/g, ' ').trim()
  document.getElementById('scarica').addEventListener('click', () => {
    const oggi = new Date().toISOString().slice(0, 10)
    const out = ['---', 'revisore: ' + (chi.value || ''), 'ruolo: {{ROLE}}', 'data: ' + oggi, 'codice: {{COMMIT}}', '---', '',
      '# Esiti della revisione · {{ROLE}}', '']
    document.querySelectorAll('section.uc').forEach((sec) => {
      const rows = [...sec.querySelectorAll('tr[id]')].filter((tr) => {
        const v = saved[tr.id]; return v && (v.esito || v.nota || v.risposta)
      })
      if (!rows.length) return
      out.push('## ' + sec.dataset.uc + ' · ' + sec.dataset.titolo + ' (versione ' + sec.dataset.versione + ')', '',
        '| ID | Esito | Nota o risposta |', '|---|---|---|')
      rows.forEach((tr) => {
        const v = saved[tr.id]
        const id = tr.id.split('/').pop()
        out.push('| ' + id + ' | ' + (v.risposta ? 'Risposta' : (ESITI[v.esito] || '')) + ' | ' + cell(v.risposta || v.nota) + ' |')
      })
      out.push('')
    })
    const blob = new Blob([out.join('\\n')], { type: 'text/markdown' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'esiti-' + '{{ROLE}}'.toLowerCase() + '-' + oggi + '.md'
    a.click()
  })
})()
</script>
</body></html>`

main()

#!/usr/bin/env node
// Genera uno spec Playwright temporaneo che cattura le pagine di un elenco (skill cattura-pagine).
//
//   node genera_spec.mjs <elenco.json> > tests/e2e/zz-cattura.spec.js
//
// Elenco:
//   {"uscita": "<cartella relativa alla root del repo>",
//    "voci": [{"id": "queue-tablet", "route": "/queue", "ruolo": "tablet", "viewport": "tablet",
//              "attendi": "<data-test-subj>", "nascondi": ["<data-test-subj>"],
//              "azioni": [{"click": "<subj>"}, {"fill": ["<subj>", "testo, anche con {oggi+1}"]}, {"press": "Escape"}, {"digita": "L{anno2}-0001"},
//                         {"hover": "<subj>"}, {"attendi": "<subj>"}],
//              "pagina_intera": false}]}
// Uscita 2 se l'elenco non è valido (con l'elenco degli errori su stderr).

import { readFileSync } from 'node:fs'

const file = process.argv[2]
if (!file) {
  console.error('uso: genera_spec.mjs <elenco.json> > tests/e2e/zz-cattura.spec.js')
  process.exit(2)
}

const ROLES = ['superuser', 'admin', 'office', 'tablet', 'forklift', 'viewer', 'anonimo']
const VIEWPORTS = ['desktop', 'tablet', 'phone']
const ACTIONS = ['click', 'fill', 'press', 'digita', 'hover', 'attendi']
const errors = []
let list
try {
  list = JSON.parse(readFileSync(file, 'utf8'))
} catch (error) {
  console.error(`elenco non leggibile: ${error.message}`)
  process.exit(2)
}

const out = list.uscita
if (typeof out !== 'string' || !out || out.startsWith('/') || out.split('/').includes('..')) {
  errors.push('uscita: serve una cartella relativa alla root del repository, senza ".."')
} else if (out === 'test-results' || out.startsWith('test-results/') || out === 'playwright-report' || out.startsWith('playwright-report/')) {
  errors.push('uscita: test-results e playwright-report vengono svuotati da Playwright, scegli un\'altra cartella')
}
if (!Array.isArray(list.voci) || list.voci.length === 0) errors.push('voci: serve almeno una voce')
const seen = new Set()
for (const [index, entry] of (list.voci || []).entries()) {
  const at = `voci[${index}]${entry && entry.id ? ` (${entry.id})` : ''}`
  if (!entry || typeof entry !== 'object') {
    errors.push(`${at}: non è un oggetto`)
    continue
  }
  if (!/^[a-z0-9-]+$/.test(entry.id || '')) errors.push(`${at}: id obbligatorio, solo [a-z0-9-]`)
  if (seen.has(entry.id)) errors.push(`${at}: id duplicato`)
  seen.add(entry.id)
  if (typeof entry.route !== 'string' || !entry.route.startsWith('/')) errors.push(`${at}: route deve iniziare con "/"`)
  if (!ROLES.includes(entry.ruolo)) errors.push(`${at}: ruolo deve essere uno di ${ROLES.join(', ')}`)
  if (!VIEWPORTS.includes(entry.viewport || 'desktop')) errors.push(`${at}: viewport deve essere desktop, tablet o phone`)
  // null and missing mean the same: the optional field is absent
  if (entry.attendi != null && typeof entry.attendi !== 'string') errors.push(`${at}: attendi è un data-test-subj`)
  if (entry.nascondi != null && !(Array.isArray(entry.nascondi) && entry.nascondi.every((item) => typeof item === 'string'))) {
    errors.push(`${at}: nascondi è un elenco di data-test-subj`)
  }
  if (entry.colore_maschera != null && !(typeof entry.colore_maschera === 'string' && /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(entry.colore_maschera))) {
    errors.push(`${at}: colore_maschera è un colore #rrggbb o #rrggbbaa`)
  }
  for (const [step, action] of (entry.azioni || []).entries()) {
    const keys = Object.keys(action || {})
    if (keys.length !== 1 || !ACTIONS.includes(keys[0])) errors.push(`${at}.azioni[${step}]: una sola chiave tra ${ACTIONS.join(', ')}`)
    else if (keys[0] === 'fill' && !(Array.isArray(action.fill) && action.fill.length === 2)) errors.push(`${at}.azioni[${step}]: fill vuole ["<subj>", "testo"]`)
  }
}
if (errors.length) {
  for (const error of errors) console.error(error)
  process.exit(2)
}

const voci = list.voci.map((entry) => ({
  id: entry.id,
  route: entry.route,
  ruolo: entry.ruolo,
  viewport: entry.viewport || 'desktop',
  attendi: entry.attendi || null,
  nascondi: entry.nascondi || [],
  azioni: entry.azioni || [],
  pagina_intera: Boolean(entry.pagina_intera),
  colore_maschera: entry.colore_maschera || '#d9d9d9', // neutro, al posto del fucsia di Playwright
}))

process.stdout.write(`// GENERATO da .claude/skills/cattura-pagine/scripts/genera_spec.mjs: file temporaneo, non committarlo.
// Cattura ${voci.length} pagine in ${out}/<id>.png sullo stack E2E con il seed deterministico.
const fs = require('fs')
const path = require('path')
const { test, expect, devices } = require('@playwright/test')

const USCITA = ${JSON.stringify(out)}
const VOCI = ${JSON.stringify(voci, null, 2)}

// Come il tour della sessione UI: desktop 1440x900, tablet 1280x800 touch, telefono 412x915.
const { defaultBrowserType: _ignored, viewport: _pixelViewport, ...PIXEL } = devices['Pixel 7']
const VIEWPORT = {
  desktop: { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  tablet: { viewport: { width: 1280, height: 800 }, hasTouch: true, isMobile: false, deviceScaleFactor: 1 },
  phone: { ...PIXEL, viewport: { width: 412, height: 915 }, deviceScaleFactor: 1 },
}
const ANONIMO = { cookies: [], origins: [] }
const subj = (page, value) => page.locator(\`[data-test-subj="\${value}"]\`)
// {oggi}, {oggi+N}, {oggi-N} in un fill: la data di Roma (AAAA-MM-GG) del giorno della cattura
// {anno} e {anno2} nei subj, nei route e nei tasti: l'anno di Roma della cattura (2027, 27), come i codici dei lotti
const romeYear = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric' }).format(new Date())
const testo = (value) => value
  .replace(/\\{oggi(?:([+-])(\\d+))?\\}/g, (_, sign, days) => {
    const day = new Date(Date.now() + (sign === '-' ? -1 : 1) * Number(days || 0) * 86_400_000)
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(day)
  })
  .replace(/\\{anno\\}/g, () => romeYear())
  .replace(/\\{anno2\\}/g, () => romeYear().slice(2))

// Stabile = due catture consecutive identiche (font, immagini e transizioni finite), al massimo 8 prove.
async function stableShot(page, options) {
  let previous = null
  for (let attempt = 0; attempt < 8; attempt++) {
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const shot = await page.screenshot(options)
    if (previous && shot.equals(previous)) return shot
    previous = shot
  }
  return previous
}

fs.mkdirSync(USCITA, { recursive: true })

// I campi data nativi (<input type="date">) seguono la lingua dell'interfaccia del browser, non il
// locale del contesto: con solo locale it-IT escono come mm/dd/yyyy. Servono due cose (verificate
// il 2026-12-29 con Playwright 1.60):
// - l'ambiente del processo del browser con LANG e LANGUAGE insieme (--lang=it-IT tra gli argomenti
//   di lancio non basta, LANG da solo nemmeno);
// - il Chromium completo (channel 'chromium'): la headless shell di default mostra i campi vuoti
//   come dd/mm/yyyy anche con LANG e LANGUAGE, il Chromium completo come gg/mm/aaaa.
test.use({ channel: 'chromium', launchOptions: { env: { ...process.env, LANG: 'it_IT.UTF-8', LANGUAGE: 'it_IT:it' } } })

for (const voce of VOCI) {
  test.describe(\`cattura \${voce.id}\`, () => {
    test.use({
      ...VIEWPORT[voce.viewport],
      storageState: voce.ruolo === 'anonimo' ? ANONIMO : \`tests/e2e/.auth/\${voce.ruolo}.json\`,
      locale: 'it-IT',
      timezoneId: 'Europe/Rome',
      colorScheme: 'light',
    })

    test(\`\${voce.route} come \${voce.ruolo} su \${voce.viewport}\`, async ({ page }) => {
      // La UI in italiano: gli E2E girano in inglese, il manuale e la revisione no.
      await page.addInitScript(() => window.localStorage.setItem('oilmill-language', 'it'))
      await page.goto(testo(voce.route))
      if (voce.attendi) await expect(subj(page, testo(voce.attendi)), \`attendi \${testo(voce.attendi)}\`).toBeVisible({ timeout: 15_000 })
      else await page.getByRole('main').first().waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {})
      for (const azione of voce.azioni) {
        const [tipo, valore] = Object.entries(azione)[0]
        if (tipo === 'click') await subj(page, testo(valore)).click()
        else if (tipo === 'fill') await subj(page, testo(valore[0])).fill(testo(valore[1]))
        else if (tipo === 'press') await page.keyboard.press(testo(valore))
        else if (tipo === 'digita') await page.keyboard.type(testo(valore))
        else if (tipo === 'hover') await subj(page, testo(valore)).hover()
        else if (tipo === 'attendi') await expect(subj(page, testo(valore))).toBeVisible({ timeout: 15_000 })
      }
      // best effort: nessun indicatore di caricamento visibile (una barra con aria-valuenow è un valore, non un caricamento)
      await expect(page.locator('[role="progressbar"]:not([aria-valuenow]):visible')).toHaveCount(0, { timeout: 10_000 }).catch(() => {})
      await page.evaluate(() => document.fonts.ready)
      if (voce.pagina_intera) {
        // il fullPage di Playwright non ridispone gli elementi fissi (la navbar della shell resta alta
        // quanto il viewport): per una pagina intera il viewport prende l'altezza del documento
        const { width } = page.viewportSize()
        const height = await page.evaluate(() => document.documentElement.scrollHeight)
        if (height > page.viewportSize().height) await page.setViewportSize({ width, height })
      }
      const shot = await stableShot(page, {
        fullPage: voce.pagina_intera,
        animations: 'disabled',
        caret: 'hide',
        mask: voce.nascondi.map((value) => subj(page, value)),
        maskColor: voce.colore_maschera,
      })
      fs.writeFileSync(path.join(USCITA, \`\${voce.id}.png\`), shot)
    })
  })
}
`)

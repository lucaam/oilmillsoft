// Data helpers of the e-invoicing spec (WG-F, einvoices.spec.js; docs/specs/parere-ondata-g.md §3):
// customers WGFE<nn> with the FatturaPA data of a private person (tax code, seat in Corato), a
// milled partita with its charges closed (the seed's "Listino E2E", 4 % VAT included), drafts,
// generations and sendings through the API, the SdI receipts written as the SdI writes them
// (namespace http://www.fatturapa.gov.it/sdi/messaggi/v1.0) and imported as multipart. The mill's
// FatturaPA data are set for the duration of a test and restored after. Nothing is ever sent to a
// provider: the adapter is the manual one. E-invoices are never deleted once generated.
//
//   const e = einvoicesApi(admin.request)                 // an administrator's session
//   await e.withMill(async () => { ... })
//   const customer = await e.customer()
//   const ticket = await e.closedPartita(customer)
//   const draft = await e.draft({ source: 'partita', ticket_ids: [ticket.id] })
//   const invoice = await e.issue(draft)                  // generated and marked sent
//   await e.importReceipt(invoice, 'RC')                  // with the Hash of its current file
//   e.signedEnvelope(e.receiptXml('RC', invoice.file_name, { hash: e.currentHash(invoice) }))  // a .p7m
const { expect } = require('@playwright/test')
const { csrfHeaders } = require('../authHelper')
const { api } = require('./fase2')

const PREFIX = 'WGFE'
const MILL_VAT = '01234567897'
// the mill as the seller of the FatturaPA (its check digit adds up)
const MILL_FISCAL_DATA = {
  legal_name: 'Frantoio E2E s.r.l.',
  registered_office: 'Via degli Ulivi 1, 70033 Corato (BA)',
  vat_number: MILL_VAT,
  tax_code: MILL_VAT,
  fiscal_regime_code: 'RF01',
  seat_address: 'Via degli Ulivi',
  seat_street_number: '1',
  seat_postal_code: '70033',
  seat_city: 'Corato',
  seat_province: 'BA',
  seat_country_code: 'IT',
}
const CUSTOMER_FIELDS = {
  tax_code: 'RSSMRA80A01H501U', city: 'Corato', province: 'BA', postal_code: '70033', country_code: 'IT',
  street_type: 'Via', street_name: 'Roma', street_number: '5',
}
const MESSAGES_NS = 'http://www.fatturapa.gov.it/sdi/messaggi/v1.0'
const ROOTS = { RC: 'RicevutaConsegna', MC: 'NotificaMancataConsegna', NS: 'NotificaScarto' }
let message = Date.now() % 1_000_000_000

async function ok(response, what) {
  expect(response.ok(), `${what}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
  return response.status() === 204 ? null : response.json()
}

// An SdI receipt of `fileName` (RC delivered, MC not delivered, NS rejected with `errors`
// [[code, description]]): a new message id each time, so the same kind twice is never a duplicate.
// `hash`: the SHA-256 of the file it answers (`currentHash(einvoice)`); since wave G the import
// refuses a receipt without it (400 receipt_hash_missing), so leave it out only to test that.
function receiptXml(kind, fileName, { sdiId = '4410325', errors = [], hash = null } = {}) {
  message += 1
  const now = new Date().toISOString()
  const parts = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<types:${ROOTS[kind]} xmlns:types="${MESSAGES_NS}" versione="1.0">`,
    `<IdentificativoSdI>${sdiId}</IdentificativoSdI>`,
    `<NomeFile>${fileName}</NomeFile>`,
    ...(hash ? [`<Hash>${hash}</Hash>`] : []),
    `<DataOraRicezione>${now}</DataOraRicezione>`,
  ]
  if (kind === 'RC') parts.push(`<DataOraConsegna>${now}</DataOraConsegna>`, '<Destinatario><Codice>0000000</Codice><Descrizione>Cliente</Descrizione></Destinatario>')
  if (kind === 'NS') {
    parts.push('<ListaErrori>')
    for (const [code, description] of errors) parts.push(`<Errore><Codice>${code}</Codice><Descrizione>${description}</Descrizione></Errore>`)
    parts.push('</ListaErrori>')
  }
  parts.push(`<MessageId>${message}</MessageId>`, `</types:${ROOTS[kind]}>`)
  return Buffer.from(parts.join(''), 'utf8')
}

// Today in Europe/Rome (YYYY-MM-DD). Since wave G a TD01 of partite is dated at their
// effettuazione (the partita's day, yesterday's weighing here) when no date is given, and the
// generation refuses a date before the series' last invoice (409 date_before_previous): a spec
// that generates one after an invoice of today dates it today.
const todayInRome = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date())

// the SHA-256 of the current file of `einvoice` (an answer of the API: its `transmissions`)
function currentHash(einvoice) {
  const current = (einvoice?.transmissions ?? []).find((row) => row.current)
  expect(current?.sha256, `the current file of e-invoice ${einvoice?.id}`).toBeTruthy()
  return current.sha256
}

// A DER element: tag, length (short or long form), content
function der(tag, content) {
  const size = content.length
  if (size < 0x80) return Buffer.concat([Buffer.from([tag, size]), content])
  const octets = []
  for (let rest = size; rest > 0; rest = Math.floor(rest / 256)) octets.unshift(rest % 256)
  return Buffer.concat([Buffer.from([tag, 0x80 | octets.length, ...octets]), content])
}
const SIGNED_DATA_OID = Buffer.from('2a864886f70d010702', 'hex') // CMS id-signedData
const DATA_OID = Buffer.from('2a864886f70d010701', 'hex') // CMS id-data

// A receipt in a signed envelope (.p7m, wave G): a CMS SignedData around `content`, without a
// signer (the server reads the content only; the signature is the SdI's, never checked)
function signedEnvelope(content) {
  const encapsulated = der(0x30, Buffer.concat([der(0x06, DATA_OID), der(0xA0, der(0x04, content))]))
  const signed = der(0x30, Buffer.concat([der(0x02, Buffer.from([1])), der(0x31, Buffer.alloc(0)), encapsulated, der(0x31, Buffer.alloc(0))]))
  return der(0x30, Buffer.concat([der(0x06, SIGNED_DATA_OID), der(0xA0, signed)]))
}

function einvoicesApi(pageOrRequest) {
  const client = api(pageOrRequest)
  const self = {
    client,

    // The mill's FatturaPA data for the duration of `fn`, then as they were.
    async withMill(fn) {
      const stored = await client.getJson('/app-settings/')
      const restore = Object.fromEntries(Object.keys(MILL_FISCAL_DATA).map((field) => [field, stored[field] ?? (field === 'seat_country_code' ? 'IT' : '')]))
      await ok(await client.patch('/app-settings/', MILL_FISCAL_DATA), 'set the mill fiscal data')
      try {
        return await fn()
      } finally {
        await ok(await client.patch('/app-settings/', restore), 'restore the mill fiscal data')
      }
    },

    // A private customer with every FatturaPA datum (no recipient code: 0000000 and the courtesy copy)
    customer: (fields = {}) => client.createCustomer(PREFIX, { ...CUSTOMER_FIELDS, ...fields }),

    // A completed partita of `customer` (yesterday's weighing), its charges closed: the 4 % VAT frozen
    async closedPartita(customer, { grossKg = 300 } = {}) {
      const ticket = await client.createCompletedPartita({ customerNumber: customer.customer_number, grossKg, oilKg: '45.00' })
      await ok(await client.post(`/queue-tickets/${ticket.id}/charges/close/`), `close the charges of ${ticket.id}`)
      return ticket
    },

    async draft(body) {
      return ok(await client.post('/einvoices/', body), 'create the draft')
    },
    async einvoice(id) {
      return client.getJson(`/einvoices/${id}/`)
    },
    async generate(einvoice) {
      return ok(await client.post(`/einvoices/${einvoice.id}/generate/`, {}), `generate ${einvoice.id}`)
    },
    // generated and marked sent (the office uploaded the file to the SdI by hand)
    async issue(draft) {
      await self.generate(draft)
      return ok(await client.post(`/einvoices/${draft.id}/mark-sent/`, {}), `mark ${draft.id} sent`)
    },
    receiptXml,
    currentHash,
    signedEnvelope,
    today: todayInRome,
    // the receipt of the current file of `einvoice` imported through the API (multipart `file`),
    // with the Hash of that file
    async importReceipt(einvoice, kind, options = {}) {
      const current = await self.einvoice(einvoice.id)
      const request = client.request
      const xml = receiptXml(kind, current.file_name, { hash: currentHash(current), ...options })
      const response = await request.post('/api/v1/einvoices/receipts/', {
        headers: await csrfHeaders(request),
        multipart: { file: { name: `${current.file_name.replace(/\.xml$/, '')}_${kind}_001.xml`, mimeType: 'application/xml', buffer: xml } },
      })
      return ok(response, `import the ${kind} of ${einvoice.id}`)
    },
  }
  return self
}

module.exports = { MILL_FISCAL_DATA, MILL_VAT, currentHash, einvoicesApi, receiptXml, signedEnvelope }

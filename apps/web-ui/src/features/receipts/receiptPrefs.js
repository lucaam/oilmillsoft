// Pure helpers of the delivery receipt (F4): the device preferences and the response headers.
// Preferences are of the device, never of a person: format and auto-open only (no PIN, no
// customer data in localStorage).
export const RECEIPT_PREFS_KEY = 'oilmill-receipt-prefs'
export const RECEIPT_FORMATS = Object.freeze(['t80', 't58', 'a4'])
export const RECEIPT_COPIES = Object.freeze(['customer', 'mill'])
export const RECEIPT_LANGS = Object.freeze(['it', 'en'])
export const DEFAULT_RECEIPT_PREFS = Object.freeze({ format: 't80', autoOpen: false })

export function readReceiptPrefs(storage = globalThis.localStorage) {
  try {
    const stored = JSON.parse(storage?.getItem(RECEIPT_PREFS_KEY) || 'null')
    return {
      format: RECEIPT_FORMATS.includes(stored?.format) ? stored.format : DEFAULT_RECEIPT_PREFS.format,
      autoOpen: stored?.autoOpen === true,
    }
  } catch {
    return { ...DEFAULT_RECEIPT_PREFS }
  }
}

export function writeReceiptPrefs(prefs, storage = globalThis.localStorage) {
  const current = readReceiptPrefs(storage)
  const next = {
    format: RECEIPT_FORMATS.includes(prefs?.format) ? prefs.format : current.format,
    autoOpen: typeof prefs?.autoOpen === 'boolean' ? prefs.autoOpen : current.autoOpen,
  }
  try {
    storage?.setItem(RECEIPT_PREFS_KEY, JSON.stringify(next))
  } catch {
    // not remembered: still used for this print
  }
  return next
}

// The language of the printed receipt: the customer's (F8 `preferred_language`), else Italian.
export function receiptLang(customer) {
  return RECEIPT_LANGS.includes(customer?.preferred_language) ? customer.preferred_language : 'it'
}

// A receipt can be printed for a weighing the server knows (not one still in the outbox) that
// has a customer (the server answers 409 customer_required otherwise), not being changed on
// this device.
export function canPrintReceipt(weighing) {
  return Boolean(weighing) && !weighing.provisional && Boolean(weighing.customer) && !weighing.pending_customer
}

// X-Receipt-Number, X-Receipt-Campaign and X-Receipt-Pin (customer copy only) of the answer.
export function receiptFromHeaders(headers) {
  const get = (name) => headers?.get?.(name) ?? null
  const number = Number.parseInt(get('X-Receipt-Number') ?? '', 10)
  const pin = get('X-Receipt-Pin')
  return {
    number: Number.isFinite(number) ? number : null,
    campaign: get('X-Receipt-Campaign'),
    pin: pin && /^\d{6}$/.test(pin) ? pin : null,
  }
}

export function receiptFilename({ number, campaign }) {
  const parts = ['ricevuta', campaign ? campaign.replace(/\//g, '-') : null, number ?? null].filter(Boolean)
  return `${parts.join('-')}.pdf`
}

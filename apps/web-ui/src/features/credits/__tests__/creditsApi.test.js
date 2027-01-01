import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadUsableDocuments } from '../creditsApi'

// The lists of the credits module come in pages of the standard pagination ({count, next,
// results}): every page is read, whatever the first one says.
const answer = (body) => ({ ok: true, status: 200, headers: new Headers(), json: async () => body })
const NEXT = 'http://web-ui:5176/api/v1/fiscal-documents/?for_customer=7&include_voided=false&page=2&page_size=200'

function server() {
  const reads = []
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    reads.push(path)
    if (!path.startsWith('/fiscal-documents/?')) throw new Error(`request not expected: ${path}`)
    const second = new URLSearchParams(path.split('?')[1]).get('page') === '2'
    return answer(second
      ? { count: 3, next: null, previous: 'x', results: [{ id: 3, linkable: true }] }
      : { count: 3, next: NEXT, previous: null, results: [{ id: 1, linkable: true }, { id: 2, linkable: false }] })
  }))
  return reads
}

afterEach(() => vi.unstubAllGlobals())

describe('the credits lists', () => {
  it('offers a payment the documents of every page that certify, 200 at a time', async () => {
    const reads = server()
    expect((await loadUsableDocuments(7)).map((row) => row.id)).toEqual([1, 3])
    expect(reads).toHaveLength(2)
    expect(reads.every((path) => path.includes('page_size=200'))).toBe(true)
  })
})

describe('the refusals of a document', () => {
  it('sends the fiscal cancellation of a counter sale\'s document to the counter, in the user\'s language', async () => {
    const { ApiError } = await import('../../../lib/api')
    const { errorText } = await import('../creditsApi')
    const { default: i18n } = await import('../../../i18n')
    const refused = new ApiError('Il documento è di una vendita al banco: annullo e reso si registrano dal banco.', 409,
      { code: 'use_source_action', document_id: 11, retail_sale_id: 31, sold_on: '2026-11-18', action: 'void_retail_sale' })
    await i18n.changeLanguage('en')
    expect(errorText(refused, 'credits.fiscal.void_failed')).toBe('The document belongs to counter sale no. 31: its fiscal cancellation is recorded at the Counter.')
    await i18n.changeLanguage('it')
    expect(errorText(refused, 'credits.fiscal.void_failed')).toBe("Il documento è della vendita al banco n. 31: l'annullamento fiscale si registra dal Banco.")
  })

  it('says that the corrective document cannot precede the voided one, never "invalid date"', async () => {
    const { ApiError } = await import('../../../lib/api')
    const { errorText } = await import('../creditsApi')
    const { default: i18n } = await import('../../../i18n')
    const refused = new ApiError('Il documento rettificativo non può precedere quello annullato.', 400,
      { code: 'corrective_before_voided', field: 'corrective_date' })
    await i18n.changeLanguage('en')
    expect(errorText(refused, 'credits.fiscal.void_failed')).toBe('The corrective document cannot precede the voided one.')
    await i18n.changeLanguage('it')
    expect(errorText(refused, 'credits.fiscal.void_failed')).toBe('Il documento rettificativo non può precedere quello annullato.')
  })
})

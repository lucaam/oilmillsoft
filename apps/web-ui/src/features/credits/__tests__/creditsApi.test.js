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

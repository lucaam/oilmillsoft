import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../notifications/NotificationProvider', () => import('../../../test/toasts'))

import { renderUi } from '../../../test/renderUi'
import SianOperationsTab from '../SianOperationsTab'

// The partita, the customer or the submission the address scopes a tab to: a badge whose close
// button (`<badge>-clear`) clears that key of the address.
const admin = { role: 'admin', username: 'e2e.admin', policy_roles: { sian_confirm_roles: 'admins' } }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const EMPTY = { count: 0, next: null, previous: null, results: [] }

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the scope badges of a tab of lines', () => {
  it.each([
    ['ticket_id=40', 'drafts', 'sian-filter-ticket', 'ticket_id'],
    ['customer_id=7', 'drafts', 'sian-filter-customer-badge', 'customer_id'],
    ['submission_id=3', 'all', 'sian-filter-submission', 'submission_id'],
  ])('?%s on "%s": the close button of %s clears %s', async (query, tab, badge, key) => {
    const unexpected = []
    vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
      const path = String(url).replace(/^.*\/api\/v1/, '')
      if (/^\/sian\/operations\/\?/.test(path) || /^\/customers\/\?/.test(path)) return response(EMPTY)
      unexpected.push(`${init.method || 'GET'} ${path}`)
      return response({ detail: 'not mocked' }, 404)
    }))
    const setParam = vi.fn()
    renderUi(<SianOperationsTab tab={tab} user={admin} policy={{}} codes={[]} campaigns={[]} params={new URLSearchParams(query)} setParam={setParam} onOpen={() => {}} />)
    const scope = await screen.findByTestId(badge)
    const clear = within(scope).getByTestId(`${badge}-clear`)
    expect(clear).toBe(within(scope).getByRole('button', { name: 'Togli il filtro' }))
    fireEvent.click(clear)
    expect(setParam).toHaveBeenCalledWith(key, '')
    expect(unexpected).toEqual([])
  })
})

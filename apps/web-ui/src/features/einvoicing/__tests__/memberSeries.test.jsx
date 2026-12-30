import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { notifications } from '@mantine/notifications'
import { renderUi } from '../../../test/renderUi'
import { findToast } from '../../../test/toasts'
import { MemberSeriesSection } from '../MemberSeries'

// The members' series (AS) switched on or off from the FatturaPA settings by who settles the
// members (cooperative.settlement), each change with its reason: PATCH /einvoices/series/AS/.
const admin = { id: 1, role: 'admin' }
const office = { id: 3, role: 'office' }
const AS = { code: 'AS', description: 'Fatture per conto dei soci', self_invoice: true, document_types: ['TD01'], is_active: false, default_for: [], member_settlement: true }
const A = { code: 'A', description: 'Fatture', self_invoice: false, document_types: ['TD01'], is_active: true, default_for: ['TD01'], member_settlement: false }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })

function server(routes) {
  const requests = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    requests.push({ method, path, body: init.body ? JSON.parse(init.body) : null })
    for (const [pattern, answer] of routes) {
      if (pattern.test(`${method} ${path}`)) {
        const value = typeof answer === 'function' ? answer(JSON.parse(init.body ?? 'null')) : answer
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    throw new Error(`request not expected: ${method} ${path}`)
  }))
  return { requests, patches: () => requests.filter((request) => request.method === 'PATCH') }
}

afterEach(() => {
  vi.unstubAllGlobals()
  notifications.clean()
  window.location.hash = ''
})

const REASON = 'Serie verificata con il commercialista'

describe('the members\' series in the FatturaPA settings', () => {
  it('switches the series on with a reason, and shows it on', async () => {
    const { patches } = server([
      [/^GET \/einvoices\/series\/$/, [A, AS]],
      [/^PATCH \/einvoices\/series\/AS\/$/, (body) => ({ ...AS, is_active: body.is_active })],
    ])
    renderUi(<MemberSeriesSection user={admin} />, { route: '/settings' })
    const box = await screen.findByTestId('settings-einvoice-member-series-active')
    expect(box).not.toBeChecked()
    expect(screen.getByTestId('settings-einvoice-member-series')).toHaveTextContent('Serie dei soci (AS)')
    fireEvent.click(box)
    // nothing changes before the reason
    const modal = await screen.findByTestId('settings-einvoice-member-series-change-modal')
    expect(modal).toHaveTextContent('Attivare la serie dei soci (AS)?')
    expect(box).not.toBeChecked()
    expect(patches()).toEqual([])
    fireEvent.change(within(modal).getByTestId('settings-einvoice-member-series-change-reason'), { target: { value: REASON } })
    fireEvent.click(within(modal).getByTestId('settings-einvoice-member-series-change-confirm'))
    await waitFor(() => expect(patches()).toHaveLength(1))
    expect(patches()[0]).toMatchObject({ path: '/einvoices/series/AS/', body: { is_active: true, reason: REASON } })
    await waitFor(() => expect(screen.queryByTestId('settings-einvoice-member-series-change-modal')).toBeNull())
    expect(screen.getByTestId('settings-einvoice-member-series-active')).toBeChecked()
    await findToast('Serie dei soci (AS) attivata', 'green')
  })

  it('switches it off, a destructive choice, and keeps the modal open on a refusal with its text', async () => {
    const { patches } = server([
      [/^GET \/einvoices\/series\/$/, [{ ...AS, is_active: true }]],
      [/^PATCH \/einvoices\/series\/AS\/$/, [{ detail: 'Da qui si attiva solo la serie dei soci (AS).', code: 'series_not_editable', series: 'AS' }, 409]],
    ])
    renderUi(<MemberSeriesSection user={admin} />, { route: '/settings' })
    fireEvent.click(await screen.findByTestId('settings-einvoice-member-series-active'))
    const modal = await screen.findByTestId('settings-einvoice-member-series-change-modal')
    expect(modal).toHaveTextContent('Disattivare la serie dei soci (AS)?')
    fireEvent.change(within(modal).getByTestId('settings-einvoice-member-series-change-reason'), { target: { value: REASON } })
    fireEvent.click(within(modal).getByTestId('settings-einvoice-member-series-change-confirm'))
    await waitFor(() => expect(patches()).toHaveLength(1))
    expect(patches()[0].body).toEqual({ is_active: false, reason: REASON })
    expect(await within(modal).findByTestId('settings-einvoice-member-series-change-error')).toHaveTextContent('Da qui si attiva solo la serie dei soci (AS).')
    expect(screen.getByTestId('settings-einvoice-member-series-active')).toBeChecked()
  })

  it('is not there where the server lists no members\' series, nor for the office', async () => {
    const { requests } = server([[/^GET \/einvoices\/series\/$/, [A]]])
    const { container, unmount } = renderUi(<MemberSeriesSection user={admin} />, { route: '/settings' })
    await waitFor(() => expect(requests).toHaveLength(1))
    await waitFor(() => expect(container).toBeEmptyDOMElement())
    unmount()
    const before = requests.length
    const office_ = renderUi(<MemberSeriesSection user={office} />, { route: '/settings' })
    expect(office_.container).toBeEmptyDOMElement()
    expect(requests).toHaveLength(before)
  })

  it('says when the series cannot be read, never that there is none, and reads it again', async () => {
    let fail = true
    server([[/^GET \/einvoices\/series\/$/, () => (fail ? [{ detail: 'Errore.' }, 500] : [AS])]])
    renderUi(<MemberSeriesSection user={admin} />, { route: '/settings' })
    expect(await screen.findByTestId('settings-einvoice-member-series-load-error')).toBeInTheDocument()
    fail = false
    fireEvent.click(screen.getByTestId('settings-einvoice-member-series-load-error-retry'))
    expect(await screen.findByTestId('settings-einvoice-member-series-active')).not.toBeChecked()
    expect(screen.queryByTestId('settings-einvoice-member-series-load-error')).toBeNull()
  })

  it('comes into view when the address points to it (the link of a refusal)', async () => {
    server([[/^GET \/einvoices\/series\/$/, [AS]]])
    const scroll = vi.fn()
    window.HTMLElement.prototype.scrollIntoView = scroll
    window.location.hash = '#einvoice-member-series'
    try {
      renderUi(<MemberSeriesSection user={admin} />, { route: '/settings#einvoice-member-series' })
      await screen.findByTestId('settings-einvoice-member-series-active')
      await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1))
      expect(scroll.mock.contexts[0]).toBe(screen.getByTestId('settings-einvoice-member-series'))
    } finally {
      delete window.HTMLElement.prototype.scrollIntoView
    }
  })
})

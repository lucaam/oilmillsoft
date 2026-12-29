import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { notifications } from '@mantine/notifications'
import { millToday } from '../../../lib/format'
import { renderUi } from '../../../test/renderUi'
import { ConnectivityProvider } from '../../../offline/ConnectivityProvider'
import { resetNetworkForTests } from '../../../offline/network'
import MillEInvoiceDataPanel from '../MillEInvoiceDataPanel'

// Where the numbering continues from another program, from the mill's FatturaPA data: the
// administrators set the last progressive of the SdI files and the last document of a series in
// a year, each with its reason; the server's refusals are said in the modal.
const admin = { id: 1, role: 'admin' }
const YEAR = Number(millToday().slice(0, 4))
const SETTINGS = {
  fiscal_regime_code: 'RF01', seat_address: 'Via Roma', seat_street_number: '1', seat_postal_code: '70033', seat_city: 'Corato', seat_province: 'BA',
  seat_country_code: 'IT', rea_office: '', rea_number: '', share_capital: null, sole_shareholder: '', liquidation_status: '', iban: '',
  sdi_recipient_code: '', pec: '',
}
const SERIES = [{ code: 'A', description: 'Fatture', self_invoice: false, document_types: ['TD01'], is_active: true, default_for: ['TD01'] }]
const PROGRESSIVE = { last_progressive: '00009', next_progressive: '0000A', next_name: 'IT01234567897_0000A.xml', editable: true }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })

function server(routes) {
  const requests = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    requests.push({ method, path, body: init.body ? JSON.parse(init.body) : null })
    for (const [pattern, answer] of routes) {
      if (pattern.test(`${method} ${path}`)) {
        const value = typeof answer === 'function' ? answer({ body: init.body ? JSON.parse(init.body) : null }) : answer
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    throw new Error(`request not expected: ${method} ${path}`)
  }))
  return { requests }
}
const base = (extra = []) => [
  ...extra,
  [/^GET \/app-settings\/$/, SETTINGS],
  [/^GET \/einvoices\/code-tables\//, { fiscal_regimes: [{ code: 'RF01', description: 'Ordinario' }] }],
  [/^GET \/einvoices\/series\/$/, SERIES],
  [/^GET \/numbering\/progressive\/$/, PROGRESSIVE],
]

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  resetNetworkForTests()
  notifications.clean()
})

describe('the numbering from another program', () => {
  it('does not open without the server', async () => {
    server(base())
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    resetNetworkForTests()
    renderUi(<ConnectivityProvider user={admin}><MillEInvoiceDataPanel user={admin} /></ConnectivityProvider>)
    expect(await screen.findByTestId('settings-einvoice-numbering-open')).toBeDisabled()
    expect(screen.getByTestId('settings-einvoice-numbering-open-offline-reason')).toHaveTextContent('Non disponibile offline')
  })

  it('is read only once its drawer opens', async () => {
    const { requests } = server(base([[new RegExp(`^GET /numbering/start/\\?series=A&year=${YEAR}$`), { series: 'A', year: YEAR, last_number: null, last_date: null, reason: '', editable: true }]]))
    renderUi(<MillEInvoiceDataPanel user={admin} />)
    await screen.findByTestId('settings-einvoice-save')
    expect(requests.some((request) => request.path.startsWith('/numbering/'))).toBe(false)
    fireEvent.click(screen.getByTestId('settings-einvoice-numbering-open'))
    const drawer = await screen.findByTestId('numbering-drawer')
    expect(await within(drawer).findByTestId('numbering-progressive-last')).toHaveTextContent('00009')
    expect(within(drawer).getByTestId('numbering-progressive-next')).toHaveTextContent('IT01234567897_0000A.xml')
    expect(await within(drawer).findByTestId('numbering-start-last')).toHaveTextContent('la serie parte da 1')
  })

  it('moves the progressive forward only, with a reason, and says a refusal in the modal', async () => {
    let calls = 0
    const { requests } = server(base([
      [new RegExp(`^GET /numbering/start/`), { series: 'A', year: YEAR, last_number: null, last_date: null, reason: '', editable: true }],
      [/^PUT \/numbering\/progressive\/$/, () => {
        calls += 1
        return calls === 1
          ? [{ code: 'progressive_not_increasing', detail: 'Il progressivo può solo aumentare.', field: 'last_progressive', last_progressive: '00009' }, 400]
          : { ...PROGRESSIVE, last_progressive: '0000B', next_progressive: '0000C', next_name: 'IT01234567897_0000C.xml' }
      }],
    ]))
    renderUi(<MillEInvoiceDataPanel user={admin} />)
    fireEvent.click(await screen.findByTestId('settings-einvoice-numbering-open'))
    fireEvent.click(await screen.findByTestId('numbering-progressive-edit'))
    const modal = await screen.findByTestId('numbering-progressive-set-modal')
    fireEvent.change(within(modal).getByTestId('numbering-progressive-value'), { target: { value: '00005' } })
    fireEvent.change(within(modal).getByTestId('numbering-progressive-set-reason'), { target: { value: 'Passaggio dal vecchio programma' } })
    fireEvent.click(within(modal).getByTestId('numbering-progressive-set-confirm'))
    expect(await within(modal).findByText('Il progressivo di invio non torna indietro: indicane uno dopo 00009.')).toBeInTheDocument()
    fireEvent.change(within(modal).getByTestId('numbering-progressive-value'), { target: { value: '0000b' } })
    fireEvent.click(within(modal).getByTestId('numbering-progressive-set-confirm'))
    await waitFor(() => expect(screen.queryByTestId('numbering-progressive-set-modal')).toBeNull())
    expect(requests.filter((request) => request.method === 'PUT').map((request) => request.body)).toEqual([
      { last_progressive: '00005', reason: 'Passaggio dal vecchio programma' },
      { last_progressive: '0000B', reason: 'Passaggio dal vecchio programma' },
    ])
    expect(screen.getByTestId('numbering-progressive-last')).toHaveTextContent('0000B')
  })

  it('declares the last document of a series before its first one, with its date in the year', async () => {
    const { requests } = server(base([
      [new RegExp(`^GET /numbering/start/\\?series=A&year=${YEAR}$`), { series: 'A', year: YEAR, last_number: null, last_date: null, reason: '', editable: true }],
      [/^PUT \/numbering\/start\/$/, ({ body }) => ({ series: 'A', year: YEAR, last_number: 120, last_date: body.last_date, reason: body.reason, editable: true })],
    ]))
    renderUi(<MillEInvoiceDataPanel user={admin} />)
    fireEvent.click(await screen.findByTestId('settings-einvoice-numbering-open'))
    fireEvent.click(await screen.findByTestId('numbering-start-edit'))
    const modal = await screen.findByTestId('numbering-start-set-modal')
    fireEvent.change(within(modal).getByTestId('numbering-start-number'), { target: { value: '120' } })
    fireEvent.change(within(modal).getByTestId('numbering-start-set-reason'), { target: { value: 'Fatture emesse con il vecchio programma' } })
    // a date of another year: not sent
    fireEvent.change(within(modal).getByTestId('numbering-start-date'), { target: { value: `${YEAR - 1}-12-30` } })
    fireEvent.click(within(modal).getByTestId('numbering-start-set-confirm'))
    expect(requests.some((request) => request.method === 'PUT')).toBe(false)
    fireEvent.change(within(modal).getByTestId('numbering-start-date'), { target: { value: `${YEAR}-03-15` } })
    fireEvent.click(within(modal).getByTestId('numbering-start-set-confirm'))
    await waitFor(() => expect(screen.queryByTestId('numbering-start-set-modal')).toBeNull())
    expect(requests.find((request) => request.method === 'PUT')).toEqual({
      method: 'PUT', path: '/numbering/start/',
      body: { series: 'A', year: YEAR, last_number: '120', last_date: `${YEAR}-03-15`, reason: 'Fatture emesse con il vecchio programma' },
    })
    expect(screen.getByTestId('numbering-start-last')).toHaveTextContent(`n. 120 del 15/03/${String(YEAR).slice(2)}`)
  })

  it('says a series already in use cannot change, and offers no change', async () => {
    server(base([[/^GET \/numbering\/start\//, { series: 'A', year: YEAR, last_number: 40, last_date: `${YEAR}-01-31`, reason: 'Migrazione', editable: false }]]))
    renderUi(<MillEInvoiceDataPanel user={admin} />)
    fireEvent.click(await screen.findByTestId('settings-einvoice-numbering-open'))
    expect(await screen.findByTestId('numbering-start-locked')).toHaveTextContent(`La serie A ha già documenti nel ${YEAR}`)
    expect(screen.queryByTestId('numbering-start-edit')).toBeNull()
  })
})

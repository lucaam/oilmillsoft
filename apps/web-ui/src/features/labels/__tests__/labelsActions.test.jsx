import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const printed = vi.hoisted(() => [])
vi.mock('../../../lib/print', () => ({ openPdf: (blob, options) => printed.push(options) }))
// the customer pickers search the server: a button that picks the customer 7 is enough here
vi.mock('../../../ui/CustomerPicker', () => ({
  default: ({ onChange, 'data-test-subj': subj }) => <button type="button" data-test-subj={subj} onClick={() => onChange(7)}>pick</button>,
}))

import { DATA_CHANGED_EVENT } from '../../../lib/api'
import { renderUi } from '../../../test/renderUi'
import ArticlesTab from '../ArticlesTab'
import LabelsPolicyPanel from '../LabelsPolicyPanel'
import PrintsTab from '../PrintsTab'
import StockTab from '../StockTab'
import TextsTab from '../TextsTab'

// What the finished-product tabs do beyond their main flows: the failed reads, the empty lists, a
// text and a template saved, an article edited, a lot of the mill recorded, a sale with its DDT,
// the reversal of a movement, a print and its reprint. Every request is expected: an unexpected
// one fails the test.
const office = { id: 3, role: 'office' }
const admin = { id: 1, role: 'admin' }
const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body, blob: async () => new Blob(['%PDF']) })
const page = (results) => [200, { count: results.length, next: null, previous: null, results }]
const FORMAT = { id: 7, code: 'BOT075', name: 'Bottiglia 0,75 L', kind: 'bottle', capacity_liters: '0.750', for_catering: false, is_active: true }
const ARTICLE = {
  id: 4, code: 'EVO075', name: 'Olio del Frantoio', category: 'evo', format: FORMAT, is_active: true, brand: '', ean: '',
  storage_text: 'Conservare al fresco', fbo_mode: 'mill', claim_cold: false, claim_vintage: false, claim_acidity: false, organoleptic_terms: '',
  claim_organic: false, organic_control_code: '', organic_logo: null, claim_dop: false, nutrition_basis: '', nutrition: {}, nutrition_exempt_reason: '',
  template: null, warnings: [], prices: [],
}
const TEMPLATE = { id: 2, code: 'STD', name: 'Standard', version: 1, is_active: true, page: 'a4', width_mm: '70.0', height_mm: '50.0', margin_mm: '3.0',
  fields: {}, supersedes_id: null, columns: 2, rows: 5, printed: false }
const LOT = {
  id: 11, lot_code: 'L26-0012', mill_lot: true, customer: null, operation: 'L', performed_on: '2026-11-20', category: 'evo', best_before: '2028-05-20',
  cold_extraction: false, first_cold_pressing: false, reversed_at: null, lines: [{ format: FORMAT, units: 120, available_units: 110 }],
  stock: [{ format: FORMAT, produced_units: 120, available_units: 110, quarantine_units: 0 }],
}
const ORIGINS = { default_origin_code: '2', origin_codes: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14'] }
const MILL_TANK = { id: 5, code: 'T005', sian_code: 'S5', name: 'Botte del frantoio', retired_at: null, owners: [{ customer_id: null, customer_number: null, kg: '200.00', liters: '218.34' }] }
const LABEL_DATA = { run_id: 11, lot_code: 'L26-0012', best_before: '2028-05-20', tmc_max_acidity: null, tmc_max_peroxides: null, tmc_max_waxes: null,
  tmc_max_k232: null, tmc_max_k270: null, analysis: null }
const PRINT = { id: 21, printed_at: '2026-11-25T10:00:00+01:00', lot_code: 'L26-0012', article: { id: 4, code: 'EVO075' }, mode: 'full',
  template: { id: 2, code: 'STD', version: 1 }, labels: 20, units: 20, spare: 0, print_count: 1, warnings: [] }
let requests
let unexpected

// the API of a test: `routes` by "METHOD /path"; anything else is recorded as unexpected
function serve(routes) {
  requests = []
  unexpected = []
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const method = options.method || 'GET'
    const parsed = new URL(String(url), 'http://test')
    const path = parsed.pathname.replace(/^\/api\/v1/, '')
    const body = options.body ? JSON.parse(options.body) : undefined
    requests.push({ method, path, query: parsed.search, body, headers: options.headers || {} })
    const handler = routes[`${method} ${path}`]
    if (!handler) {
      unexpected.push(`${method} ${path}`)
      return json({ detail: 'not mocked' }, 404)
    }
    // a handler may hold its answer (a promise) to show what the page draws meanwhile
    const [status, answer] = await (typeof handler === 'function' ? handler(body) : handler)
    return json(answer, status)
  }))
}
const writes = (method, path) => requests.filter((request) => request.method === method && request.path === path)
// the toasts on screen
const toastTexts = () => [...document.querySelectorAll('[data-toast-color]')].map((node) => node.textContent)
const expectToast = (text) => waitFor(() => expect(toastTexts().some((value) => value.includes(text))).toBe(true))
const wrap = (node) => renderUi(node, { route: '/products' })
// the footer's confirmation once armed: it ignores a click for a moment after it appears
async function clickArmed(button) {
  await waitFor(() => expect(button).toBeEnabled())
  fireEvent.click(button)
}

beforeEach(() => {
  printed.length = 0
})
afterEach(() => {
  expect(unexpected).toEqual([])
  vi.unstubAllGlobals()
})

describe('the failed reads and the empty lists', () => {
  it('the articles: a failed read is an error, never an empty list', async () => {
    serve({ 'GET /labels/articles/': [500, { detail: 'Errore del server' }], 'GET /packaging-formats/': page([FORMAT]), 'GET /labels/templates/': [200, [TEMPLATE]] })
    wrap(<ArticlesTab user={office} />)
    expect(await screen.findByText(/Errore del server/)).toBeInTheDocument()
    expect(screen.queryByText('Nessun articolo.')).toBeNull()
  })

  it('the texts: a failed read is an error', async () => {
    serve({
      'GET /labels/category-texts/': [500, { detail: 'Errore del server' }], 'GET /labels/origin-texts/': [200, []],
      'GET /labels/templates/': [200, []], 'GET /labels/legibility/': [200, { min_body_pt: '6.22', threshold_mm: '1.20', x_height_em: '0.5469' }],
    })
    wrap(<TextsTab user={office} />)
    expect(await screen.findByTestId('label-texts-error')).toHaveTextContent('Errore del server')
  })

  it('the stock and the prints: an empty list says so', async () => {
    serve({ 'GET /finished-goods/lots/': page([]) })
    const { unmount } = wrap(<StockTab user={office} />)
    expect(await screen.findByText('Nessun lotto del frantoio.')).toBeInTheDocument()
    unmount()
    serve({ 'GET /labels/prints/': page([]) })
    wrap(<PrintsTab user={office} />)
    expect(await screen.findByText('Nessuna stampa.')).toBeInTheDocument()
  })

  it('the formats of a new lot: a failed read says so, and its retry reads them again', async () => {
    let formats = [500, { detail: 'Formati non raggiungibili' }]
    serve({
      'GET /finished-goods/lots/': page([]), 'GET /storage-tanks/': page([MILL_TANK]), 'GET /packaging-formats/': () => formats,
      'GET /admin-policy/bottling/': [200, ORIGINS], 'GET /labels/tmc-proposal/': [200, { best_before: '2028-05-20', months: 18 }],
    })
    wrap(<StockTab user={office} />)
    fireEvent.click(await screen.findByTestId('fg-lot-new'))
    const flyout = await screen.findByTestId('mill-lot-flyout')
    const alert = await within(flyout).findByTestId('mill-lot-formats-error')
    expect(alert).toHaveTextContent('Formati non raggiungibili')
    expect(within(flyout).queryByTestId('mill-lot-units-BOT075')).toBeNull()
    formats = page([FORMAT])
    fireEvent.click(within(alert).getByRole('button', { name: 'Riprova' }))
    expect(await within(flyout).findByTestId('mill-lot-units-BOT075')).toBeInTheDocument()
    expect(within(flyout).queryByTestId('mill-lot-formats-error')).toBeNull()
  })

  const MOVEMENT = { id: 3, occurred_at: '2026-11-25T10:00:00+01:00', kind: 'gift', format: FORMAT, units: 10, direction: -1, liters: '7.50',
    tank: null, kg: null, delivery_note: null, quarantine: false, reversed: false, reversible: false }

  it('the movements of a lot: a failed read says so, and its retry reads them again', async () => {
    let movements = [500, { detail: 'Movimenti non raggiungibili' }]
    serve({ 'GET /finished-goods/lots/': page([LOT]), 'GET /finished-goods/movements/': () => movements })
    wrap(<StockTab user={office} />)
    fireEvent.click(within(await screen.findByTestId('fg-lot-row-L26-0012')).getByTestId('fg-lot-history'))
    const history = await screen.findByTestId('fg-movements-L26-0012')
    const alert = await within(history).findByTestId('fg-movements-error')
    expect(alert).toHaveTextContent('Movimenti non raggiungibili')
    // the failed read is neither an empty history nor one still loading
    expect(within(history).queryByTestId('data-table-empty')).toBeNull()
    expect(within(history).queryByText('Nessun elemento')).toBeNull()
    expect(within(history).queryByTestId('data-table-loading')).toBeNull()
    let release
    movements = new Promise((resolve) => { release = resolve })
    fireEvent.click(within(alert).getByRole('button', { name: 'Riprova' }))
    // while the retry reads: the skeleton, not the old error
    expect(await within(history).findByTestId('data-table-loading')).toBeInTheDocument()
    expect(within(history).queryByTestId('fg-movements-error')).toBeNull()
    release(page([MOVEMENT]))
    expect(await within(history).findByTestId('fg-movement-row-3')).toHaveTextContent('Omaggio')
    expect(within(history).queryByTestId('fg-movements-error')).toBeNull()
  })

  it('the movements of a lot: a failed refresh keeps the rows already read, under its error', async () => {
    const replies = [page([MOVEMENT]), [500, { detail: 'Movimenti non raggiungibili' }]]
    serve({ 'GET /finished-goods/lots/': page([LOT]), 'GET /finished-goods/movements/': () => replies.shift() })
    wrap(<StockTab user={office} />)
    fireEvent.click(within(await screen.findByTestId('fg-lot-row-L26-0012')).getByTestId('fg-lot-history'))
    const history = await screen.findByTestId('fg-movements-L26-0012')
    expect(await within(history).findByTestId('fg-movement-row-3')).toBeInTheDocument()
    // a movement recorded elsewhere: the lots are read again, and the history with them
    act(() => { window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event: 'finished_goods.movement_recorded' } })) })
    expect(await within(history).findByTestId('fg-movements-error')).toHaveTextContent('Movimenti non raggiungibili')
    expect(within(history).getByTestId('fg-movement-row-3')).toHaveTextContent('Omaggio')
    expect(replies).toEqual([])
  })

  it('the movements of a lot: loading until the answer, never the empty history nor another lot\'s movements', async () => {
    const OTHER = { ...LOT, id: 12, lot_code: 'L26-0013' }
    let answer
    const held = new Promise((resolve) => { answer = resolve })
    const replies = [page([MOVEMENT]), held]
    serve({ 'GET /finished-goods/lots/': page([LOT, OTHER]), 'GET /finished-goods/movements/': () => replies.shift() })
    wrap(<StockTab user={office} />)
    fireEvent.click(within(await screen.findByTestId('fg-lot-row-L26-0012')).getByTestId('fg-lot-history'))
    expect(await within(await screen.findByTestId('fg-movements-L26-0012')).findByTestId('fg-movement-row-3')).toBeInTheDocument()
    fireEvent.click(within(screen.getByTestId('fg-lot-row-L26-0013')).getByTestId('fg-lot-history'))
    const history = await screen.findByTestId('fg-movements-L26-0013')
    const runs = () => requests.filter((request) => request.path === '/finished-goods/movements/').map((request) => new URLSearchParams(request.query).get('run_id'))
    await waitFor(() => expect(runs()).toEqual(['11', '12']))
    expect(within(history).getByTestId('data-table-loading')).toBeInTheDocument()
    expect(within(history).queryByTestId('fg-movement-row-3')).toBeNull()
    expect(within(history).queryByTestId('data-table-empty')).toBeNull()
    answer(page([]))
    expect(await within(history).findByTestId('data-table-empty')).toHaveTextContent('Nessun elemento')
  })

  it('the policy: a failed read says so, with a retry', async () => {
    let answer = [500, { detail: 'Errore del server' }]
    serve({ 'GET /admin-policy/labels/': () => answer })
    wrap(<LabelsPolicyPanel user={admin} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-labels-error')).toHaveTextContent('Errore del server')
    expect(screen.queryByTestId('policy-labels-save')).toBeNull()
    answer = [200, { tmc_default_months: 18, tmc_warning_months: 24, third_party_label_mode: 'lot_only', label_quantity_min_digit_mm: null,
      updated_at: null, updated_by_username: null }]
    fireEvent.click(screen.getByTestId('policy-labels-retry'))
    expect(await screen.findByTestId('policy-labels-tmc_default_months')).toHaveValue(18)
  })
})

describe('ArticlesTab: an article edited', () => {
  it('sends every field of the article with the change', async () => {
    serve({
      'GET /labels/articles/': page([ARTICLE]), 'GET /packaging-formats/': page([FORMAT]), 'GET /labels/templates/': [200, [TEMPLATE]],
      'PATCH /labels/articles/4/': (body) => [200, { ...ARTICLE, ...body }],
    })
    wrap(<ArticlesTab user={office} />)
    fireEvent.click(within(await screen.findByTestId('article-row-EVO075')).getByTestId('article-edit'))
    const flyout = await screen.findByTestId('article-flyout')
    fireEvent.change(within(flyout).getByTestId('article-brand'), { target: { value: 'Frantoio Rossi' } })
    fireEvent.change(within(flyout).getByTestId('article-template'), { target: { value: '2' } })
    fireEvent.click(within(flyout).getByTestId('article-save'))
    await waitFor(() => expect(writes('PATCH', '/labels/articles/4/')).toHaveLength(1))
    expect(writes('PATCH', '/labels/articles/4/')[0].body).toEqual({
      code: 'EVO075', name: 'Olio del Frantoio', category: 'evo', format_id: 7, brand: 'Frantoio Rossi', ean: '', storage_text: 'Conservare al fresco',
      fbo_mode: 'mill', organoleptic_terms: '', organic_control_code: '', nutrition_basis: '', nutrition: {}, nutrition_exempt_reason: '',
      template_id: 2, is_active: true, claim_cold: false, claim_vintage: false, claim_acidity: false, claim_organic: false, claim_dop: false,
    })
    await expectToast('Articolo EVO075 salvato.')
    await waitFor(() => expect(screen.queryByTestId('article-flyout')).toBeNull())
  })
})

describe('TextsTab: a text and a template saved', () => {
  const routes = (extra = {}) => ({
    'GET /labels/category-texts/': [200, []], 'GET /labels/origin-texts/': [200, []], 'GET /labels/templates/': [200, []],
    'GET /labels/legibility/': [200, { min_body_pt: '6.22', threshold_mm: '1.20', x_height_em: '0.5469' }],
    ...extra,
  })

  it('records an origin text with its source', async () => {
    serve(routes({ 'POST /labels/origin-texts/': (body) => [201, { id: 3, verified: false, ...body }] }))
    wrap(<TextsTab user={office} />)
    fireEvent.click(await screen.findByTestId('label-text-new-origin'))
    const flyout = await screen.findByTestId('label-text-flyout')
    expect(within(flyout).getByTestId('label-text-save')).toBeDisabled()
    fireEvent.change(within(flyout).getByTestId('label-text-code'), { target: { value: '5' } })
    fireEvent.change(within(flyout).getByTestId('label-text-text'), { target: { value: ' Miscela di oli di oliva originari dell\'Unione europea ' } })
    fireEvent.change(within(flyout).getByTestId('label-text-source'), { target: { value: 'Reg. UE 2022/2104' } })
    fireEvent.click(within(flyout).getByTestId('label-text-save'))
    await waitFor(() => expect(writes('POST', '/labels/origin-texts/')).toHaveLength(1))
    expect(writes('POST', '/labels/origin-texts/')[0].body).toEqual({
      text: 'Miscela di oli di oliva originari dell\'Unione europea', source: 'Reg. UE 2022/2104', is_active: true, origin_code: '5',
    })
    await expectToast('Testo salvato.')
  })

  it('records a template with its size and the panel of each field', async () => {
    serve(routes({ 'POST /labels/templates/': (body) => [201, { id: 5, version: 1, ...body }] }))
    wrap(<TextsTab user={office} />)
    fireEvent.click(await screen.findByTestId('label-template-new'))
    const flyout = await screen.findByTestId('label-template-flyout')
    fireEvent.change(within(flyout).getByTestId('label-template-code'), { target: { value: 'rot' } })
    fireEvent.change(within(flyout).getByTestId('label-template-name'), { target: { value: 'Rotolo piccolo' } })
    fireEvent.change(within(flyout).getByTestId('label-template-page'), { target: { value: 'roll' } })
    fireEvent.change(within(flyout).getByTestId('label-template-width_mm'), { target: { value: '60,5' } })
    fireEvent.change(within(flyout).getByTestId('label-template-field-lot-size'), { target: { value: '8' } })
    fireEvent.change(within(flyout).getByTestId('label-template-field-ean-panel'), { target: { value: 'front' } })
    fireEvent.click(within(flyout).getByTestId('label-template-save'))
    await waitFor(() => expect(writes('POST', '/labels/templates/')).toHaveLength(1))
    const { body } = writes('POST', '/labels/templates/')[0]
    expect(body).toMatchObject({ code: 'ROT', name: 'Rotolo piccolo', page: 'roll', width_mm: '60.5', height_mm: '50.0', margin_mm: '3.0' })
    expect(body.fields).toMatchObject({
      name: { panel: 'front' }, origin: { panel: 'front' }, lot: { panel: 'back', size_pt: '8' }, ean: { panel: 'front' }, storage: { panel: 'back' },
    })
    expect(Object.keys(body.fields)).toHaveLength(15)
    await expectToast('Modello ROT v1 salvato.')
  })
})

describe('StockTab: the lots of the mill', () => {
  it('names the two actions of a lot by what they do: record a movement, read its history', async () => {
    serve({ 'GET /finished-goods/lots/': page([LOT]) })
    wrap(<StockTab user={office} />)
    const row = await screen.findByTestId('fg-lot-row-L26-0012')
    expect(within(row).getByTestId('fg-lot-move')).toHaveTextContent(/^Registra movimento$/)
    expect(within(row).getByTestId('fg-lot-history')).toHaveTextContent(/^Storico$/)
    expect(within(row).getByTestId('fg-lot-move').querySelector('svg')).not.toBeNull()
  })

  it('on a phone gives the two actions of a lot card no icons, so the lot code keeps its line', async () => {
    serve({ 'GET /finished-goods/lots/': page([LOT]) })
    window.innerWidth = 412
    try {
      wrap(<StockTab user={office} />)
      const card = await screen.findByTestId('fg-lot-row-L26-0012')
      for (const subj of ['fg-lot-move', 'fg-lot-history']) expect(within(card).getByTestId(subj).querySelector('svg')).toBeNull()
      expect(within(card).getByTestId('fg-lot-move')).toHaveTextContent(/^Registra movimento$/)
    } finally {
      window.innerWidth = 1024
    }
  })

  it('records a lot from the oil of the mill with the TMC proposed', async () => {
    let lots = []
    serve({
      'GET /finished-goods/lots/': () => page(lots),
      'GET /storage-tanks/': page([MILL_TANK]),
      'GET /packaging-formats/': page([FORMAT]),
      'GET /admin-policy/bottling/': [200, ORIGINS],
      'GET /labels/tmc-proposal/': [200, { best_before: '2028-05-20', months: 18 }],
      'POST /finished-goods/lots/': () => {
        lots = [{ ...LOT, lot_code: 'L26-0013', id: 12 }]
        return [201, { lot_code: 'L26-0013', run: { ...LOT, id: 12, lot_code: 'L26-0013' }, warnings: [] }]
      },
    })
    wrap(<StockTab user={office} />)
    await screen.findByText('Nessun lotto del frantoio.')
    fireEvent.click(screen.getByTestId('fg-lot-new'))
    const flyout = await screen.findByTestId('mill-lot-flyout')
    await waitFor(() => expect(within(flyout).getByTestId('mill-lot-best-before')).toHaveValue('2028-05-20'))
    await waitFor(() => expect(within(flyout).getByTestId('mill-lot-tank').querySelectorAll('option').length).toBeGreaterThan(0))
    fireEvent.change(within(flyout).getByTestId('mill-lot-tank'), { target: { value: '5' } })
    fireEvent.change(within(flyout).getByTestId('mill-lot-kg'), { target: { value: '82,44' } })
    fireEvent.change(await within(flyout).findByTestId('mill-lot-units-BOT075'), { target: { value: '120' } })
    expect(within(flyout).getByTestId('mill-lot-liters')).toHaveTextContent(/90,00 L/)
    // the harvest's format in its hint, never an example campaign in the field
    expect(within(flyout).getByTestId('mill-lot-harvest')).not.toHaveAttribute('placeholder')
    expect(within(flyout).getByTestId('mill-lot-harvest')).toHaveAccessibleDescription('Solo se il lotto è al 100% di quella raccolta (aaaa/aaaa).')
    fireEvent.click(within(flyout).getByTestId('mill-lot-save'))
    await waitFor(() => expect(writes('POST', '/finished-goods/lots/')).toHaveLength(1))
    expect(writes('POST', '/finished-goods/lots/')[0].body).toEqual({
      tank_id: 5, bulk_kg: '82.44', category: 'evo', labelled: true, best_before: '2028-05-20', harvest_campaign: '',
      lines: [{ format_id: 7, units: 120 }], acknowledge: [],
    })
    expect(writes('POST', '/finished-goods/lots/')[0].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    await expectToast('Lotto L26-0013 registrato.')
    expect(await screen.findByTestId('fg-lot-row-L26-0013')).toBeInTheDocument()
    expect(screen.queryByTestId('mill-lot-flyout')).toBeNull()
  })

  // the origin of a lot from a tank without a DOP/IGP certification: never one of the DOP/IGP
  // origins, which the server gives to the lots of a DOP/IGP tank
  const millLot = async (tank, policy, answer) => {
    serve({
      'GET /finished-goods/lots/': page([]), 'GET /storage-tanks/': page([tank].flat()), 'GET /packaging-formats/': page([FORMAT]),
      'GET /admin-policy/bottling/': [200, policy], 'GET /labels/tmc-proposal/': [200, { best_before: '2028-05-20', months: 18 }],
      'POST /finished-goods/lots/': answer,
    })
    wrap(<StockTab user={office} />)
    fireEvent.click(await screen.findByTestId('fg-lot-new'))
    const flyout = await screen.findByTestId('mill-lot-flyout')
    await waitFor(() => expect(within(flyout).getByTestId('mill-lot-tank').querySelectorAll('option').length).toBeGreaterThan(0))
    fireEvent.change(within(flyout).getByTestId('mill-lot-tank'), { target: { value: '5' } })
    fireEvent.change(within(flyout).getByTestId('mill-lot-kg'), { target: { value: '82,44' } })
    fireEvent.change(await within(flyout).findByTestId('mill-lot-units-BOT075'), { target: { value: '120' } })
    return flyout
  }

  it('never offers a DOP/IGP default of the rules for a tank without certification: it proposes and sends another', async () => {
    const flyout = await millLot(MILL_TANK, { ...ORIGINS, default_origin_code: '13' }, [201, { lot_code: 'L26-0013', run: { ...LOT, id: 12 }, warnings: [] }])
    const origin = await within(flyout).findByTestId('mill-lot-origin')
    await waitFor(() => expect(origin).toHaveValue('1'))
    expect(within(origin).getAllByRole('option').map((option) => option.value)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'])
    fireEvent.click(within(flyout).getByTestId('mill-lot-save'))
    await waitFor(() => expect(writes('POST', '/finished-goods/lots/')).toHaveLength(1))
    // sent: without it the server would give the lot its DOP/IGP default
    expect(writes('POST', '/finished-goods/lots/')[0].body).toMatchObject({ origin_code: '1' })
  })

  it('leaves a non-DOP default of the rules to the server, and a DOP/IGP tank its own origin', async () => {
    const flyout = await millLot(MILL_TANK, ORIGINS, [201, { lot_code: 'L26-0013', run: { ...LOT, id: 12 }, warnings: [] }])
    await waitFor(() => expect(within(flyout).getByTestId('mill-lot-origin')).toHaveValue('2'))
    fireEvent.click(within(flyout).getByTestId('mill-lot-save'))
    await waitFor(() => expect(writes('POST', '/finished-goods/lots/')).toHaveLength(1))
    expect(writes('POST', '/finished-goods/lots/')[0].body).not.toHaveProperty('origin_code')
  })

  it('shows under the origin the refusal of a default the tank does not justify', async () => {
    const dop = { ...MILL_TANK, origins: [{ is_organic: false, certification: 'dop', certification_name: 'Terra di Bari' }], mixed_origin: null }
    const flyout = await millLot(dop, ORIGINS, [409, { code: 'origin_required', detail: 'Origine del lotto richiesta.' }])
    // a DOP/IGP tank: the server gives the lot its origin
    expect(within(flyout).queryByTestId('mill-lot-origin')).toBeNull()
    expect(within(flyout).getByTestId('mill-lot-save')).toBeEnabled()
    cleanup()
    const plain = await millLot(MILL_TANK, ORIGINS, [409, { code: 'origin_required', detail: 'Origine del lotto richiesta.' }])
    await waitFor(() => expect(within(plain).getByTestId('mill-lot-origin')).toHaveValue('2'))
    fireEvent.click(within(plain).getByTestId('mill-lot-save'))
    expect(await within(plain).findByText("Scegli l'origine del lotto: quella predefinita delle regole (DOP/IGP) non vale per questa botte.")).toBeInTheDocument()
    expect(within(plain).getByTestId('mill-lot-origin')).toHaveAttribute('aria-invalid', 'true')
    expect(within(plain).queryByTestId('mill-lot-error')).toBeNull()
  })

  it('keeps a lot recorded with warnings on screen, each warning on its row', async () => {
    const flyout = await millLot(MILL_TANK, ORIGINS, [201, { lot_code: 'L26-0013', run: { ...LOT, id: 12 },
      warnings: [{ code: 'tmc_long', months: 30, warning_months: 24 }] }])
    await waitFor(() => expect(within(flyout).getByTestId('mill-lot-origin')).toHaveValue('2'))
    fireEvent.click(within(flyout).getByTestId('mill-lot-save'))
    expect(await within(flyout).findByTestId('mill-lot-done')).toHaveTextContent('L26-0013')
    const warnings = within(flyout).getByTestId('mill-lot-warnings')
    expect(warnings).toHaveTextContent('Avvisi')
    expect(within(warnings).getByTestId('mill-lot-warnings-tmc_long')).toHaveTextContent('TMC a 30 mesi, oltre i 24 delle regole.')
  })

  it('asks to confirm the oil awaiting classification and sends it acknowledged', async () => {
    let attempts = 0
    const flyout = await millLot(MILL_TANK, ORIGINS, () => {
      attempts += 1
      return attempts === 1
        ? [409, { code: 'confirmation_required', detail: 'Conferma.', warnings: [{ code: 'tl_unclassified', severity: 'warning' }] }]
        : [201, { lot_code: 'L26-0013', run: { ...LOT, id: 12 }, warnings: [] }]
    })
    await waitFor(() => expect(within(flyout).getByTestId('mill-lot-origin')).toHaveValue('2'))
    fireEvent.click(within(flyout).getByTestId('mill-lot-save'))
    const warnings = await within(flyout).findByTestId('mill-lot-warnings')
    expect(within(warnings).getByTestId('mill-lot-warnings-tl_unclassified')).toHaveTextContent('Olio in attesa di classificazione')
    await clickArmed(within(flyout).getByTestId('mill-lot-confirm'))
    await waitFor(() => expect(writes('POST', '/finished-goods/lots/')).toHaveLength(2))
    expect(writes('POST', '/finished-goods/lots/')[1].body.acknowledge).toEqual(['tl_unclassified'])
  })

  // a lot whose first write the server asks to confirm (tl_unclassified), then records
  const askedLot = async () => {
    let attempts = 0
    const flyout = await millLot(MILL_TANK, ORIGINS, () => {
      attempts += 1
      return attempts === 1
        ? [409, { code: 'confirmation_required', detail: 'Conferma.', warnings: [{ code: 'tl_unclassified', severity: 'warning' }] }]
        : [201, { lot_code: 'L26-0013', run: { ...LOT, id: 12 }, warnings: [] }]
    })
    await waitFor(() => expect(within(flyout).getByTestId('mill-lot-origin')).toHaveValue('2'))
    fireEvent.click(within(flyout).getByTestId('mill-lot-save'))
    expect(await within(flyout).findByTestId('mill-lot-confirm')).toHaveTextContent('Conferma e registra')
    return flyout
  }

  it('with a confirmation asked, the lot\'s warning is focused as it appears, and neither Enter nor a click right away confirms', async () => {
    const flyout = await askedLot()
    const notice = within(flyout).getByRole('group', { name: 'Avvisi da confermare' })
    expect(notice).toContainElement(within(flyout).getByTestId('mill-lot-warnings-tl_unclassified'))
    expect(notice).toHaveFocus()
    expect(within(flyout).queryByTestId('mill-lot-save')).toBeNull()
    const confirm = within(flyout).getByTestId('mill-lot-confirm')
    expect(confirm).toBeDisabled()
    fireEvent.click(confirm) // the second half of a double-click on «Registra il lotto»
    const kg = within(flyout).getByTestId('mill-lot-kg')
    kg.focus()
    fireEvent.submit(kg.closest('form')) // a second Enter
    expect(notice).toHaveFocus()
    await clickArmed(confirm)
    await waitFor(() => expect(writes('POST', '/finished-goods/lots/')).toHaveLength(2))
    expect(writes('POST', '/finished-goods/lots/').map((write) => write.body.acknowledge)).toEqual([[], ['tl_unclassified']])
  })

  it('keeps the lot\'s confirmation off while the form is not valid', async () => {
    const flyout = await askedLot()
    const confirm = within(flyout).getByTestId('mill-lot-confirm')
    await waitFor(() => expect(confirm).toBeEnabled())
    fireEvent.change(within(flyout).getByTestId('mill-lot-kg'), { target: { value: '' } })
    expect(confirm).toBeDisabled()
    fireEvent.click(confirm)
    expect(writes('POST', '/finished-goods/lots/')).toHaveLength(1)
  })

  it('confirms a mill lot for every code the server asked, across two answers', async () => {
    const answers = [
      [409, { code: 'confirmation_required', detail: 'Conferma.', warnings: [{ code: 'tl_unclassified', severity: 'warning' }] }],
      [409, { code: 'confirmation_required', detail: 'La botte ha olio di altra provenienza.', warnings: [{ code: 'tank_mixed_origin', severity: 'warning' }] }],
    ]
    const flyout = await millLot(MILL_TANK, ORIGINS, () => answers.shift() ?? [201, { lot_code: 'L26-0013', run: { ...LOT, id: 12 }, warnings: [] }])
    await waitFor(() => expect(within(flyout).getByTestId('mill-lot-origin')).toHaveValue('2'))
    fireEvent.click(within(flyout).getByTestId('mill-lot-save'))
    await clickArmed(await within(flyout).findByTestId('mill-lot-confirm'))
    expect(await within(flyout).findByTestId('mill-lot-warnings-tank_mixed_origin')).toBeInTheDocument()
    await clickArmed(within(flyout).getByTestId('mill-lot-confirm'))
    await waitFor(() => expect(writes('POST', '/finished-goods/lots/')).toHaveLength(3))
    expect(writes('POST', '/finished-goods/lots/').map((write) => write.body.acknowledge)).toEqual([[], ['tl_unclassified'], ['tl_unclassified', 'tank_mixed_origin']])
  })

  // what the server asked for a tank and a category is asked again for another
  for (const [what, field, value] of [['tank', 'mill-lot-tank', '8'], ['category', 'mill-lot-category', 'virgin']]) {
    it(`forgets the confirmations asked once the ${what} changes: back to the save`, async () => {
      const otherTank = { ...MILL_TANK, id: 8, code: 'T008', sian_code: 'S8', name: 'Botte del frantoio 2' }
      const flyout = await millLot([MILL_TANK, otherTank], ORIGINS, [409, { code: 'confirmation_required', detail: 'Conferma.',
        warnings: [{ code: 'tl_unclassified', severity: 'warning' }] }])
      await waitFor(() => expect(within(flyout).getByTestId('mill-lot-origin')).toHaveValue('2'))
      fireEvent.click(within(flyout).getByTestId('mill-lot-save'))
      expect(await within(flyout).findByTestId('mill-lot-confirm')).toBeInTheDocument()
      expect(within(flyout).getByTestId('mill-lot-warnings')).toBeInTheDocument()
      fireEvent.change(within(flyout).getByTestId(field), { target: { value } })
      expect(within(flyout).queryByTestId('mill-lot-confirm')).toBeNull()
      expect(within(flyout).queryByTestId('mill-lot-warnings')).toBeNull()
      fireEvent.click(within(flyout).getByTestId('mill-lot-save'))
      await waitFor(() => expect(writes('POST', '/finished-goods/lots/')).toHaveLength(2))
      expect(writes('POST', '/finished-goods/lots/')[1].body.acknowledge).toEqual([])
    })
  }

  it('sends the origin of the old default once the server asked for one (the rules changed meanwhile)', async () => {
    let attempts = 0
    const flyout = await millLot(MILL_TANK, ORIGINS, () => {
      attempts += 1
      return attempts === 1 ? [409, { code: 'origin_required', detail: 'Origine del lotto richiesta.' }] : [201, { lot_code: 'L26-0013', run: { ...LOT, id: 12 }, warnings: [] }]
    })
    await waitFor(() => expect(within(flyout).getByTestId('mill-lot-origin')).toHaveValue('2'))
    fireEvent.click(within(flyout).getByTestId('mill-lot-save'))
    await within(flyout).findByText("Scegli l'origine del lotto: quella predefinita delle regole (DOP/IGP) non vale per questa botte.")
    fireEvent.click(within(flyout).getByTestId('mill-lot-save'))
    await waitFor(() => expect(writes('POST', '/finished-goods/lots/')).toHaveLength(2))
    expect(writes('POST', '/finished-goods/lots/').map((write) => write.body.origin_code)).toEqual([undefined, '2'])
  })

  it('records no lot of a tank without certification until the rules are read, and reads them again', async () => {
    let reads = 0
    serve({
      'GET /finished-goods/lots/': page([]), 'GET /storage-tanks/': page([MILL_TANK]), 'GET /packaging-formats/': page([FORMAT]),
      'GET /admin-policy/bottling/': () => { reads += 1; return reads === 1 ? [500, { detail: 'boom' }] : [200, ORIGINS] },
      'GET /labels/tmc-proposal/': [200, { best_before: '2028-05-20', months: 18 }],
    })
    wrap(<StockTab user={office} />)
    fireEvent.click(await screen.findByTestId('fg-lot-new'))
    const flyout = await screen.findByTestId('mill-lot-flyout')
    await waitFor(() => expect(within(flyout).getByTestId('mill-lot-tank').querySelectorAll('option').length).toBeGreaterThan(0))
    fireEvent.change(within(flyout).getByTestId('mill-lot-tank'), { target: { value: '5' } })
    fireEvent.change(within(flyout).getByTestId('mill-lot-kg'), { target: { value: '82,44' } })
    fireEvent.change(await within(flyout).findByTestId('mill-lot-units-BOT075'), { target: { value: '120' } })
    // without the rules the origin is unknown: the server would give the lot its default
    expect(await within(flyout).findByTestId('mill-lot-origins-error')).toBeInTheDocument()
    expect(within(flyout).getByTestId('mill-lot-save')).toBeDisabled()
    fireEvent.click(within(flyout).getByTestId('mill-lot-origins-error-retry'))
    await waitFor(() => expect(within(flyout).getByTestId('mill-lot-origin')).toHaveValue('2'))
    expect(within(flyout).getByTestId('mill-lot-save')).toBeEnabled()
  })

  it('sells a lot with a DDT to the customer chosen', async () => {
    serve({
      'GET /finished-goods/lots/': page([LOT]), 'GET /storage-tanks/': page([]),
      'POST /finished-goods/sales/': [201, { note: { id: 8, label: '13/2026', year: 2026, number: 13 } }],
    })
    wrap(<StockTab user={office} />)
    fireEvent.click(within(await screen.findByTestId('fg-lot-row-L26-0012')).getByTestId('fg-lot-move'))
    const flyout = await screen.findByTestId('fg-movement-flyout')
    fireEvent.change(within(flyout).getByTestId('fg-movement-kind'), { target: { value: 'sale' } })
    fireEvent.change(within(flyout).getByTestId('fg-movement-units'), { target: { value: '5' } })
    expect(within(flyout).getByTestId('fg-movement-save')).toBeDisabled() // the buyer first
    fireEvent.click(within(flyout).getByTestId('fg-movement-customer'))
    fireEvent.click(within(flyout).getByTestId('fg-movement-save'))
    await waitFor(() => expect(writes('POST', '/finished-goods/sales/')).toHaveLength(1))
    expect(writes('POST', '/finished-goods/sales/')[0].body).toEqual({ customer_id: 7, lines: [{ run_id: 11, format_id: 7, units: 5 }] })
    await expectToast('DDT 13/2026 emesso.')
  })

  it('names every kind of movement, the restock of a return too', async () => {
    const movement = (id, kind, direction, quarantine = false) => ({ id, occurred_at: '2026-11-25T10:00:00+01:00', kind, format: FORMAT, units: 2,
      direction, liters: '1.50', tank: null, kg: null, delivery_note: null, quarantine, reversed: false, reversible: false })
    serve({
      'GET /finished-goods/lots/': page([LOT]),
      'GET /finished-goods/movements/': page([movement(5, 'return', 1, true), movement(6, 'restock', -1, true), movement(7, 'restock', 1)]),
    })
    wrap(<StockTab user={office} />)
    fireEvent.click(within(await screen.findByTestId('fg-lot-row-L26-0012')).getByTestId('fg-lot-history'))
    const history = await screen.findByTestId('fg-movements-L26-0012')
    expect(await within(history).findByTestId('fg-movement-row-6')).toHaveTextContent('Rimesso in vendita')
    expect(within(history).getByTestId('fg-movement-row-7')).toHaveTextContent('Rimesso in vendita')
    expect(history).not.toHaveTextContent('restock')
  })

  it('labels, signs and reverses a lot of the mill bottled without labels (L1)', async () => {
    const L1 = { ...LOT, operation: 'L1', labelled: false, labelled_at: null, labellable: true, sign_available: true, reversible: true }
    let lot = L1
    serve({
      'GET /finished-goods/lots/': () => page([lot]),
      'GET /admin-policy/bottling/': [200, { sian_reg_days: 6 }],
      'POST /bottling/runs/11/labelled/': () => {
        lot = { ...L1, labelled_at: '2026-11-25T10:00:00+01:00', labellable: false, sign_available: false }
        return [200, { run: lot, warnings: [] }]
      },
      'GET /bottling/runs/11/sign/': [200, {}],
      'POST /bottling/runs/11/reverse/': [409, { detail: 'Il lotto ha movimenti del magazzino: stornali prima.', code: 'lot_has_movements' }],
    })
    wrap(<StockTab user={admin} />)
    const row = await screen.findByTestId('fg-lot-row-L26-0012')
    fireEvent.click(within(row).getByTestId('data-table-row-menu'))
    fireEvent.click(screen.getByTestId('fg-lot-sign'))
    await waitFor(() => expect(printed).toEqual([{ filename: 'cartello-L26-0012.pdf' }]))

    fireEvent.click(within(row).getByTestId('data-table-row-menu'))
    fireEvent.click(screen.getByTestId('fg-lot-reverse'))
    const reverse = await screen.findByTestId('fg-lot-reverse-modal')
    fireEvent.change(within(reverse).getByTestId('fg-lot-reverse-reason'), { target: { value: 'Lotto registrato due volte' } })
    fireEvent.click(within(reverse).getByTestId('fg-lot-reverse-confirm'))
    expect(await within(reverse).findByTestId('fg-lot-reverse-error')).toHaveTextContent('Il lotto ha movimenti del magazzino: stornali prima.')
    expect(writes('POST', '/bottling/runs/11/reverse/')[0].body).toEqual({ reason: 'Lotto registrato due volte' })
    fireEvent.click(within(reverse).getByTestId('fg-lot-reverse-cancel'))
    await waitFor(() => expect(screen.queryByTestId('fg-lot-reverse-modal')).toBeNull())

    fireEvent.click(within(row).getByTestId('data-table-row-menu'))
    fireEvent.click(screen.getByTestId('fg-lot-labelled'))
    const modal = await screen.findByTestId('bottling-run-labelled-modal')
    fireEvent.click(within(modal).getByTestId('bottling-run-labelled-confirm'))
    await waitFor(() => expect(writes('POST', '/bottling/runs/11/labelled/')).toHaveLength(1))
    expect(writes('POST', '/bottling/runs/11/labelled/')[0].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    await expectToast('Etichettatura del lotto L26-0012 registrata.')
    expect(await within(await screen.findByTestId('fg-lot-row-L26-0012')).findByTestId('fg-lot-labelled-on')).toHaveTextContent(/25\/11/)
  })

  it('offers nothing of the kind to the viewer, nor on a labelled lot', async () => {
    serve({ 'GET /finished-goods/lots/': page([{ ...LOT, labellable: false, sign_available: false, reversible: true }]) })
    wrap(<StockTab user={office} />)
    const row = await screen.findByTestId('fg-lot-row-L26-0012')
    expect(within(row).queryByTestId('data-table-row-menu')).toBeNull() // the office does not reverse (stock_adjustment_roles: admins)
  })

  // the kinds the movement form offers, by the test ids of its options
  const offeredKinds = (flyout) => within(within(flyout).getByTestId('fg-movement-kind')).getAllByRole('option')
    .map((option) => option.getAttribute('data-test-subj'))

  it('marks a lot awaiting classification, never sold, given away nor sent to the company shop', async () => {
    const PENDING = { ...LOT, category: 'pending' }
    serve({
      'GET /finished-goods/lots/': page([PENDING, { ...LOT, id: 12, lot_code: 'L26-0013' }]), 'GET /storage-tanks/': page([]),
      'POST /finished-goods/movements/': [201, { movement: { id: 3 }, warnings: [] }],
    })
    wrap(<StockTab user={admin} />)
    const row = await screen.findByTestId('fg-lot-row-L26-0012')
    expect(within(row).getByTestId('fg-lot-unclassified')).toHaveTextContent('In attesa di classificazione')
    expect(within(screen.getByTestId('fg-lot-row-L26-0013')).queryByTestId('fg-lot-unclassified')).toBeNull()
    fireEvent.click(within(row).getByTestId('fg-lot-move'))
    const flyout = await screen.findByTestId('fg-movement-flyout')
    expect(offeredKinds(flyout)).toEqual(['fg-movement-kind-emptying', 'fg-movement-kind-breakage', 'fg-movement-kind-return'])
    expect(within(flyout).getByTestId('fg-movement-kind')).toHaveValue('emptying')
    fireEvent.change(within(flyout).getByTestId('fg-movement-kind'), { target: { value: 'breakage' } })
    fireEvent.change(within(flyout).getByTestId('fg-movement-units'), { target: { value: '4' } })
    fireEvent.change(within(flyout).getByTestId('fg-movement-reason'), { target: { value: 'Bottiglie cadute dal bancale' } })
    fireEvent.click(within(flyout).getByTestId('fg-movement-save'))
    await waitFor(() => expect(writes('POST', '/finished-goods/movements/')).toHaveLength(1))
    expect(writes('POST', '/finished-goods/movements/')[0].body).toMatchObject({ run_id: 11, kind: 'breakage', units: 4 })
  })

  it('never offers the company shop, a gift or a sale with a DDT of a lot reclassified lampante', async () => {
    serve({ 'GET /finished-goods/lots/': page([{ ...LOT, category: 'lampante' }]), 'GET /storage-tanks/': page([]) })
    wrap(<StockTab user={admin} />)
    fireEvent.click(within(await screen.findByTestId('fg-lot-row-L26-0012')).getByTestId('fg-lot-move'))
    expect(offeredKinds(await screen.findByTestId('fg-movement-flyout')))
      .toEqual(['fg-movement-kind-emptying', 'fg-movement-kind-breakage', 'fg-movement-kind-return'])
  })

  it('offers every movement of a classified lot', async () => {
    serve({ 'GET /finished-goods/lots/': page([LOT]), 'GET /storage-tanks/': page([]) })
    wrap(<StockTab user={admin} />)
    fireEvent.click(within(await screen.findByTestId('fg-lot-row-L26-0012')).getByTestId('fg-lot-move'))
    expect(offeredKinds(await screen.findByTestId('fg-movement-flyout'))).toEqual(['fg-movement-kind-gift', 'fg-movement-kind-shop_transfer',
      'fg-movement-kind-emptying', 'fg-movement-kind-breakage', 'fg-movement-kind-return', 'fg-movement-kind-sale'])
  })

  // a gift or a breakage follows the policy stock_adjustment_roles (can(user, 'stock.adjust')), the administrators by default
  for (const [title, user, kinds] of [
    ['offers the office neither a gift nor a breakage', office, ['shop_transfer', 'emptying', 'return', 'sale']],
    ['offers the office a gift and a breakage once the policy names the staff', { ...office, policy_roles: { stock_adjustment_roles: 'staff' } },
      ['gift', 'shop_transfer', 'emptying', 'breakage', 'return', 'sale']],
    ['offers an administrator a gift and a breakage', admin, ['gift', 'shop_transfer', 'emptying', 'breakage', 'return', 'sale']],
  ]) {
    it(title, async () => {
      serve({ 'GET /finished-goods/lots/': page([LOT]), 'GET /storage-tanks/': page([]) })
      wrap(<StockTab user={user} />)
      fireEvent.click(within(await screen.findByTestId('fg-lot-row-L26-0012')).getByTestId('fg-lot-move'))
      const flyout = await screen.findByTestId('fg-movement-flyout')
      expect(offeredKinds(flyout)).toEqual(kinds.map((kind) => `fg-movement-kind-${kind}`))
      expect(within(flyout).getByTestId('fg-movement-kind')).toHaveValue(kinds[0])
    })
  }

  it('says which lot the server refuses to sell while awaiting classification', async () => {
    serve({
      'GET /finished-goods/lots/': page([LOT]), 'GET /storage-tanks/': page([]),
      'POST /finished-goods/movements/': [409, { detail: 'Il lotto L26-0012 è in attesa di classificazione: non si vende, non si regala e non va al punto vendita.', code: 'category_unclassified_sale',
        run_id: 11, lot_code: 'L26-0012', category: 'pending', index: 0 }],
    })
    wrap(<StockTab user={office} />)
    fireEvent.click(within(await screen.findByTestId('fg-lot-row-L26-0012')).getByTestId('fg-lot-move'))
    const flyout = await screen.findByTestId('fg-movement-flyout')
    fireEvent.change(within(flyout).getByTestId('fg-movement-units'), { target: { value: '2' } })
    fireEvent.click(within(flyout).getByTestId('fg-movement-save'))
    expect(await within(flyout).findByTestId('fg-movement-error'))
      .toHaveTextContent('Il lotto L26-0012 è in attesa di classificazione: non si vende, non si regala e non va al punto vendita.')
  })

  it('tells the warnings of the DDT of a sale', async () => {
    serve({
      'GET /finished-goods/lots/': page([LOT]), 'GET /storage-tanks/': page([]),
      'POST /finished-goods/sales/': [201, { note: { id: 8, label: '13/2026', year: 2026, number: 13 }, warnings: [{ code: 'recipient_address_missing', severity: 'warning' }] }],
    })
    wrap(<StockTab user={office} />)
    fireEvent.click(within(await screen.findByTestId('fg-lot-row-L26-0012')).getByTestId('fg-lot-move'))
    const flyout = await screen.findByTestId('fg-movement-flyout')
    fireEvent.change(within(flyout).getByTestId('fg-movement-kind'), { target: { value: 'sale' } })
    fireEvent.change(within(flyout).getByTestId('fg-movement-units'), { target: { value: '5' } })
    fireEvent.click(within(flyout).getByTestId('fg-movement-customer'))
    fireEvent.click(within(flyout).getByTestId('fg-movement-save'))
    await expectToast('DDT 13/2026 emesso.')
    await expectToast('Il cliente non ha un indirizzo: il DDT lo riporta vuoto.')
  })

  it('reverses a movement of a lot with its reason', async () => {
    const MOVEMENT = { id: 3, occurred_at: '2026-11-25T10:00:00+01:00', kind: 'gift', format: FORMAT, units: 10, direction: -1, liters: '7.50',
      tank: null, kg: null, delivery_note: null, quarantine: false, reversed: false, reversible: true }
    serve({
      'GET /finished-goods/lots/': page([LOT]), 'GET /finished-goods/movements/': page([MOVEMENT]),
      'POST /finished-goods/movements/3/reverse/': [200, { movement: { ...MOVEMENT, id: 4, kind: 'reversal' } }],
    })
    wrap(<StockTab user={admin} />)
    fireEvent.click(within(await screen.findByTestId('fg-lot-row-L26-0012')).getByTestId('fg-lot-history'))
    const history = await screen.findByTestId('fg-movements-L26-0012')
    fireEvent.click(within(await within(history).findByTestId('fg-movement-row-3')).getByTestId('fg-movement-reverse'))
    fireEvent.change(await screen.findByTestId('fg-movement-reverse-reason'), { target: { value: 'Omaggio registrato due volte' } })
    fireEvent.click(screen.getByTestId('fg-movement-reverse-confirm'))
    await waitFor(() => expect(writes('POST', '/finished-goods/movements/3/reverse/')).toHaveLength(1))
    expect(writes('POST', '/finished-goods/movements/3/reverse/')[0].body).toEqual({ reason: 'Omaggio registrato due volte' })
    await expectToast('Movimento stornato.')
  })
})

describe('PrintsTab: a print and its reprint', () => {
  const PREVIEW = { content: { mode: 'full', lot_code: 'L26-0012', panels: { front: [{ field: 'lot', lines: ['L26-0012'], size_pt: '7.0', bold: false }], back: [] } },
    warnings: [], counts: { units: 20, spare: 2, labels: 22, grid: [2, 5] } }

  it('freezes the print with its key, opens the PDF and lists it', async () => {
    let prints = []
    serve({
      'GET /labels/prints/': () => page(prints), 'GET /bottling/lots/': page([LOT]), 'GET /labels/articles/': page([ARTICLE]), 'GET /labels/templates/': [200, [TEMPLATE]],
      'GET /labels/lots/11/label-data/': [200, LABEL_DATA], 'POST /labels/preview/': [200, PREVIEW],
      'POST /labels/prints/': () => {
        prints = [PRINT]
        return [201, { print: PRINT, warnings: [] }]
      },
      'POST /labels/prints/21/pdf/': [200, {}],
    })
    wrap(<PrintsTab user={office} />)
    await screen.findByText('Nessuna stampa.')
    fireEvent.click(screen.getByTestId('label-print-new'))
    const flyout = await screen.findByTestId('label-print-flyout')
    await waitFor(() => expect(within(flyout).getByTestId('label-print-lot').querySelectorAll('option').length).toBeGreaterThan(0))
    fireEvent.change(within(flyout).getByTestId('label-print-lot'), { target: { value: '11' } })
    fireEvent.change(within(flyout).getByTestId('label-print-article'), { target: { value: '4' } })
    fireEvent.change(within(flyout).getByTestId('label-print-template'), { target: { value: '2' } })
    fireEvent.change(within(flyout).getByTestId('label-print-units'), { target: { value: '20' } })
    fireEvent.change(within(flyout).getByTestId('label-print-spare'), { target: { value: '2' } })
    fireEvent.click(within(flyout).getByTestId('label-print-preview'))
    expect(await within(flyout).findByTestId('label-print-counts')).toHaveTextContent('22 etichette, 2 × 5 per foglio.')
    fireEvent.click(within(flyout).getByTestId('label-print-save'))
    await waitFor(() => expect(writes('POST', '/labels/prints/')).toHaveLength(1))
    const [sent] = writes('POST', '/labels/prints/')
    expect(sent.body).toEqual({ run_id: 11, template_id: 2, best_before_style: 'day', spare: 2, article_id: 4, units: 20 })
    expect(sent.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    await waitFor(() => expect(printed).toEqual([{ filename: 'etichette-L26-0012-21.pdf' }]))
    await expectToast('Etichette del lotto L26-0012 stampate.')
    expect(await screen.findByTestId('label-print-row-21')).toHaveTextContent('L26-0012')
    expect(screen.queryByTestId('label-print-flyout')).toBeNull()
  })

  it("proposes the article's template", async () => {
    serve({
      'GET /labels/prints/': page([]), 'GET /bottling/lots/': page([LOT]), 'GET /labels/templates/': [200, [TEMPLATE, { ...TEMPLATE, id: 3, code: 'ROT' }]],
      'GET /labels/articles/': page([{ ...ARTICLE, template: { id: 3, code: 'ROT', version: 1 } }]),
      'GET /labels/lots/11/label-data/': [200, LABEL_DATA], 'POST /labels/preview/': [200, PREVIEW],
    })
    wrap(<PrintsTab user={office} />)
    fireEvent.click(await screen.findByTestId('label-print-new'))
    const flyout = await screen.findByTestId('label-print-flyout')
    await waitFor(() => expect(within(flyout).getByTestId('label-print-lot').querySelectorAll('option').length).toBeGreaterThan(1))
    fireEvent.change(within(flyout).getByTestId('label-print-lot'), { target: { value: '11' } })
    expect(within(flyout).getByTestId('label-print-template')).toHaveValue('')
    fireEvent.change(within(flyout).getByTestId('label-print-article'), { target: { value: '4' } })
    expect(within(flyout).getByTestId('label-print-template')).toHaveValue('3')
    fireEvent.click(within(flyout).getByTestId('label-print-preview'))
    await within(flyout).findByTestId('label-print-counts')
    expect(writes('POST', '/labels/preview/')[0].body).toMatchObject({ run_id: 11, article_id: 4, template_id: 3 })
    // a template chosen by hand stays
    fireEvent.change(within(flyout).getByTestId('label-print-template'), { target: { value: '2' } })
    fireEvent.change(within(flyout).getByTestId('label-print-article'), { target: { value: '' } })
    fireEvent.change(within(flyout).getByTestId('label-print-article'), { target: { value: '4' } })
    expect(within(flyout).getByTestId('label-print-template')).toHaveValue('2')
  })

  it('never prints on Enter before the preview', async () => {
    serve({
      'GET /labels/prints/': page([]), 'GET /bottling/lots/': page([LOT]), 'GET /labels/articles/': page([ARTICLE]), 'GET /labels/templates/': [200, [TEMPLATE]],
      'GET /labels/lots/11/label-data/': [200, LABEL_DATA], 'POST /labels/preview/': [200, PREVIEW],
    })
    wrap(<PrintsTab user={office} />)
    fireEvent.click(await screen.findByTestId('label-print-new'))
    const flyout = await screen.findByTestId('label-print-flyout')
    await waitFor(() => expect(within(flyout).getByTestId('label-print-lot').querySelectorAll('option').length).toBeGreaterThan(1))
    fireEvent.change(within(flyout).getByTestId('label-print-lot'), { target: { value: '11' } })
    fireEvent.change(within(flyout).getByTestId('label-print-template'), { target: { value: '2' } })
    // Enter in a field submits the drawer's form
    fireEvent.submit(within(flyout).getByTestId('label-print-units').closest('form'))
    fireEvent.click(within(flyout).getByTestId('label-print-preview'))
    await within(flyout).findByTestId('label-print-counts')
    expect(writes('POST', '/labels/prints/')).toHaveLength(0)
  })

  it('reprints the frozen snapshot from its row', async () => {
    serve({ 'GET /labels/prints/': page([PRINT]), 'POST /labels/prints/21/pdf/': [200, {}] })
    wrap(<PrintsTab user={office} />)
    fireEvent.click(within(await screen.findByTestId('label-print-row-21')).getByTestId('label-print-reprint'))
    await waitFor(() => expect(printed).toEqual([{ filename: 'etichette-L26-0012-21.pdf' }]))
    expect(writes('POST', '/labels/prints/21/pdf/')).toHaveLength(1)
  })
})

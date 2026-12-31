import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import i18n from '../../../i18n'
import ProductsPage from '../../../pages/ProductsPage'
import * as index from '..'
import * as api from '../labelsApi'
import ArticlesTab from '../ArticlesTab'
import LabelsPolicyPanel from '../LabelsPolicyPanel'
import PrintsTab, { LabelPreview } from '../PrintsTab'
import StockTab from '../StockTab'
import TextsTab from '../TextsTab'
import { eanValid, labelsErrorText, labelsWarningText, parseCount, sizeValue } from '../labelsModel'
import { ApiError } from '../../../lib/api'
import { renderUi } from '../../../test/renderUi'

// The products page and its tabs, the policy panel of the labels,
// the article form, the texts not seeded with their verification, the stock of the mill's lots,
// the print with its preview and its warnings, the helpers.
const office = { id: 3, role: 'office' }
const admin = { id: 1, role: 'admin' }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const page = (results) => ({ count: results.length, next: null, previous: null, results })
const wrap = (node, path = '/products') => renderUi(node, { route: path })
// the toasts on screen (notify)
const shownToasts = () => [...document.querySelectorAll('[data-toast-color]')].map((node) => ({ color: node.getAttribute('data-toast-color'), text: node.textContent }))

function server(routes) {
  const writes = []
  const fetchMock = vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method !== 'GET') writes.push({ method, path, body: init.body ? JSON.parse(init.body) : null, headers: init.headers })
    for (const [pattern, answer] of routes) {
      if (typeof pattern === 'string' ? path.startsWith(pattern) && method === 'GET' : pattern.test(`${method} ${path}`)) {
        const value = typeof answer === 'function' ? answer({ method, path, init }) : answer
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, writes }
}

const POLICY = { tmc_default_months: 18, tmc_warning_months: 24, third_party_label_mode: 'lot_only', updated_at: null, updated_by_username: null }
const FORMAT = { id: 7, code: 'BOT075', name: 'Bottiglia 0,75 L', kind: 'bottle', capacity_liters: '0.750', for_catering: false, is_active: true }
const ARTICLE = {
  id: 4, code: 'EVO075', name: 'Olio del Frantoio', category: 'evo', format: FORMAT, is_active: true, brand: '', ean: '', storage_text: '',
  fbo_mode: 'mill', claim_cold: false, claim_vintage: false, claim_acidity: false, organoleptic_terms: '', claim_organic: false,
  organic_control_code: '', claim_dop: false, nutrition_basis: '', nutrition: {}, nutrition_exempt_reason: '', template: null,
  warnings: [{ code: 'nutrition_missing', severity: 'warning' }], prices: [{ price_non_member: '9.00' }],
}
const TEMPLATE = { id: 2, code: 'STD', name: 'Standard', version: 1, is_active: true, page: 'a4', width_mm: '70.0', height_mm: '50.0', margin_mm: '3.0',
  fields: {}, supersedes_id: null, columns: 2, rows: 5, printed: false }
const LOT = {
  id: 11, lot_code: 'L26-0012', mill_lot: true, customer: null, operation: 'L', performed_on: '2026-11-20', category: 'evo', best_before: '2028-05-20',
  cold_extraction: true, first_cold_pressing: false, reversed_at: null, lines: [{ format: FORMAT, units: 120, available_units: 110 }],
  stock: [{ format: FORMAT, produced_units: 120, available_units: 110, quarantine_units: 2 }],
}
const PREVIEW = {
  content: { mode: 'full', lot_code: 'L26-0012', panels: {
    front: [{ field: 'denomination', lines: ['Olio extra vergine di oliva'], size_pt: '8.0', bold: false },
      { field: 'claims', lines: ['Estratto a freddo'], size_pt: '7.0', bold: false }],
    back: [{ field: 'best_before', lines: ['Campagna di raccolta 2026/2027', 'Da consumarsi preferibilmente entro il 20/05/2028'], size_pt: '7.0', bold: false }],
  } },
  warnings: [{ code: 'label_text_unverified', severity: 'warning', texts: ['category_text', 'origin_text'] }],
  counts: { units: 120, spare: 0, labels: 120, grid: [2, 5] },
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('labels helpers', () => {
  it('check the EAN, the counts and the bodies as the server does', () => {
    expect(eanValid('8001234567897')).toBe(true)
    expect(eanValid('8001234567891')).toBe(false)
    expect(eanValid('')).toBe(true)
    expect(parseCount('', { optional: true })).toBeUndefined()
    expect(parseCount('0', { zero: true })).toBe(0)
    expect(parseCount('0')).toBeNull()
    expect(parseCount('12')).toBe(12)
    expect(sizeValue('6,5')).toBe('6.5')
    expect(sizeValue('2')).toBeNull()
  })

  it('translate the codes of the refusals and the warnings with their fields', () => {
    const t = i18n.getFixedT('it')
    const refused = new ApiError('x', 409, { code: 'label_data_missing', fields: ['category_text', 'origin_text'] })
    expect(labelsErrorText(t, refused, 'labels.prints.failed')).toBe("Mancano dati obbligatori dell'etichetta: Testo della categoria, Testo dell'origine.")
    expect(labelsWarningText(t, { code: 'tmc_long', months: 30, warning_months: 24 })).toBe('TMC a 30 mesi, oltre i 24 delle regole.')
    expect(labelsWarningText(t, { code: 'something_new' })).toBe('Avviso (something_new)')
    expect(labelsErrorText(t, new ApiError('x', 409, { code: 'lot_has_prints', run_id: 11, lot_code: 'L26-0012' }), 'labels.prints.tmc_failed'))
      .toBe('Il lotto L26-0012 ha già etichette stampate: la TMC non cambia più.')
    expect(labelsErrorText(i18n.getFixedT('en'), new ApiError('x', 409, { code: 'category_unclassified_sale', lot_code: 'L26-0012' }), 'labels.stock.movement_failed'))
      .toBe('Lot L26-0012 is awaiting classification: it is not sold, given away or sent to a company shop.')
    // a gift, a sale or a transfer to the company shop of a lot reclassified lampante after its bottling
    expect(labelsErrorText(t, new ApiError('x', 409, { code: 'category_lampante_sale', run_id: 11, lot_code: 'L26-0012', category: 'lampante' }), 'labels.stock.movement_failed'))
      .toBe('Il lotto L26-0012 è olio lampante: non si vende, non si regala e non va al punto vendita.')
  })
})

describe('labels API and slots', () => {
  it('lists the slots and reads and saves the policy section through lib/api.js', async () => {
    expect(index.LabelsPolicyPanel).toBe(LabelsPolicyPanel)
    expect([index.POLICY_SECTION, index.POLICY_PATH]).toEqual(['labels', '/admin-policy/labels/'])
    const { fetchMock, writes } = server([[/^PATCH \/admin-policy\/labels\/$/, POLICY], ['/admin-policy/labels/', POLICY]])
    await expect(api.loadPolicy()).resolves.toEqual(POLICY)
    await api.savePolicy({ tmc_default_months: 20 })
    expect(writes).toEqual([expect.objectContaining({ method: 'PATCH', path: '/admin-policy/labels/', body: { tmc_default_months: 20 } })])
    expect(fetchMock.mock.calls[0][1].credentials).toBe('include')
  })

  // the label PDF is rendered from the print's snapshot and served inline: it opens in a tab only
  // through lib/print.js openPdf, which opens a Blob typed application/pdf and downloads anything else
  it('opens the PDF of a print in a tab, and would download anything that is not a PDF', async () => {
    const { createObjectURL, revokeObjectURL } = URL
    const open = vi.spyOn(window, 'open').mockReturnValue({ opener: window })
    const saved = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function recordClick() { saved.push(this.download) })
    URL.createObjectURL = vi.fn(() => 'blob:http://web-ui/labels')
    URL.revokeObjectURL = vi.fn()
    try {
      let type = 'application/pdf'
      const writes = []
      vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
        writes.push(`${init.method} ${String(url).replace(/^.*\/api\/v1/, '')}`)
        return { ok: true, status: 200, headers: new Headers({ 'Content-Type': type }), json: async () => null, blob: async () => new Blob(['%PDF-1.7'], { type }) }
      }))
      await api.printLabels({ id: 12, lot_code: 'L/2026/7' })
      expect(writes).toEqual(['POST /labels/prints/12/pdf/'])
      expect(open).toHaveBeenCalledWith('blob:http://web-ui/labels', '_blank')
      expect(saved).toEqual([])
      type = 'text/html'
      expect(await api.printLabels({ id: 12, lot_code: 'L/2026/7' })).toBeNull()
      expect(open).toHaveBeenCalledTimes(1)
      expect(saved).toEqual(['etichette-L-2026-7-12.pdf'])
    } finally {
      open.mockRestore()
      click.mockRestore()
      URL.createObjectURL = createObjectURL
      URL.revokeObjectURL = revokeObjectURL
    }
  })
})

describe('LabelsPolicyPanel', () => {
  it('saves only the changed fields for an administrator', async () => {
    const { writes } = server([[/^PATCH \/admin-policy\/labels\/$/, { ...POLICY, tmc_default_months: 20, updated_by_username: 'admin' }], ['/admin-policy/labels/', POLICY]])
    const onSaved = vi.fn()
    wrap(<LabelsPolicyPanel user={admin} onSaved={onSaved} />)
    const months = await screen.findByTestId('policy-labels-tmc_default_months')
    expect(months).toHaveValue(18)
    expect(screen.getByTestId('policy-labels-save')).toBeDisabled()
    fireEvent.change(months, { target: { value: '30' } })  // after the warning (24): refused here
    expect(screen.getByTestId('policy-labels-save')).toBeDisabled()
    fireEvent.change(months, { target: { value: '20' } })
    fireEvent.click(screen.getByTestId('policy-labels-save'))
    await screen.findByTestId('policy-labels-saved')
    expect(writes).toEqual([expect.objectContaining({ body: { tmc_default_months: 20 } })])
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('is read only for the office and absent for the viewer', async () => {
    server([['/admin-policy/labels/', POLICY]])
    const { unmount } = wrap(<LabelsPolicyPanel user={office} onSaved={vi.fn()} />)
    await screen.findByTestId('policy-labels-read-only')
    expect(screen.queryByTestId('policy-labels-save')).toBeNull()
    expect(screen.getByTestId('policy-labels-third_party_label_mode')).toBeDisabled()
    unmount()
    const { container } = wrap(<LabelsPolicyPanel user={{ role: 'viewer' }} onSaved={vi.fn()} />)
    expect(container.querySelector('[data-test-subj^="policy-labels"]')).toBeNull()
  })
})

describe('ProductsPage', () => {
  it('opens on the articles and switches tab by ?tab=', async () => {
    server([['/labels/articles/', page([ARTICLE])], ['/packaging-formats/', page([FORMAT])], ['/labels/templates/', [TEMPLATE]]])
    wrap(<ProductsPage user={office} />)
    expect(screen.getByTestId('products-tab-articles')).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByTestId('article-row-EVO075')).toHaveTextContent('Olio del Frantoio')
    expect(screen.getByTestId('article-warnings-EVO075')).toHaveTextContent('Dichiarazione nutrizionale assente.')
  })
})

describe('ArticlesTab', () => {
  it('creates an article with its claims and nutrition values', async () => {
    const { writes } = server([[/^POST \/labels\/articles\/$/, [{ ...ARTICLE, id: 5, code: 'EVO100' }, 201]], ['/labels/articles/', page([ARTICLE])],
      ['/packaging-formats/', page([FORMAT])], ['/labels/templates/', [TEMPLATE]]])
    wrap(<ArticlesTab user={office} />)
    await screen.findByTestId('article-row-EVO075')
    fireEvent.click(screen.getByTestId('article-new'))
    const flyout = await screen.findByTestId('article-flyout')
    fireEvent.change(within(flyout).getByTestId('article-code'), { target: { value: 'evo100' } })
    fireEvent.change(within(flyout).getByTestId('article-name'), { target: { value: 'Olio 1 L' } })
    fireEvent.change(within(flyout).getByTestId('article-ean'), { target: { value: '8001234567891' } })
    expect(within(flyout).getByTestId('article-save')).toBeDisabled()  // a wrong check digit
    fireEvent.change(within(flyout).getByTestId('article-ean'), { target: { value: '8001234567897' } })
    fireEvent.click(within(flyout).getByTestId('article-claim_cold'))
    fireEvent.change(within(flyout).getByTestId('article-nutrition_basis'), { target: { value: 'generally_accepted' } })
    fireEvent.change(within(flyout).getByTestId('article-nutrition-energy_kj'), { target: { value: '3404' } })
    fireEvent.click(within(flyout).getByTestId('article-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toMatchObject({ code: 'EVO100', name: 'Olio 1 L', format_id: 7, ean: '8001234567897', claim_cold: true, claim_dop: false,
      nutrition_basis: 'generally_accepted', nutrition: { energy_kj: '3404' }, template_id: null })
    await waitFor(() => expect(shownToasts()).toContainEqual({ color: 'green', text: 'Articolo EVO100 salvato.' }))
  })

  it('shows the articles read only to whom may not write', async () => {
    server([['/labels/articles/', page([ARTICLE])], ['/packaging-formats/', page([FORMAT])], ['/labels/templates/', [TEMPLATE]]])
    wrap(<ArticlesTab user={{ id: 9, role: 'viewer' }} />)
    await screen.findByTestId('article-row-EVO075')
    expect(screen.queryByTestId('article-new')).toBeNull()
    expect(screen.queryByTestId('article-edit')).toBeNull()
  })
})

describe('TextsTab', () => {
  const TEXT = { id: 1, kind: 'category', category: 'evo', text: 'Olio extra vergine di oliva', source: '', verified: false, is_active: true }

  it('marks the unverified texts and lets an administrator confirm them', async () => {
    const { writes } = server([[/^PATCH \/labels\/category-texts\/1\/$/, { ...TEXT, verified: true }], ['/labels/category-texts/', [TEXT]],
      ['/labels/origin-texts/', []], ['/labels/templates/', [TEMPLATE]], ['/labels/legibility/', { min_body_pt: '6.22', threshold_mm: '1.20', x_height_em: '0.5469' }]])
    wrap(<TextsTab user={admin} />)
    const badge = await screen.findByTestId('label-text-verified-category-evo')
    expect(badge).toHaveTextContent('Da verificare')
    fireEvent.click(within(screen.getByTestId('label-text-row-category-evo')).getByTestId('label-text-verify'))
    await waitFor(() => expect(writes).toEqual([expect.objectContaining({ method: 'PATCH', body: { verified: true } })]))
  })

  it('never offers the confirmation to the office, and warns of a body below the minimum in a template', async () => {
    server([['/labels/category-texts/', [TEXT]], ['/labels/origin-texts/', []], ['/labels/templates/', [TEMPLATE]],
      ['/labels/legibility/', { min_body_pt: '6.22', threshold_mm: '1.20', x_height_em: '0.5469' }]])
    wrap(<TextsTab user={office} />)
    await screen.findByTestId('label-text-row-category-evo')
    expect(screen.queryByTestId('label-text-verify')).toBeNull()
    fireEvent.click(screen.getByTestId('label-template-new'))
    const flyout = await screen.findByTestId('label-template-flyout')
    expect(within(flyout).getByTestId('label-template-field-denomination-panel')).toBeDisabled()  // always on the front
    fireEvent.change(within(flyout).getByTestId('label-template-field-origin-size'), { target: { value: '6.0' } })
    expect(within(flyout).getByTestId('label-template-below-origin')).toBeInTheDocument()
  })
})

describe('StockTab', () => {
  it('shows the stock of the lots of the mill with the returns in quarantine', async () => {
    server([['/finished-goods/lots/', page([LOT])], ['/finished-goods/movements/', page([])]])
    wrap(<StockTab user={office} />)
    expect(await screen.findByTestId('fg-lot-stock-L26-0012-BOT075')).toHaveTextContent('110 di 120 BOT075 · 2 in quarantena')
  })

  it('records a gift of a lot', async () => {
    const { writes } = server([[/^POST \/finished-goods\/movements\/$/, [{ movement: { id: 3 }, warnings: [] }, 201]],
      ['/finished-goods/lots/', page([LOT])], ['/finished-goods/movements/', page([])], ['/storage-tanks/', page([])]])
    wrap(<StockTab user={office} />)
    fireEvent.click(within(await screen.findByTestId('fg-lot-row-L26-0012')).getByTestId('fg-lot-move'))
    const flyout = await screen.findByTestId('fg-movement-flyout')
    fireEvent.change(within(flyout).getByTestId('fg-movement-units'), { target: { value: '10' } })
    fireEvent.click(within(flyout).getByTestId('fg-movement-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ run_id: 11, format_id: 7, kind: 'gift', units: 10, reason: '' })
    expect(String(writes[0].headers['Idempotency-Key'] ?? '')).toHaveLength(36)
  })
})

describe('PrintsTab', () => {
  it('previews a label with its warnings before printing it', async () => {
    const { writes } = server([[/^POST \/labels\/preview\/$/, PREVIEW], ['/labels/prints/', page([])], ['/bottling/lots/', page([LOT])],
      ['/labels/articles/', page([ARTICLE])], ['/labels/templates/', [TEMPLATE]]])
    wrap(<PrintsTab user={office} />)
    fireEvent.click(await screen.findByTestId('label-print-new'))
    const flyout = await screen.findByTestId('label-print-flyout')
    await waitFor(() => expect(within(flyout).getByTestId('label-print-lot').querySelectorAll('option').length).toBeGreaterThan(0))
    fireEvent.change(within(flyout).getByTestId('label-print-lot'), { target: { value: '11' } })
    fireEvent.change(within(flyout).getByTestId('label-print-article'), { target: { value: '4' } })
    fireEvent.change(within(flyout).getByTestId('label-print-template'), { target: { value: '2' } })
    expect(within(flyout).getByTestId('label-print-save')).toBeDisabled()  // the preview first
    fireEvent.click(within(flyout).getByTestId('label-print-preview'))
    expect(await within(flyout).findByTestId('label-print-warnings-label_text_unverified')).toHaveTextContent('Testi da verificare: Testo della categoria')
    expect(within(flyout).getByTestId('label-preview-claims')).toHaveTextContent('Estratto a freddo')
    expect(writes[0]).toMatchObject({ path: '/labels/preview/', body: { run_id: 11, article_id: 4, template_id: 2, spare: 0, best_before_style: 'day' } })
    expect(within(flyout).getByTestId('label-print-save')).not.toBeDisabled()
  })

  it('draws the composed panels', () => {
    wrap(<LabelPreview content={PREVIEW.content} />)
    expect(screen.getByTestId('label-preview-front')).toHaveTextContent('Olio extra vergine di oliva')
    expect(screen.getByTestId('label-preview-back')).toHaveTextContent('Campagna di raccolta 2026/2027')
  })
})

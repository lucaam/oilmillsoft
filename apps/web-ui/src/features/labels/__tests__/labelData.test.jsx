import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from '../../../i18n'
import { ApiError } from '../../../lib/api'
import { renderUi } from '../../../test/renderUi'
import { ConnectivityProvider } from '../../../offline/ConnectivityProvider'
import { resetNetworkForTests } from '../../../offline/network'
import ArticlesTab from '../ArticlesTab'
import LabelsPolicyPanel from '../LabelsPolicyPanel'
import PrintsTab, { LabelPreview } from '../PrintsTab'
import StockTab from '../StockTab'
import { labelsErrorText, labelsWarningText } from '../labelsModel'

// The EU organic logo of an article, the maximum values at the TMC of a lot, the height of the
// quantity's figures in the policy, the return of a wholesale customer with its DDT and the
// confirmation of an emptying that mixes.
const office = { id: 3, role: 'office' }
const admin = { id: 1, role: 'admin' }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const page = (results) => ({ count: results.length, next: null, previous: null, results })
const wrap = (node) => renderUi(node, { route: '/products' })

// a mocked API: a FormData body is recorded as it is, a JSON one parsed
function server(routes) {
  const writes = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method !== 'GET') {
      const body = init.body instanceof FormData ? init.body : (init.body ? JSON.parse(init.body) : null)
      writes.push({ method, path, body })
    }
    for (const [pattern, answer] of routes) {
      if (typeof pattern === 'string' ? path.startsWith(pattern) && method === 'GET' : pattern.test(`${method} ${path}`)) {
        const value = typeof answer === 'function' ? answer({ method, path, init }) : answer
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  }))
  return { writes }
}

const FORMAT = { id: 7, code: 'BOT075', name: 'Bottiglia 0,75 L', kind: 'bottle', capacity_liters: '0.750', for_catering: false, is_active: true }
const ARTICLE = {
  id: 4, code: 'EVO075', name: 'Olio del Frantoio', category: 'evo', format: FORMAT, is_active: true, brand: '', ean: '',
  storage_text: 'Conservare al fresco', fbo_mode: 'mill', claim_cold: false, claim_vintage: false, claim_acidity: false, organoleptic_terms: '',
  claim_organic: true, organic_control_code: 'IT-BIO-009', organic_logo: null, claim_dop: false, nutrition_basis: '', nutrition: {},
  nutrition_exempt_reason: '', template: null, warnings: [{ code: 'organic_logo_missing', severity: 'warning' }], prices: [],
}
const TEMPLATE = { id: 2, code: 'STD', name: 'Standard', version: 1, is_active: true, page: 'a4', width_mm: '70.0', height_mm: '50.0', margin_mm: '3.0',
  fields: {}, supersedes_id: null, columns: 2, rows: 5, printed: false }
const LOT = {
  id: 11, lot_code: 'L26-0012', mill_lot: true, customer: null, operation: 'L', performed_on: '2026-11-20', category: 'evo', best_before: '2028-05-20',
  cold_extraction: false, first_cold_pressing: false, reversed_at: null, lines: [{ format: FORMAT, units: 120, available_units: 110 }],
  stock: [{ format: FORMAT, produced_units: 120, available_units: 110, quarantine_units: 0 }],
}
const LABEL_DATA = { run_id: 11, lot_code: 'L26-0012', best_before: '2028-05-20', best_before_editable: true, tmc_max_acidity: null, tmc_max_peroxides: '12.0', tmc_max_waxes: null, tmc_max_k232: null,
  tmc_max_k270: null, analysis: { id: 5, report_number: 'RP-1', report_date: '2026-11-20', free_acidity: '0.25', peroxide_value: '7.5', waxes: '90',
    k232: '1.85', k_ext: '0.12' } }

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the texts of the label data', () => {
  it('names the new fields and warnings', () => {
    const t = i18n.getFixedT('it')
    const refused = new ApiError('x', 409, { code: 'label_data_missing', fields: ['storage', 'organic_logo', 'tmc_max_acidity'] })
    expect(labelsErrorText(t, refused, 'labels.prints.failed'))
      .toBe("Mancano dati obbligatori dell'etichetta: Condizioni di conservazione, Logo biologico UE, Acidità massima alla TMC.")
    expect(labelsWarningText(t, { code: 'quantity_digits_below_minimum', size_pt: '9.0', digit_height_mm: '2.30', min_digit_mm: '4.00' }))
      .toBe('Le cifre della quantità a 9.0 pt sono alte 2.30 mm, sotto i 4.00 mm delle regole.')
    expect(labelsWarningText(t, { code: 'fbo_plant_address_missing' })).toContain("indirizzo dello stabilimento")
    const en = i18n.getFixedT('en')
    expect(labelsWarningText(en, { code: 'storage_missing' })).toBe('The storage conditions are missing: the print is refused.')
  })
})

describe('ArticlesTab: the EU organic logo', () => {
  it('uploads the logo of a saved article as a file', async () => {
    const saved = { ...ARTICLE, organic_logo: { id: 9, content_type: 'image/png', size_bytes: 2048 }, warnings: [] }
    const { writes } = server([[/^POST \/labels\/articles\/4\/organic-logo\/$/, [saved, 201]], ['/labels/articles/', page([ARTICLE])],
      ['/packaging-formats/', page([FORMAT])], ['/labels/templates/', [TEMPLATE]]])
    wrap(<ArticlesTab user={office} />)
    fireEvent.click(within(await screen.findByTestId('article-row-EVO075')).getByTestId('article-edit'))
    const flyout = await screen.findByTestId('article-flyout')
    expect(within(flyout).getByTestId('article-organic_logo-current')).toHaveTextContent('Nessun logo caricato')
    expect(within(flyout).getByTestId('article-organic_logo-upload')).toBeDisabled()
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'logo-bio.png', { type: 'image/png' })
    fireEvent.change(within(flyout).getByTestId('article-organic_logo'), { target: { files: [file] } })
    fireEvent.click(within(flyout).getByTestId('article-organic_logo-upload'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].path).toBe('/labels/articles/4/organic-logo/')
    expect(writes[0].body.get('file').name).toBe('logo-bio.png')
    expect(await within(flyout).findByText('Logo caricato (2 KB).')).toBeInTheDocument()
  })

  it('asks to save a new article before its logo', async () => {
    server([['/labels/articles/', page([])], ['/packaging-formats/', page([FORMAT])], ['/labels/templates/', [TEMPLATE]]])
    wrap(<ArticlesTab user={office} />)
    fireEvent.click(await screen.findByTestId('article-new'))
    const flyout = await screen.findByTestId('article-flyout')
    fireEvent.click(within(flyout).getByTestId('article-claim_organic'))
    expect(within(flyout).queryByTestId('article-organic_logo')).toBeNull()
    expect(flyout).toHaveTextContent("Salva l'articolo, poi carica il logo.")
  })
})

describe('PrintsTab: the maximum values at the TMC', () => {
  it('edits the lot data next to its analysis for an article that declares the acidity', async () => {
    const acid = { ...ARTICLE, claim_organic: false, claim_acidity: true }
    const { writes } = server([[/^PATCH \/labels\/lots\/11\/label-data\/$/, { ...LABEL_DATA, tmc_max_acidity: '0.40' }],
      ['/labels/lots/11/label-data/', LABEL_DATA], ['/labels/prints/', page([])], ['/bottling/lots/', page([LOT])],
      ['/labels/articles/', page([acid])], ['/labels/templates/', [TEMPLATE]]])
    wrap(<PrintsTab user={office} />)
    fireEvent.click(await screen.findByTestId('label-print-new'))
    const flyout = await screen.findByTestId('label-print-flyout')
    await waitFor(() => expect(within(flyout).getByTestId('label-print-lot').querySelectorAll('option').length).toBeGreaterThan(0))
    fireEvent.change(within(flyout).getByTestId('label-print-lot'), { target: { value: '11' } })
    const panel = await within(flyout).findByTestId('label-lot-tmc')
    expect(within(panel).queryByTestId('label-lot-tmc-tmc_max_acidity')).toBeNull()  // only for an article that declares the acidity
    fireEvent.change(within(flyout).getByTestId('label-print-article'), { target: { value: '4' } })
    expect(await within(panel).findByText('Analisi: 0.25')).toBeInTheDocument()
    expect(within(panel).getByTestId('label-lot-tmc-tmc_max_peroxides')).toHaveValue('12,0')
    expect(within(panel).getByTestId('label-lot-tmc-save')).toBeDisabled()  // nothing changed
    fireEvent.change(within(panel).getByTestId('label-lot-tmc-tmc_max_acidity'), { target: { value: '0.40' } })
    fireEvent.click(within(panel).getByTestId('label-lot-tmc-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'PATCH', path: '/labels/lots/11/label-data/', body: { tmc_max_acidity: '0.40' } })
  })

  const openLot = async () => {
    fireEvent.click(await screen.findByTestId('label-print-new'))
    const flyout = await screen.findByTestId('label-print-flyout')
    await waitFor(() => expect(within(flyout).getByTestId('label-print-lot').querySelectorAll('option').length).toBeGreaterThan(0))
    fireEvent.change(within(flyout).getByTestId('label-print-lot'), { target: { value: '11' } })
    return within(flyout).findByTestId('label-lot-tmc')
  }

  it('sets the TMC of a lot bottled without it, for any article', async () => {
    const { writes } = server([[/^PATCH \/labels\/lots\/11\/label-data\/$/, { ...LABEL_DATA, best_before: '2028-06-30' }],
      ['/labels/lots/11/label-data/', { ...LABEL_DATA, best_before: null }], ['/labels/prints/', page([])], ['/bottling/lots/', page([LOT])],
      ['/labels/articles/', page([ARTICLE])], ['/labels/templates/', [TEMPLATE]]])
    wrap(<PrintsTab user={office} />)
    const panel = await openLot()
    const field = await within(panel).findByTestId('label-lot-best_before')
    expect(field).toHaveValue('')
    expect(within(panel).getByTestId('label-lot-tmc-save')).toBeDisabled()
    fireEvent.change(field, { target: { value: '2028-06-30' } })
    fireEvent.click(within(panel).getByTestId('label-lot-tmc-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'PATCH', path: '/labels/lots/11/label-data/', body: { best_before: '2028-06-30' } })
    await waitFor(() => expect(within(panel).getByTestId('label-lot-tmc-save')).toBeDisabled())
  })

  it("names the lot's TMC and the way the label prints it apart", async () => {
    server([['/labels/lots/11/label-data/', LABEL_DATA], ['/labels/prints/', page([])], ['/bottling/lots/', page([LOT])],
      ['/labels/articles/', page([ARTICLE])], ['/labels/templates/', [TEMPLATE]]])
    wrap(<PrintsTab user={office} />)
    await openLot()
    const flyout = screen.getByTestId('label-print-flyout')
    expect(await within(flyout).findByLabelText('TMC del lotto')).toBe(within(flyout).getByTestId('label-lot-best_before'))
    expect(within(flyout).getByLabelText('Formato della TMC')).toBe(within(flyout).getByTestId('label-print-style'))
    expect(within(flyout).queryByLabelText('TMC')).toBeNull()
    // the format has a row of its own: next to the counts its option «entro il gg/mm/aaaa» was cut off
    const grid = within(flyout).getByTestId('label-print-units').closest('.mantine-SimpleGrid-root')
    expect(grid).toContainElement(within(flyout).getByTestId('label-print-spare'))
    expect(grid).not.toContainElement(within(flyout).getByTestId('label-print-style'))
  })

  it('shows under the TMC the refusal of a lot already printed', async () => {
    server([[/^PATCH \/labels\/lots\/11\/label-data\/$/, [{ code: 'lot_has_prints', detail: 'x', run_id: 11, lot_code: 'L26-0012' }, 409]],
      ['/labels/lots/11/label-data/', LABEL_DATA], ['/labels/prints/', page([])], ['/bottling/lots/', page([LOT])],
      ['/labels/articles/', page([ARTICLE])], ['/labels/templates/', [TEMPLATE]]])
    wrap(<PrintsTab user={office} />)
    const panel = await openLot()
    const field = await within(panel).findByTestId('label-lot-best_before')
    expect(field).toHaveValue('2028-05-20')
    fireEvent.change(field, { target: { value: '2028-09-30' } })
    fireEvent.click(within(panel).getByTestId('label-lot-tmc-save'))
    const refusal = 'Il lotto L26-0012 ha già etichette stampate: la TMC non cambia più.'
    expect(await within(panel).findByText(refusal)).toBeInTheDocument()
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(within(panel).queryByTestId('label-lot-tmc-error')).toBeNull()
  })

  it('keeps the TMC of a lot already printed read only, saying why, and never sends it', async () => {
    const { writes } = server([
      ['/labels/lots/11/label-data/', { ...LABEL_DATA, best_before_editable: false }], ['/labels/prints/', page([])], ['/bottling/lots/', page([LOT])],
      ['/labels/articles/', page([ARTICLE])], ['/labels/templates/', [TEMPLATE]]])
    wrap(<PrintsTab user={office} />)
    const panel = await openLot()
    const field = await within(panel).findByTestId('label-lot-best_before')
    expect(field).toHaveAttribute('readonly')
    expect(field).toHaveAccessibleDescription('Stampata con le prime etichette del lotto: non cambia più.')
    fireEvent.change(field, { target: { value: '2028-09-30' } })
    expect(within(panel).getByTestId('label-lot-tmc-save')).toBeDisabled()
    fireEvent.click(within(panel).getByTestId('label-lot-tmc-save'))
    expect(writes).toEqual([])
  })

  it('shows the organic logo of a block in the preview', () => {
    wrap(<LabelPreview content={{ panels: { front: [{ field: 'organic', lines: ['IT-BIO-009', 'Agricoltura Italia'], size_pt: '7.0', bold: false,
      image: { file_id: 9, sha256: 'x', height_mm: '9.0' } }], back: [] } }} />)
    expect(screen.getByTestId('label-preview-organic-image')).toBeInTheDocument()
    expect(screen.getByTestId('label-preview-organic')).toHaveTextContent('Agricoltura Italia')
  })
})

describe('LabelsPolicyPanel: the height of the quantity', () => {
  const POLICY = { tmc_default_months: 18, tmc_warning_months: 24, third_party_label_mode: 'lot_only', label_quantity_min_digit_mm: null,
    updated_at: null, updated_by_username: null }

  it('saves the threshold, refuses a value out of range and clears it', async () => {
    const { writes } = server([[/^PATCH \/admin-policy\/labels\/$/, ({ init }) => ({ ...POLICY, ...JSON.parse(init.body) })],
      ['/admin-policy/labels/', POLICY]])
    wrap(<LabelsPolicyPanel user={admin} />)
    const field = await screen.findByTestId('policy-labels-label_quantity_min_digit_mm')
    fireEvent.change(field, { target: { value: '0.2' } })
    expect(screen.getByTestId('policy-labels-save')).toBeDisabled()
    fireEvent.change(field, { target: { value: '4' } })
    fireEvent.click(screen.getByTestId('policy-labels-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ label_quantity_min_digit_mm: '4.00' })
  })
})

// the footer's confirmation once armed: it ignores a click for a moment after it appears
async function clickArmed(button) {
  await waitFor(() => expect(button).toBeEnabled())
  fireEvent.click(button)
}

describe('StockTab: returns and emptyings', () => {
  // jsdom scrolls nothing: the warning brought into view is recorded here
  let scrolled
  beforeEach(() => {
    scrolled = []
    Element.prototype.scrollIntoView = function scrollIntoView() { scrolled.push(this) }
  })
  afterEach(() => {
    delete Element.prototype.scrollIntoView
  })

  it('asks a customer for a DDT of a return, and confirms an emptying that mixes', async () => {
    let calls = 0
    const { writes } = server([
      [/^POST \/finished-goods\/movements\/$/, () => {
        calls += 1
        return calls === 1 ? [{ code: 'tank_mixed_origin', detail: 'Botte con olio di altra provenienza' }, 409] : [{ movement: { id: 3 }, warnings: [] }, 201]
      }],
      ['/finished-goods/lots/', page([LOT])], ['/finished-goods/movements/', page([])],
      ['/storage-tanks/', page([{ id: 5, code: 'P3', name: 'Botte P3', sian_code: 'P3', retired_at: null, capacity_liters: '1000.00' }])],
    ])
    wrap(<StockTab user={office} />)
    fireEvent.click(within(await screen.findByTestId('fg-lot-row-L26-0012')).getByTestId('fg-lot-move'))
    const flyout = await screen.findByTestId('fg-movement-flyout')
    fireEvent.change(within(flyout).getByTestId('fg-movement-kind'), { target: { value: 'return' } })
    fireEvent.change(within(flyout).getByTestId('fg-movement-units'), { target: { value: '2' } })
    fireEvent.change(within(flyout).getByTestId('fg-movement-reason'), { target: { value: 'Reso del cliente per tappo' } })
    fireEvent.change(within(flyout).getByTestId('fg-movement-document_number'), { target: { value: 'DDT 45' } })
    expect(within(flyout).getByTestId('fg-movement-save')).toBeDisabled()  // a DDT names its customer
    expect(flyout).toHaveTextContent("Indica il cliente che ha emesso il DDT.")
    fireEvent.change(within(flyout).getByTestId('fg-movement-document_number'), { target: { value: '' } })
    fireEvent.change(within(flyout).getByTestId('fg-movement-kind'), { target: { value: 'emptying' } })
    await waitFor(() => expect(within(flyout).getByTestId('fg-movement-tank').querySelectorAll('option').length).toBeGreaterThan(0))
    fireEvent.change(within(flyout).getByTestId('fg-movement-tank'), { target: { value: '5' } })
    fireEvent.click(within(flyout).getByTestId('fg-movement-save'))
    expect(await within(flyout).findByTestId('fg-movement-mix')).toBeInTheDocument()
    await clickArmed(within(flyout).getByTestId('fg-movement-confirm-mix'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[0].body.acknowledge).toBeUndefined()
    expect(writes[1].body).toMatchObject({ kind: 'emptying', tank_id: 5, units: 2, acknowledge: ['tank_mixed_origin'] })
  })

  // an emptying into tank P3 answered by `answers`, one per write, then 201
  const emptying = async (answers) => {
    const { writes } = server([
      [/^POST \/finished-goods\/movements\/$/, () => answers.shift() ?? [{ movement: { id: 3 }, warnings: [] }, 201]],
      ['/finished-goods/lots/', page([LOT])], ['/finished-goods/movements/', page([])],
      ['/storage-tanks/', page([{ id: 5, code: 'P3', name: 'Botte P3', sian_code: 'P3', retired_at: null, capacity_liters: '1000.00' },
        { id: 6, code: 'P4', name: 'Botte P4', sian_code: 'P4', retired_at: null, capacity_liters: '1000.00' }])],
    ])
    wrap(<StockTab user={office} />)
    fireEvent.click(within(await screen.findByTestId('fg-lot-row-L26-0012')).getByTestId('fg-lot-move'))
    const flyout = await screen.findByTestId('fg-movement-flyout')
    fireEvent.change(within(flyout).getByTestId('fg-movement-kind'), { target: { value: 'emptying' } })
    fireEvent.change(within(flyout).getByTestId('fg-movement-units'), { target: { value: '2' } })
    fireEvent.change(within(flyout).getByTestId('fg-movement-reason'), { target: { value: 'Lotto da riconfezionare' } })
    await waitFor(() => expect(within(flyout).getByTestId('fg-movement-tank').querySelectorAll('option').length).toBeGreaterThan(0))
    fireEvent.change(within(flyout).getByTestId('fg-movement-tank'), { target: { value: '5' } })
    fireEvent.click(within(flyout).getByTestId('fg-movement-save'))
    return { flyout, writes }
  }
  const asked = (warnings, detail = 'Conferma gli avvisi per proseguire.') => [{ code: 'confirmation_required', detail, warnings }, 409]

  it('shows the warning an emptying must confirm with its text, and sends it acknowledged', async () => {
    const { flyout, writes } = await emptying([asked([{ code: 'tank_mixed_origin', severity: 'warning', tank_id: 5 }])])
    const shown = await within(flyout).findByTestId('fg-movement-mix')
    // what the confirmation does to the tank, said where it is confirmed
    expect(within(shown).getByTestId('fg-movement-mix-tank_mixed_origin'))
      .toHaveTextContent('La botte contiene olio di provenienza diversa (BIO, DOP/IGP): confermando, la botte perde il biologico o la DOP/IGP.')
    await clickArmed(within(flyout).getByTestId('fg-movement-confirm-mix'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1].body).toMatchObject({ kind: 'emptying', tank_id: 5, acknowledge: ['tank_mixed_origin'] })
    await waitFor(() => expect(screen.queryByTestId('fg-movement-flyout')).toBeNull())
  })

  it('with a confirmation asked, the footer\'s one button confirms the emptying: no «Registra» left to resend without it', async () => {
    const { flyout, writes } = await emptying([asked([{ code: 'emptying_category_mismatch', severity: 'warning', tank_id: 5 }])])
    const notice = await within(flyout).findByTestId('fg-movement-mix')
    expect(within(notice).queryByRole('button')).toBeNull()
    expect(within(flyout).queryByTestId('fg-movement-save')).toBeNull()
    expect(within(flyout).queryByRole('button', { name: 'Registra' })).toBeNull()
    const confirm = within(flyout).getByTestId('fg-movement-confirm-mix')
    expect(confirm).toHaveTextContent(/^Conferma lo svuotamento$/)
    await clickArmed(confirm)
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes.map((write) => write.body.acknowledge)).toEqual([undefined, ['emptying_category_mismatch']])
    await waitFor(() => expect(screen.queryByTestId('fg-movement-flyout')).toBeNull())
  })

  it('brings the warning to confirm into view and focuses it as it appears', async () => {
    const { flyout } = await emptying([asked([{ code: 'emptying_category_mismatch', severity: 'warning', tank_id: 5 }])])
    const notice = await within(flyout).findByRole('group', { name: 'Avvisi da confermare' })
    expect(notice).toBe(within(flyout).getByTestId('fg-movement-confirmation'))
    expect(notice).toContainElement(within(flyout).getByTestId('fg-movement-mix-emptying_category_mismatch'))
    expect(notice).toHaveFocus()
    expect(scrolled).toEqual([notice])
  })

  it('sends nothing on a second submit right after the question: neither Enter nor the second click of a double-click confirms', async () => {
    const { flyout, writes } = await emptying([asked([{ code: 'emptying_category_mismatch', severity: 'warning', tank_id: 5 }])])
    await within(flyout).findByTestId('fg-movement-mix')
    const confirm = within(flyout).getByTestId('fg-movement-confirm-mix')
    expect(confirm).toBeDisabled()
    fireEvent.click(confirm) // the second half of a double-click on «Registra», where the confirmation now is
    fireEvent.submit(within(flyout).getByTestId('fg-movement-units').closest('form')) // a second Enter, or its repeat
    // the only write after the question is the one the armed button sends, with the code
    await clickArmed(confirm)
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes.map((write) => write.body.acknowledge)).toEqual([undefined, ['emptying_category_mismatch']])
  })

  it('with a confirmation asked, Enter in a field shows the warning again and sends nothing', async () => {
    const { flyout, writes } = await emptying([asked([{ code: 'tank_mixed_origin', severity: 'warning', tank_id: 5 }])])
    const notice = await within(flyout).findByRole('group', { name: 'Avvisi da confermare' })
    const reason = within(flyout).getByTestId('fg-movement-reason')
    reason.focus()
    scrolled.length = 0
    fireEvent.submit(reason.closest('form'))
    expect(notice).toHaveFocus()
    expect(scrolled).toEqual([notice])
    await waitFor(() => expect(within(flyout).getByTestId('fg-movement-confirm-mix')).toBeEnabled())
    fireEvent.submit(reason.closest('form'))
    expect(writes).toHaveLength(1)
    expect(screen.getByTestId('fg-movement-flyout')).toBeInTheDocument()
  })

  // what a submit started now has done once its promises settled
  const settled = () => act(() => new Promise((resolve) => { setTimeout(resolve, 0) }))

  it('does nothing on Enter once offline: no request and no "not available offline" failure', async () => {
    const { writes } = server([
      [/^POST \/finished-goods\/movements\/$/, [{ movement: { id: 3 }, warnings: [] }, 201]],
      ['/finished-goods/lots/', page([LOT])], ['/finished-goods/movements/', page([])], ['/storage-tanks/', page([])],
    ])
    renderUi(<ConnectivityProvider user={admin}><StockTab user={admin} /></ConnectivityProvider>, { route: '/products' })
    fireEvent.click(within(await screen.findByTestId('fg-lot-row-L26-0012')).getByTestId('fg-lot-move'))
    const flyout = await screen.findByTestId('fg-movement-flyout')
    fireEvent.change(within(flyout).getByTestId('fg-movement-kind'), { target: { value: 'gift' } })
    fireEvent.change(within(flyout).getByTestId('fg-movement-units'), { target: { value: '2' } })
    act(() => resetNetworkForTests({ browserOnline: false }))
    await waitFor(() => expect(within(flyout).getByTestId('fg-movement-save')).toBeDisabled())
    fireEvent.submit(within(flyout).getByTestId('fg-movement-units').closest('form'))
    await settled()
    expect(within(flyout).queryByTestId('fg-movement-error')).toBeNull()
    expect(writes).toEqual([])
    act(() => resetNetworkForTests({ browserOnline: true }))
    await waitFor(() => expect(within(flyout).getByTestId('fg-movement-save')).toBeEnabled())
    fireEvent.submit(within(flyout).getByTestId('fg-movement-units').closest('form'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toMatchObject({ kind: 'gift', units: 2 })
  })

  it('does nothing on Enter in a new lot once offline: no request and no failure', async () => {
    const tank = { id: 5, code: 'T005', sian_code: 'S5', name: 'Botte del frantoio', retired_at: null, owners: [{ customer_id: null, customer_number: null, kg: '200.00', liters: '218.34' }] }
    const { writes } = server([
      [/^POST \/finished-goods\/lots\/$/, [{ lot_code: 'L26-0013', run: { ...LOT, id: 12 }, warnings: [] }, 201]],
      ['/finished-goods/lots/', page([])], ['/storage-tanks/', page([tank])], ['/packaging-formats/', page([FORMAT])],
      ['/admin-policy/bottling/', { default_origin_code: '2', origin_codes: ['1', '2', '3'] }], ['/labels/tmc-proposal/', { best_before: '2028-05-20', months: 18 }],
    ])
    renderUi(<ConnectivityProvider user={office}><StockTab user={office} /></ConnectivityProvider>, { route: '/products' })
    fireEvent.click(await screen.findByTestId('fg-lot-new'))
    const flyout = await screen.findByTestId('mill-lot-flyout')
    await waitFor(() => expect(within(flyout).getByTestId('mill-lot-tank').querySelectorAll('option').length).toBeGreaterThan(1))
    fireEvent.change(within(flyout).getByTestId('mill-lot-tank'), { target: { value: '5' } })
    fireEvent.change(within(flyout).getByTestId('mill-lot-kg'), { target: { value: '82,44' } })
    fireEvent.change(await within(flyout).findByTestId('mill-lot-units-BOT075'), { target: { value: '120' } })
    await waitFor(() => expect(within(flyout).getByTestId('mill-lot-save')).toBeEnabled())
    act(() => resetNetworkForTests({ browserOnline: false }))
    await waitFor(() => expect(within(flyout).getByTestId('mill-lot-save')).toBeDisabled())
    fireEvent.submit(within(flyout).getByTestId('mill-lot-kg').closest('form'))
    await settled()
    expect(within(flyout).queryByTestId('mill-lot-error')).toBeNull()
    act(() => resetNetworkForTests({ browserOnline: true }))
    await waitFor(() => expect(within(flyout).getByTestId('mill-lot-save')).toBeEnabled())
    // back online the lot is recorded once: the Enter given offline sent nothing
    fireEvent.submit(within(flyout).getByTestId('mill-lot-kg').closest('form'))
    await waitFor(() => expect(screen.queryByTestId('mill-lot-flyout')).toBeNull())
    expect(writes.filter((write) => write.path === '/finished-goods/lots/')).toHaveLength(1)
  })

  it('keeps the confirmation off while the form is not valid', async () => {
    const { flyout } = await emptying([asked([{ code: 'tank_mixed_origin', severity: 'warning', tank_id: 5 }])])
    const confirm = await within(flyout).findByTestId('fg-movement-confirm-mix')
    await waitFor(() => expect(confirm).toBeEnabled())
    fireEvent.change(within(flyout).getByTestId('fg-movement-units'), { target: { value: '' } })
    expect(confirm).toBeDisabled()
  })

  it('sends again every code confirmed so far: a second confirmation keeps the first', async () => {
    const { flyout, writes } = await emptying([
      [{ code: 'tank_mixed_origin', detail: 'La botte P3 contiene olio di altra provenienza.', tank_id: 5 }, 409],
      asked([{ code: 'emptying_category_mismatch', severity: 'warning', tank_id: 5 }], 'Il lotto lampante va in una botte di altra categoria.'),
    ])
    await clickArmed(await within(flyout).findByTestId('fg-movement-confirm-mix'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(await within(flyout).findByTestId('fg-movement-mix-emptying_category_mismatch'))
      .toHaveTextContent("La botte contiene olio di un'altra categoria: conferma lo svuotamento del lampante.")
    await clickArmed(within(flyout).getByTestId('fg-movement-confirm-mix'))
    await waitFor(() => expect(writes).toHaveLength(3))
    expect(writes.map((write) => write.body.acknowledge)).toEqual([undefined, ['tank_mixed_origin'], ['tank_mixed_origin', 'emptying_category_mismatch']])
    await waitFor(() => expect(screen.queryByTestId('fg-movement-flyout')).toBeNull())
  })

  // what the server asked for one tank (or kind) is never confirmed for another
  const forgets = async (other) => {
    const { flyout, writes } = await emptying([
      asked([{ code: 'emptying_category_mismatch', severity: 'warning', tank_id: 5 }], 'Il lotto lampante va in una botte di altra categoria.'),
      [{ code: 'tank_mixed_origin', detail: 'La botte contiene olio di altra provenienza.', tank_id: 6 }, 409],
    ])
    expect(await within(flyout).findByTestId('fg-movement-mix-emptying_category_mismatch')).toBeInTheDocument()
    other(flyout)
    expect(within(flyout).queryByTestId('fg-movement-mix')).toBeNull()
    expect(within(flyout).queryByTestId('fg-movement-confirm-mix')).toBeNull()
    fireEvent.click(within(flyout).getByTestId('fg-movement-save'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1].body.acknowledge).toBeUndefined()
    await clickArmed(await within(flyout).findByTestId('fg-movement-confirm-mix'))
    await waitFor(() => expect(writes).toHaveLength(3))
    return writes
  }

  it('forgets the confirmations asked for a tank once another tank is chosen', async () => {
    const writes = await forgets((flyout) => fireEvent.change(within(flyout).getByTestId('fg-movement-tank'), { target: { value: '6' } }))
    expect(writes.map((write) => [write.body.tank_id, write.body.acknowledge])).toEqual([[5, undefined], [6, undefined], [6, ['tank_mixed_origin']]])
  })

  it('forgets the confirmations asked once the kind changes', async () => {
    const writes = await forgets((flyout) => {
      fireEvent.change(within(flyout).getByTestId('fg-movement-kind'), { target: { value: 'shop_transfer' } })
      fireEvent.change(within(flyout).getByTestId('fg-movement-kind'), { target: { value: 'emptying' } })
    })
    expect(writes.map((write) => [write.body.tank_id, write.body.acknowledge])).toEqual([[5, undefined], [5, undefined], [5, ['tank_mixed_origin']]])
  })

  it('never shows a translation key for a code it does not know: it reads as the server said it', async () => {
    const { flyout } = await emptying([asked([{ code: 'tank_check_pending', severity: 'warning' }], 'La botte attende un controllo.')])
    const row = await within(flyout).findByTestId('fg-movement-mix-tank_check_pending')
    expect(row).toHaveTextContent('La botte attende un controllo.')
    expect(flyout).not.toHaveTextContent(/stock\.warnings|labels\.|tank_check_pending/)
  })
})

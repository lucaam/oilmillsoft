import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { notifications } from '@mantine/notifications'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'

vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: () => {} }),
}))

import { millToday } from '../../../lib/format'
import AnalysesTab from '../AnalysesTab'
import LinesTab from '../LinesTab'
import MillingsTab from '../MillingsTab'
import QualityTanksTab from '../QualityTanksTab'
import RegistriesTab from '../RegistriesTab'
import SampleFlyout from '../SampleFlyout'
import SamplesTab from '../SamplesTab'

// The tabs of the quality page, one by one: what they ask the server, what they send, what they
// show when the server answers or refuses. A request no route answers fails the test.
const office = { role: 'office', username: 'e2e.office' }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const page = (results, count = results.length) => ({ count, next: null, previous: null, results })

let unexpected
function server(routes) {
  const writes = []
  const reads = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method === 'GET') reads.push(path)
    else writes.push({ method, path, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body ?? null, headers: init.headers ?? {} })
    for (const [pattern, answer] of routes) {
      if (pattern.test(`${method} ${path}`)) {
        const value = typeof answer === 'function' ? answer({ method, path, init }) : answer
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    unexpected.push(`${method} ${path}`)
    return response({ detail: 'not mocked' }, 404)
  }))
  return { writes, reads }
}

const wrap = (node) => renderUi(node)

// the toasts on screen (notify), oldest first
const shownToasts = () => [...document.querySelectorAll('[data-toast-color]')].map((node) => ({ color: node.getAttribute('data-toast-color'), text: node.textContent }))
const expectToast = (text, color = 'green') => waitFor(() => expect(shownToasts()).toContainEqual({ color, text: expect.stringContaining(text) }))
const TANKS = page([{ id: 4, code: 'S1', name: 'Botte Nord', retired_at: null, owners: [{ customer_id: 7, customer_number: 'F2ADM401', kg: '480.00' }] }])
const LABS = [{ id: 2, name: 'Laboratorio Prova', is_active: true, state: 'accredited' }, { id: 5, name: 'Laboratorio chiuso', is_active: false, state: 'expired' }]
const SAMPLE = {
  id: 1, code: 'C26-0001', sampled_at: '2026-11-25T10:00:00+01:00', subject: 'tank', tank: { id: 4, code: 'S1', name: 'Botte Nord' },
  owner: { id: 7, customer_number: 'F2ADM401', name: 'Fase Collaudo A' }, is_mill: false, ticket: null, bottling_run: null,
  represented_kg: '480.00', purpose: 'classification', laboratory: null, sent_to_lab_on: null, voided: false, analyses: [],
}

beforeEach(() => {
  unexpected = []
})
afterEach(() => {
  expect(unexpected).toEqual([])
  vi.unstubAllGlobals()
  notifications.clean()
})

describe('the samples tab', () => {
  const routes = (samples = [SAMPLE]) => [
    [/^GET \/storage-tanks\//, TANKS],
    [/^GET \/quality\/samples\/\?/, page(samples)],
    [/^PATCH \/quality\/samples\/1\/$/, { ...SAMPLE, laboratory: LABS[0], sent_to_lab_on: '2026-11-26' }],
    [/^POST \/quality\/samples\/1\/void\/$/, { ...SAMPLE, voided: true }],
  ]

  it('lists the valid samples with their subject and filters them on the server', async () => {
    const { reads } = server(routes())
    wrap(<SamplesTab user={office} laboratories={LABS} />)
    const row = await screen.findByTestId('quality-sample-row-C26-0001')
    expect(within(row).getByTestId('quality-sample-subject-1')).toHaveTextContent('S1 · F2ADM401 · Fase Collaudo A')
    expect(row).toHaveTextContent('480 kg')
    expect(within(row).getByTestId('quality-sample-analyses-1')).toHaveTextContent('0')
    expect(reads).toContain('/quality/samples/?voided=false&page=1&page_size=25')
    fireEvent.change(screen.getByTestId('quality-samples-purpose'), { target: { value: 'self_control' } })
    await waitFor(() => expect(reads).toContain('/quality/samples/?purpose=self_control&voided=false&page=1&page_size=25'))
    fireEvent.change(screen.getByTestId('quality-samples-voided'), { target: { value: 'all' } })
    await waitFor(() => expect(reads).toContain('/quality/samples/?purpose=self_control&voided=all&page=1&page_size=25'))
  })

  it('records the shipping to an active laboratory with its day', async () => {
    const { writes } = server(routes())
    wrap(<SamplesTab user={office} laboratories={LABS} />)
    fireEvent.click(await screen.findByTestId('quality-sample-ship-1'))
    const modal = await screen.findByTestId('quality-sample-shipment-modal')
    const labs = within(modal).getByTestId('quality-sample-shipment-laboratory')
    expect(labs).toHaveTextContent('Laboratorio Prova')
    expect(labs).not.toHaveTextContent('Laboratorio chiuso')
    expect(within(modal).getByTestId('quality-sample-shipment-day')).toHaveValue(millToday())
    expect(within(modal).getByTestId('quality-sample-shipment-confirm')).toBeDisabled() // no laboratory yet
    fireEvent.change(labs, { target: { value: '2' } })
    fireEvent.change(within(modal).getByTestId('quality-sample-shipment-day'), { target: { value: '2026-11-26' } })
    fireEvent.click(within(modal).getByTestId('quality-sample-shipment-confirm'))
    await waitFor(() => expect(screen.queryByTestId('quality-sample-shipment-modal')).toBeNull())
    expect(writes).toEqual([expect.objectContaining({ method: 'PATCH', path: '/quality/samples/1/', body: { laboratory_id: 2, sent_to_lab_on: '2026-11-26' } })])
    expect(writes[0].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    await expectToast('Spedizione del campione C26-0001 registrata.')
  })

  it('shows a refused shipping in the modal, which stays open', async () => {
    server([...routes().filter(([pattern]) => !String(pattern).includes('PATCH')),
      [/^PATCH \/quality\/samples\/1\/$/, [{ detail: 'Il campione è stornato.', code: 'sample_voided' }, 409]]])
    wrap(<SamplesTab user={office} laboratories={LABS} />)
    fireEvent.click(await screen.findByTestId('quality-sample-ship-1'))
    const modal = await screen.findByTestId('quality-sample-shipment-modal')
    fireEvent.change(within(modal).getByTestId('quality-sample-shipment-laboratory'), { target: { value: '2' } })
    fireEvent.click(within(modal).getByTestId('quality-sample-shipment-confirm'))
    expect(await within(modal).findByTestId('quality-sample-shipment-error')).toHaveTextContent('Il campione è stornato.')
  })

  it('voids a sample only with a reason', async () => {
    const { writes } = server(routes())
    wrap(<SamplesTab user={office} laboratories={LABS} />)
    fireEvent.click(await screen.findByTestId('quality-sample-void-1'))
    const modal = await screen.findByTestId('quality-sample-void-modal')
    fireEvent.change(within(modal).getByTestId('quality-sample-void-reason'), { target: { value: 'breve' } })
    fireEvent.click(within(modal).getByTestId('quality-sample-void-confirm'))
    await new Promise((resolve) => { setTimeout(resolve, 50) })
    expect(writes).toEqual([])
    fireEvent.change(within(modal).getByTestId('quality-sample-void-reason'), { target: { value: 'Campione prelevato dalla botte sbagliata' } })
    fireEvent.click(within(modal).getByTestId('quality-sample-void-confirm'))
    await waitFor(() => expect(screen.queryByTestId('quality-sample-void-modal')).toBeNull())
    expect(writes).toEqual([expect.objectContaining({ method: 'POST', path: '/quality/samples/1/void/', body: { reason: 'Campione prelevato dalla botte sbagliata' } })])
    await expectToast('Campione C26-0001 stornato.')
  })

  it('says when the partite to sample cannot be read, never an empty choice', async () => {
    server([[/^GET \/storage-tanks\//, TANKS], [/^GET \/quality\/millings\/\?page_size=100$/, [{}, 503]]])
    wrap(<SampleFlyout laboratories={LABS} onClose={vi.fn()} onDone={vi.fn()} />)
    const flyout = await screen.findByTestId('quality-sample-flyout')
    expect(within(flyout).queryByTestId('quality-sample-choices-error')).toBeNull()
    fireEvent.change(within(flyout).getByTestId('quality-sample-subject'), { target: { value: 'partita' } })
    expect(await within(flyout).findByTestId('quality-sample-choices-error')).toHaveTextContent('Impossibile caricare le partite.')
    expect(within(flyout).getByTestId('quality-sample-save')).toBeDisabled()
  })

  it('tells "no sample" from a failed read', async () => {
    server(routes([]))
    const view = wrap(<SamplesTab user={office} laboratories={LABS} />)
    expect(await screen.findByTestId('quality-samples-empty')).toBeInTheDocument()
    expect(screen.queryByTestId('quality-samples-error')).toBeNull()
    view.unmount()
    server([[/^GET \/storage-tanks\//, TANKS], [/^GET \/quality\/samples\/\?/, [{ detail: 'Errore' }, 500]]])
    wrap(<SamplesTab user={office} laboratories={LABS} />)
    expect(await screen.findByTestId('quality-samples-error')).toBeInTheDocument()
    expect(screen.queryByTestId('quality-samples-empty')).toBeNull()
  })
})

const ANALYSIS = {
  id: 9, report_number: 'RdP-1', report_date: '2026-11-25', proposed_category: 'evo', proposal_reasons: [], lab_category: '', voided: false,
  classification_ids: [], certificate: null, laboratory: { id: 2, name: 'Laboratorio Prova', state: 'accredited' }, panel: null,
  proposal: { out_of_range: [] }, sample: { id: 1, code: 'C26-0001', tank: { id: 4, code: 'S1' }, owner: { id: 7, customer_number: 'F2ADM401', name: 'Fase Collaudo A' }, is_mill: false },
}

describe('the analyses tab', () => {
  it('proposes the category while typing and records the analysis', async () => {
    const { writes } = server([
      [/^GET \/quality\/analyses\/\?/, page([])],
      [/^GET \/quality\/samples\/\?voided=false/, page([SAMPLE])],
      [/^POST \/quality\/analyses\/preview\/$/, { category: 'evo', out_of_range: [], reasons: [] }],
      [/^POST \/quality\/analyses\/$/, [{ analysis: ANALYSIS, warnings: [] }, 201]],
    ])
    wrap(<AnalysesTab user={office} laboratories={LABS} panels={[]} />)
    expect(await screen.findByTestId('quality-analyses-empty')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('quality-analysis-new'))
    const flyout = await screen.findByTestId('quality-analysis-flyout')
    expect(within(flyout).getByTestId('quality-analysis-save')).toBeDisabled()
    fireEvent.change(within(flyout).getByTestId('quality-analysis-sample'), { target: { value: '1' } })
    fireEvent.change(within(flyout).getByTestId('quality-analysis-number'), { target: { value: 'RdP-1' } })
    fireEvent.change(within(flyout).getByTestId('quality-analysis-free-acidity'), { target: { value: '0,30' } })
    expect(await within(flyout).findByTestId('quality-analysis-proposal')).toHaveTextContent('Categoria proposta: Extra vergine')
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/quality/analyses/preview/', body: { free_acidity: '0.30', on: '2026-11-25' } })
    fireEvent.click(within(flyout).getByTestId('quality-analysis-save'))
    await waitFor(() => expect(screen.queryByTestId('quality-analysis-flyout')).toBeNull())
    expect(writes.at(-1)).toMatchObject({ method: 'POST', path: '/quality/analyses/',
      body: { sample_id: 1, report_number: 'RdP-1', report_date: millToday(), free_acidity: '0.30' } })
    expect(writes.at(-1).headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    await expectToast('Analisi RdP-1 registrata: proposta Extra vergine.')
  })

  it('writes the values out of a limit and the limits with the language\'s separator, their decimals kept', async () => {
    const out = [
      { parameter: 'free_acidity', value: '0.95', category: 'evo', comparison: 'lte', limit: '0.80' },
      { parameter: 'median_defect', value: '1.5', category: 'evo', comparison: 'eq', limit: '0.0' },
    ]
    server([
      [/^GET \/quality\/analyses\/\?/, page([{ ...ANALYSIS, proposed_category: 'virgin', proposal: { out_of_range: out } }])],
      [/^GET \/quality\/samples\/\?voided=false/, page([SAMPLE])],
      [/^POST \/quality\/analyses\/preview\/$/, { category: 'virgin', out_of_range: out, reasons: [] }],
    ])
    wrap(<AnalysesTab user={office} laboratories={LABS} panels={[]} />)
    await screen.findByTestId(`quality-analysis-proposed-${ANALYSIS.id}`)
    fireEvent.click(screen.getByTestId('quality-analysis-new'))
    const flyout = await screen.findByTestId('quality-analysis-flyout')
    fireEvent.change(within(flyout).getByTestId('quality-analysis-sample'), { target: { value: '1' } })
    fireEvent.change(within(flyout).getByTestId('quality-analysis-free-acidity'), { target: { value: '0,95' } })
    expect(await within(flyout).findByTestId('quality-analysis-out-free_acidity-evo')).toHaveTextContent(/^Acidità libera \(%\) 0,95: per Extra vergine serve ≤ 0,80$/)
    expect(within(flyout).getByTestId('quality-analysis-out-median_defect-evo')).toHaveTextContent(/^Mediana del difetto \(Md\) 1,5: per Extra vergine serve = 0,0$/)
  })

  it('refuses a value with too many decimals before sending anything', async () => {
    const { writes } = server([
      [/^GET \/quality\/analyses\/\?/, page([])],
      [/^GET \/quality\/samples\/\?voided=false/, page([SAMPLE])],
    ])
    wrap(<AnalysesTab user={office} laboratories={LABS} panels={[]} />)
    fireEvent.click(await screen.findByTestId('quality-analysis-new'))
    const flyout = await screen.findByTestId('quality-analysis-flyout')
    fireEvent.change(within(flyout).getByTestId('quality-analysis-sample'), { target: { value: '1' } })
    fireEvent.change(within(flyout).getByTestId('quality-analysis-number'), { target: { value: 'RdP-2' } })
    fireEvent.change(within(flyout).getByTestId('quality-analysis-free-acidity'), { target: { value: '0,301' } })
    expect(within(flyout).getByTestId('quality-analysis-free-acidity')).toHaveAttribute('aria-invalid', 'true')
    expect(within(flyout).getByTestId('quality-analysis-save')).toBeDisabled()
    await new Promise((resolve) => { setTimeout(resolve, 500) })
    expect(writes).toEqual([])
  })

  it('filters by the proposed category, voids an analysis with a reason and attaches its test report', async () => {
    const { writes, reads } = server([
      [/^GET \/quality\/analyses\/\?/, page([ANALYSIS, { ...ANALYSIS, id: 10, report_number: 'RdP-9', classification_ids: [3] }])],
      [/^POST \/quality\/analyses\/9\/void\/$/, { ...ANALYSIS, voided: true }],
      [/^POST \/quality\/analyses\/9\/certificate\/$/, [{ ...ANALYSIS, certificate: { filename: 'rapporto.pdf' } }, 201]],
    ])
    wrap(<AnalysesTab user={office} laboratories={LABS} panels={[]} />)
    const row = await screen.findByTestId('quality-analysis-row-9')
    expect(within(row).getByTestId('quality-analysis-proposed-9')).toHaveTextContent('Extra vergine')
    // an analysis a classification rests on is not voided here
    const inUse = screen.getByTestId('quality-analysis-row-10')
    expect(within(inUse).getByTestId('quality-analysis-in-use-10')).toBeInTheDocument()
    expect(within(inUse).queryByTestId('quality-analysis-void-10')).toBeNull()

    fireEvent.change(screen.getByTestId('quality-analyses-category'), { target: { value: 'evo' } })
    await waitFor(() => expect(reads).toContain('/quality/analyses/?proposed_category=evo&page=1&page_size=25'))

    fireEvent.click(within(screen.getByTestId('quality-analysis-row-9')).getByTestId('quality-analysis-void-9'))
    const modal = await screen.findByTestId('quality-analysis-void-modal')
    fireEvent.change(within(modal).getByTestId('quality-analysis-void-reason'), { target: { value: 'Rapporto registrato due volte' } })
    fireEvent.click(within(modal).getByTestId('quality-analysis-void-confirm'))
    await waitFor(() => expect(screen.queryByTestId('quality-analysis-void-modal')).toBeNull())
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/quality/analyses/9/void/', body: { reason: 'Rapporto registrato due volte' } })

    fireEvent.click(within(screen.getByTestId('quality-analysis-row-9')).getByTestId('quality-analysis-attach-9'))
    const upload = await screen.findByTestId('quality-analysis-certificate-modal')
    expect(within(upload).getByTestId('quality-analysis-certificate-confirm')).toBeDisabled()
    const file = new File(['%PDF-1.4'], 'rapporto.pdf', { type: 'application/pdf' })
    fireEvent.change(within(upload).getByTestId('quality-analysis-file'), { target: { files: [file] } })
    fireEvent.click(within(upload).getByTestId('quality-analysis-certificate-confirm'))
    await waitFor(() => expect(screen.queryByTestId('quality-analysis-certificate-modal')).toBeNull())
    const sent = writes.at(-1)
    expect(sent).toMatchObject({ method: 'POST', path: '/quality/analyses/9/certificate/' })
    expect(sent.body.get('file')).toBe(file)
    await expectToast('Rapporto RdP-1 allegato.')
  })
})

const MILLING = { batch_id: 5, queue_number: 12, customer_number: 'F2ADM401', started_at: '2026-11-25T08:00:00+01:00', completed_at: '2026-11-25T10:00:00+01:00',
  line: { code: 'L1' }, cold_status: 'eligible', cold_max_c: '24.0', allowed_flags: { cold_extraction: true, first_cold_pressing: false } }
const DETAIL = { ...MILLING, line: { code: 'L1', extraction_system: 'centrifuge_2ph' }, cold_reasons: [], current: { status: 'eligible', threshold_c: '27.0' },
  readings: [{ id: 12, measured_at: '2026-11-25T09:00:00+01:00', point: 'malaxer_paste', celsius: '24.0', source: 'manual', voided: false }] }

describe('the millings tab', () => {
  it('lists the millings, filters them by eligibility and records a reading by hand', async () => {
    const { writes, reads } = server([
      [/^GET \/quality\/millings\/\?/, page([MILLING])],
      [/^GET \/quality\/millings\/5\/$/, DETAIL],
      [/^POST \/quality\/temperature-readings\/$/, [{ reading: { id: 13 } }, 201]],
      [/^POST \/quality\/millings\/5\/evaluate\/$/, { ...DETAIL, cold_status: 'not_eligible', current: { status: 'not_eligible', threshold_c: '27.0' } }],
    ])
    wrap(<MillingsTab user={office} />)
    const row = await screen.findByTestId('quality-milling-row-5')
    expect(within(row).getByTestId('quality-milling-status-5')).toHaveTextContent('Idonea')
    expect(reads).toContain('/quality/millings/?page=1&page_size=25')
    fireEvent.change(screen.getByTestId('quality-millings-status'), { target: { value: 'eligible' } })
    await waitFor(() => expect(reads).toContain('/quality/millings/?cold_status=eligible&page=1&page_size=25'))

    fireEvent.click(within(screen.getByTestId('quality-milling-row-5')).getByTestId('quality-milling-open-5'))
    const flyout = await screen.findByTestId('quality-milling-flyout')
    expect(await within(flyout).findByTestId('quality-reading-celsius-12')).toHaveTextContent('24,0 °C')
    expect(within(flyout).getByTestId('quality-reading-save')).toBeDisabled()
    fireEvent.change(within(flyout).getByTestId('quality-reading-celsius'), { target: { value: '61' } })
    expect(within(flyout).getByTestId('quality-reading-save')).toBeDisabled()
    fireEvent.change(within(flyout).getByTestId('quality-reading-point'), { target: { value: 'press' } })
    fireEvent.change(within(flyout).getByTestId('quality-reading-celsius'), { target: { value: '25,5' } })
    fireEvent.click(within(flyout).getByTestId('quality-reading-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/quality/temperature-readings/',
      body: { milling_batch_id: 5, point: 'press', celsius: '25.5', measured_at: millToday() } })
    await waitFor(() => expect(within(flyout).getByTestId('quality-reading-celsius')).toHaveValue(''))
    await expectToast('Lettura registrata.')

    fireEvent.click(within(flyout).getByTestId('quality-milling-evaluate'))
    expect(await within(flyout).findByText('Non idonea')).toBeInTheDocument()
    expect(writes.at(-1)).toMatchObject({ method: 'POST', path: '/quality/millings/5/evaluate/' })
  })

  it('asks the server for the page and the rows per page chosen, and keeps them on this device', async () => {
    const millings = Array.from({ length: 25 }, (_, index) => ({ ...MILLING, batch_id: index + 1, queue_number: index + 1 }))
    const { reads } = server([[/^GET \/quality\/millings\/\?/, page(millings, 60)]])
    onTestFinished(() => window.localStorage.removeItem('oilmill-table:quality-millings'))
    const view = wrap(<MillingsTab user={office} />)
    expect(await screen.findAllByTestId(/^quality-milling-row-/)).toHaveLength(25)
    fireEvent.click(screen.getByTestId('data-table-page-3'))
    await waitFor(() => expect(reads).toContain('/quality/millings/?page=3&page_size=25'))
    fireEvent.change(screen.getByTestId('quality-millings-status'), { target: { value: 'eligible' } })
    await waitFor(() => expect(reads).toContain('/quality/millings/?cold_status=eligible&page=1&page_size=25'))
    fireEvent.change(screen.getByTestId('data-table-page-size'), { target: { value: '50' } })
    await waitFor(() => expect(reads).toContain('/quality/millings/?cold_status=eligible&page=1&page_size=50'))
    view.unmount()

    const again = server([[/^GET \/quality\/millings\/\?/, page(millings, 60)]])
    wrap(<MillingsTab user={office} />)
    await waitFor(() => expect(again.reads).toContain('/quality/millings/?page=1&page_size=50'))
  })

  // two active lines and a milling without one: the server cannot tell the line of the probe
  const LINES = [
    { id: 1, code: 'L1', name: 'Linea tre fasi', extraction_system: 'centrifuge_3ph', is_active: true },
    { id: 2, code: 'L2', name: 'Linea due fasi', extraction_system: 'centrifuge_2ph', is_active: true },
  ]

  it('asks the line of a reading when the milling has none and more than one line is active', async () => {
    const { writes, reads } = server([
      [/^GET \/quality\/millings\/\?/, page([{ ...MILLING, line: null }])],
      [/^GET \/quality\/millings\/5\/$/, { ...DETAIL, line: null }],
      [/^GET \/processing-lines\/\?active=true$/, LINES],
      [/^POST \/quality\/temperature-readings\/$/, [{ reading: { id: 13 } }, 201]],
    ])
    wrap(<MillingsTab user={office} />)
    fireEvent.click(await screen.findByTestId('quality-milling-open-5'))
    const flyout = await screen.findByTestId('quality-milling-flyout')
    const line = await within(flyout).findByTestId('quality-reading-line')
    await waitFor(() => expect([...line.querySelectorAll('option')].map((option) => option.textContent)).toEqual(['Scegli la linea', 'L1 · Linea tre fasi', 'L2 · Linea due fasi']))
    expect(line).toBeRequired()
    expect(reads).toContain('/processing-lines/?active=true')
    fireEvent.change(within(flyout).getByTestId('quality-reading-celsius'), { target: { value: '25,5' } })
    expect(within(flyout).getByTestId('quality-reading-save')).toBeDisabled()
    fireEvent.change(line, { target: { value: '2' } })
    fireEvent.click(within(flyout).getByTestId('quality-reading-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ milling_batch_id: 5, line_id: 2, point: 'malaxer_paste', celsius: '25.5', measured_at: millToday() })
    await expectToast('Lettura registrata.')
  })

  it('shows a refused line on the field, reading the milling again when it had a line before', async () => {
    let detailReads = 0
    const { writes } = server([
      [/^GET \/quality\/millings\/\?/, page([MILLING])],
      // a second line turned on meanwhile: the only active line is no longer the milling's
      [/^GET \/quality\/millings\/5\/$/, () => (detailReads++ === 0 ? DETAIL : { ...DETAIL, line: null })],
      [/^GET \/processing-lines\/\?active=true$/, LINES],
      [/^POST \/quality\/temperature-readings\/$/, [{ detail: 'Indica la linea della lettura.', code: 'line_required', field: 'line_id' }, 400]],
    ])
    wrap(<MillingsTab user={office} />)
    fireEvent.click(await screen.findByTestId('quality-milling-open-5'))
    const flyout = await screen.findByTestId('quality-milling-flyout')
    await within(flyout).findByTestId('quality-reading-celsius-12')
    expect(within(flyout).queryByTestId('quality-reading-line')).toBeNull()
    fireEvent.change(within(flyout).getByTestId('quality-reading-celsius'), { target: { value: '25,5' } })
    fireEvent.click(within(flyout).getByTestId('quality-reading-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).not.toHaveProperty('line_id')
    const line = await within(flyout).findByTestId('quality-reading-line')
    expect(line).toHaveAttribute('aria-invalid', 'true')
    expect(within(flyout).getByText('Indica la linea della lettura.')).toBeInTheDocument()
    expect(within(flyout).queryByTestId('quality-reading-error')).toBeNull()
  })

  it('shows a failed read of the lines as an error, never as no active line', async () => {
    server([
      [/^GET \/quality\/millings\/\?/, page([{ ...MILLING, line: null }])],
      [/^GET \/quality\/millings\/5\/$/, { ...DETAIL, line: null }],
      [/^GET \/processing-lines\/\?active=true$/, [{ detail: 'Errore' }, 503]],
    ])
    wrap(<MillingsTab user={office} />)
    fireEvent.click(await screen.findByTestId('quality-milling-open-5'))
    const flyout = await screen.findByTestId('quality-milling-flyout')
    expect(await within(flyout).findByTestId('quality-reading-lines-error')).toBeInTheDocument()
    expect(within(flyout).queryByText(/Nessuna linea attiva/)).toBeNull()
  })

  it('voids a reading with a reason', async () => {
    const { writes } = server([
      [/^GET \/quality\/millings\/\?/, page([MILLING])],
      [/^GET \/quality\/millings\/5\/$/, DETAIL],
      [/^POST \/quality\/temperature-readings\/12\/void\/$/, { id: 12, voided: true }],
    ])
    wrap(<MillingsTab user={office} />)
    fireEvent.click(await screen.findByTestId('quality-milling-open-5'))
    const flyout = await screen.findByTestId('quality-milling-flyout')
    fireEvent.click(await within(flyout).findByTestId('quality-reading-void-12'))
    const modal = await screen.findByTestId('quality-reading-void-modal')
    fireEvent.change(within(modal).getByTestId('quality-reading-void-reason'), { target: { value: 'Sonda appoggiata al bordo' } })
    fireEvent.click(within(modal).getByTestId('quality-reading-void-confirm'))
    await waitFor(() => expect(screen.queryByTestId('quality-reading-void-modal')).toBeNull())
    expect(writes).toEqual([expect.objectContaining({ method: 'POST', path: '/quality/temperature-readings/12/void/', body: { reason: 'Sonda appoggiata al bordo' } })])
  })
})

describe('the laboratories and panels tab', () => {
  const PANEL = { id: 3, name: 'Panel Sud', recognition_ref: 'MASAF 7', review_due_on: '2027-03-01', notes: '', is_active: true, state: 'recognized' }

  it('creates a laboratory with every field, changes only what an edit changes, and tells the page', async () => {
    const { writes } = server([
      [/^POST \/quality\/laboratories\/$/, ({ init }) => [{ id: 8, state: 'accredited', is_active: true, ...JSON.parse(init.body) }, 201]],
      [/^PATCH \/quality\/panels\/3\/$/, ({ init }) => ({ ...PANEL, ...JSON.parse(init.body) })],
    ])
    const onChanged = vi.fn()
    wrap(<RegistriesTab user={office} laboratories={LABS} panels={[PANEL]} onChanged={onChanged} />)
    expect(screen.getByTestId('quality-laboratory-state-2')).toHaveTextContent('Accreditato')
    expect(screen.getByTestId('quality-panel-state-3')).toHaveTextContent('Riconosciuto')

    fireEvent.click(screen.getByTestId('quality-laboratory-new'))
    const flyout = await screen.findByTestId('quality-laboratory-flyout')
    expect(within(flyout).getByTestId('quality-laboratory-save')).toBeDisabled() // a name first
    fireEvent.change(within(flyout).getByTestId('quality-laboratory-name'), { target: { value: ' Laboratorio Nord ' } })
    fireEvent.change(within(flyout).getByTestId('quality-laboratory-accreditation-number'), { target: { value: '1234L' } })
    fireEvent.click(within(flyout).getByTestId('quality-laboratory-save'))
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/quality/laboratories/', body: {
      name: 'Laboratorio Nord', accreditation_body: '', accreditation_number: '1234L', accreditation_expires_on: null, accredited_tests: '', notes: '' } })
    await expectToast('Laboratorio Laboratorio Nord salvato.')

    fireEvent.click(screen.getByTestId('quality-panel-edit-3'))
    const edit = await screen.findByTestId('quality-panel-flyout')
    fireEvent.click(within(edit).getByTestId('quality-panel-active'))
    fireEvent.click(within(edit).getByTestId('quality-panel-save'))
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2))
    expect(writes[1]).toMatchObject({ method: 'PATCH', path: '/quality/panels/3/', body: { is_active: false } })
  })

  it('shows the error of the registries the page could not read', () => {
    server([])
    wrap(<RegistriesTab user={office} laboratories={[]} panels={[]} error="Caricamento di laboratori e panel non riuscito." onChanged={vi.fn()} />)
    expect(screen.getByTestId('quality-registries-error')).toHaveTextContent('Caricamento di laboratori e panel non riuscito.')
  })
})

describe('the tanks tab', () => {
  it('asks the server for one tank, the deadlines and the outdated signs, and reloads on demand', async () => {
    const { reads } = server([
      [/^GET \/storage-tanks\//, TANKS],
      [/^GET \/quality\/tanks\/\?/, page([])],
    ])
    wrap(<QualityTanksTab user={office} />)
    expect(await screen.findByTestId('quality-tanks-empty')).toBeInTheDocument()
    expect(reads).toContain('/quality/tanks/?page=1&page_size=25')
    await waitFor(() => expect(screen.getByTestId('quality-tanks-tank')).toHaveTextContent('S1'))
    fireEvent.change(screen.getByTestId('quality-tanks-tank'), { target: { value: '4' } })
    fireEvent.change(screen.getByTestId('quality-tanks-due'), { target: { value: 'soon' } })
    fireEvent.click(screen.getByTestId('quality-tanks-outdated'))
    await waitFor(() => expect(reads).toContain('/quality/tanks/?tank_id=4&due_state=soon&outdated=true&page=1&page_size=25'))
    const before = reads.length
    fireEvent.click(screen.getByTestId('quality-tanks-reload'))
    await waitFor(() => expect(reads.length).toBe(before + 1))
  })
})

// A failed read shows its error with «Riprova», which reads again: the tab then shows the list.
describe('the retry of a failed read', () => {
  // the first GET fails, the next ones answer `body`
  const failingOnce = (body) => {
    let calls = 0
    return () => (calls++ === 0 ? [{ detail: 'Servizio non disponibile.' }, 503] : body)
  }
  async function retried(errorSubj, retrySubj) {
    expect(await screen.findByTestId(errorSubj)).toHaveTextContent('Servizio non disponibile.')
    const retry = screen.getByTestId(retrySubj)
    expect(retry).toHaveAccessibleName('Riprova')
    fireEvent.click(retry)
  }

  it('reads the tanks again', async () => {
    const { reads } = server([[/^GET \/storage-tanks\//, TANKS], [/^GET \/quality\/tanks\/\?/, failingOnce(page([]))]])
    wrap(<QualityTanksTab user={office} />)
    await retried('quality-tanks-error', 'quality-tanks-retry')
    expect(await screen.findByTestId('quality-tanks-empty')).toBeInTheDocument()
    expect(screen.queryByTestId('quality-tanks-error')).toBeNull()
    expect(reads.filter((path) => path.startsWith('/quality/tanks/?'))).toHaveLength(2)
  })

  it('reads the millings again', async () => {
    const { reads } = server([[/^GET \/quality\/millings\/\?/, failingOnce(page([MILLING]))]])
    wrap(<MillingsTab user={office} />)
    await retried('quality-millings-error', 'quality-millings-retry')
    expect(await screen.findByTestId('quality-milling-row-5')).toBeInTheDocument()
    expect(screen.queryByTestId('quality-millings-error')).toBeNull()
    expect(reads.filter((path) => path.startsWith('/quality/millings/?'))).toHaveLength(2)
  })

  it('reads the analyses again', async () => {
    const { reads } = server([[/^GET \/quality\/analyses\/\?/, failingOnce(page([]))]])
    wrap(<AnalysesTab user={office} laboratories={LABS} panels={[]} />)
    await retried('quality-analyses-error', 'quality-analyses-retry')
    expect(await screen.findByTestId('quality-analyses-empty')).toBeInTheDocument()
    expect(screen.queryByTestId('quality-analyses-error')).toBeNull()
    expect(reads.filter((path) => path.startsWith('/quality/analyses/?'))).toHaveLength(2)
  })

  it('reads the samples again', async () => {
    const { reads } = server([[/^GET \/storage-tanks\//, TANKS], [/^GET \/quality\/samples\/\?/, failingOnce(page([SAMPLE]))]])
    wrap(<SamplesTab user={office} laboratories={LABS} />)
    await retried('quality-samples-error', 'quality-samples-retry')
    expect(await screen.findByTestId('quality-sample-row-C26-0001')).toBeInTheDocument()
    expect(screen.queryByTestId('quality-samples-error')).toBeNull()
    expect(reads.filter((path) => path.startsWith('/quality/samples/?'))).toHaveLength(2)
  })

  it('reads the lines again', async () => {
    const LINE = { id: 1, code: 'L1', name: 'Linea Est', extraction_system: 'press', is_active: true, capacity_t_per_8h: null,
      vegetation_water_m3_per_t: null, wet_pomace_kg_per_kg: null, notes: '', warnings: [] }
    const { reads } = server([[/^GET \/processing-lines\/$/, failingOnce([LINE])]])
    wrap(<LinesTab user={office} />)
    await retried('quality-lines-error', 'quality-lines-retry')
    expect(await screen.findByText('Linea Est')).toBeInTheDocument()
    expect(screen.queryByTestId('quality-lines-error')).toBeNull()
    expect(reads.filter((path) => path === '/processing-lines/')).toHaveLength(2)
  })
})

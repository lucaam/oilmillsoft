import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const toasts = []
vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: (toast) => toasts.push(toast) }),
}))

import HaccpPage from '../../../pages/HaccpPage'
import i18n from '../../../i18n'
import { ROUTES, pathFor } from '../../../routes'
import { SUMMARY_COUNTS, staffLink, staffToast } from '../../notifications/staffEvents'
import DocumentsTab from '../DocumentsTab'
import HaccpPolicyPanel from '../HaccpPolicyPanel'
import NcFlyout from '../NcFlyout'
import TemperaturesTab from '../TemperaturesTab'
import { celsiusText, instantOf, isFuture, parseCelsius } from '../haccpApi'

// WG-H (parere-ondata-g.md §4): the HACCP page with its tabs, the entries with their structured
// fields and the KO warning with its pre-filled non-conformity (H-01), the closing without a
// corrective action (H-02), the DDT of a lot (H-04), the documents with the training certificates
// for the administrators only, the temperatures read only, the policy panel and the office's
// toasts of the expired documents (H-03).
const office = { id: 3, role: 'office' }
const admin = { id: 1, role: 'admin' }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const wrap = (node, path = '/haccp') => render(<EuiProvider colorMode="light"><MemoryRouter initialEntries={[path]}>{node}</MemoryRouter></EuiProvider>)

const field = (name, type, extra = {}) => ({ name, type, required: false, ...extra })
const REGISTERS = [
  {
    id: 3, code: 'drinking_water', name: 'Acqua: potabilità (pozzo o acquedotto)', obligation: 'obligation', minimum_data: 'Data, laboratorio, esito.',
    legal_reference: 'Reg. CE 852/2004', verified: false, is_active: true, expected_frequency_days: null, position: 2, mode: 'entries',
    document_kinds: ['water_analysis'], outcome_required: true, area_required: false, entries_count: 0, last_entry_at: null, ko_without_nc: 0,
    documents_count: 0, non_conformities_open: 0, last_activity_at: null, warnings: [],
    fields: [field('laboratory', 'text', { required: true, max_length: 120 }), field('report_number', 'text', { max_length: 60 }),
      field('source', 'choice', { choices: ['well', 'mains'] })],
  },
  {
    id: 2, code: 'training', name: 'Formazione del personale', obligation: 'obligation', minimum_data: '', legal_reference: '', verified: false,
    is_active: true, expected_frequency_days: 365, position: 1, mode: 'documents', document_kinds: ['training_certificate'], fields: [],
    outcome_required: false, area_required: false, entries_count: 0, last_entry_at: null, ko_without_nc: 0, documents_count: 1,
    non_conformities_open: 0, last_activity_at: null, warnings: ['register_stale'],
  },
  {
    id: 8, code: 'temperature', name: 'Temperature', obligation: 'good_practice', minimum_data: '', legal_reference: '', verified: false,
    is_active: false, expected_frequency_days: null, position: 7, mode: 'entries', document_kinds: [], outcome_required: false, area_required: true,
    fields: [field('celsius', 'decimal', { required: true, min: '-30.0', max: '60.0', places: 1 })], entries_count: 0, last_entry_at: null,
    ko_without_nc: 0, documents_count: 0, non_conformities_open: 0, last_activity_at: null, warnings: [],
  },
]
const page = (results) => ({ count: results.length, next: null, previous: null, results })
const entry = (fields = {}) => ({
  id: 41, register_id: 3, register_code: 'drinking_water', register_name: 'Acqua', occurred_at: '2026-11-25T09:00:00+01:00', area: 'Rubinetto',
  tank: { id: 5, code: 'B05', name: 'Botte 5' }, values: { laboratory: 'Lab Puglia', source: 'well' }, outcome: 'ko', operator_username: 'e2e.office',
  operator_text: '', notes: '', attachment: null, non_conformity: null, created_by: 'e2e.office', created_at: '2026-11-25T09:01:00+01:00',
  voided_at: null, voided_by: null, void_reason: '', ko_without_nc: true, ...fields,
})
const NC = {
  id: 7, year: 2026, number: 3, opened_at: '2026-11-25T09:00:00+01:00', opened_by: 'e2e.office', description: 'Acqua: esito non conforme.',
  immediate_action: '', cause: '', corrective_action: '', status: 'open', closed_at: null, closed_by: null, verification: '', verified_at: null,
  verified_by: null, tanks: [{ id: 5, code: 'B05', name: 'Botte 5' }],
  lots: [{ id: 9, lot_code: 'L26-0003', performed_on: '2026-11-20', tank_id: 5, liters_obtained: '150.00', reversed: false }],
  tickets: [], entries_count: 1, entries: [{ id: 41, register_code: 'drinking_water', register_name: 'Acqua', occurred_at: '2026-11-25T09:00:00+01:00',
    area: 'Rubinetto', outcome: 'ko', voided: false }],
  traceability: [{ lot_id: 9, lot_code: 'L26-0003', delivery_notes: [{ id: 12, year: 2026, number: 44, issued_on: '2026-11-21', status: 'issued',
    customer: { id: 2, customer_number: 'C0002', full_name: 'Bottega degli Ulivi' }, units: 30, liters: '150.00' }] }],
}

// a fetch answering by "METHOD path" (regex) or path prefix; `writes` collects the writes
function server(routes) {
  const writes = []
  const fetchMock = vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method !== 'GET') {
      const isForm = typeof FormData !== 'undefined' && init.body instanceof FormData
      writes.push({ method, path, body: isForm ? init.body : init.body ? JSON.parse(init.body) : null, form: isForm })
    }
    for (const [pattern, answer] of routes) {
      if (typeof pattern === 'string' ? path.startsWith(pattern) : pattern.test(`${method} ${path}`)) {
        const value = typeof answer === 'function' ? answer({ method, path, init }) : answer
        if (value?.__raw) return value.__raw // a file: its own headers and blob
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  const reads = () => fetchMock.mock.calls.filter(([, init = {}]) => !init.method || init.method === 'GET')
    .map(([url]) => String(url).replace(/^.*\/api\/v1/, '').split('?')[0])
  return { fetchMock, writes, reads }
}

afterEach(() => {
  toasts.length = 0
  vi.unstubAllGlobals()
})

describe('HACCP helpers', () => {
  it('build the instant of the mill, refuse the future and keep the temperatures as decimal strings', () => {
    expect(instantOf('2026-11-25', '09:30')).toBe('2026-11-25T09:30')
    expect(instantOf('2026-11-25', '')).toBe('2026-11-25T12:00')
    expect(instantOf('25/11/2026', '09:30')).toBeNull()
    const now = new Date('2026-11-25T10:00:00+01:00')
    expect(isFuture('2026-11-26', '', now)).toBe(true)
    expect(isFuture('2026-11-25', '10:30', now)).toBe(true)
    expect(isFuture('2026-11-25', '09:59', now)).toBe(false)
    expect(isFuture('2026-11-24', '23:00', now)).toBe(false)
    expect(parseCelsius('18,5')).toBe('18.5')
    expect(parseCelsius('-2')).toBe('-2')
    expect(parseCelsius('18.55')).toBeNull()
    expect(parseCelsius('caldo')).toBeNull()
    expect(celsiusText('27.0')).toBe('27,0 °C')
  })
})

describe('HaccpPage', { timeout: 30_000 }, () => {
  it('shows the registers and records an entry with its structured values, then the KO warning opens the pre-filled non-conformity (H-01)', async () => {
    const proposal = { description: 'Acqua: esito non conforme (Rubinetto) del 20/11/2026.', opened_at: '2026-11-20T09:00:00+01:00',
      tank_ids: [5], lot_ids: [], entry_ids: [41] }
    const { writes } = server([
      ['/haccp/registers/', REGISTERS],
      [/^GET \/haccp\/entries\//, page([])],
      [/^POST \/haccp\/entries\//, () => [{ ...entry(), warnings: ['ko_without_nc'], nc_proposal: proposal }, 201]],
      [/^POST \/haccp\/non-conformities\//, () => [{ ...NC }, 201]],
      ['/storage-tanks/', [{ id: 5, code: 'B05', name: 'Botte 5', retired_at: null }]],
      ['/bottling/lots/', page([])],
    ])
    wrap(<HaccpPage user={office} />)
    expect(screen.getByRole('heading', { name: 'HACCP', level: 1 })).toBeInTheDocument()
    expect(['registers', 'non_conformities', 'documents', 'temperatures'].map((id) => screen.getByTestId(`haccp-tab-${id}`).textContent))
      .toEqual(['Registri', 'Non conformità', 'Documenti', 'Temperature'])
    const row = await screen.findByTestId('haccp-register-row-drinking_water')
    expect(row).toHaveTextContent('Obbligo')
    expect(row).toHaveTextContent('Da verificare')
    expect(screen.getByTestId('haccp-register-row-training')).toHaveTextContent('Nessuna attività recente')
    expect(screen.getByTestId('haccp-register-row-temperature')).toHaveTextContent('Buona prassi')

    fireEvent.click(within(row).getByTestId('haccp-register-open-drinking_water'))
    fireEvent.click(await screen.findByTestId('haccp-entry-new'))
    const flyout = await screen.findByTestId('haccp-entry-flyout')
    expect(within(flyout).getByTestId('haccp-entry-field-laboratory')).toBeInTheDocument()
    expect(within(flyout).getByTestId('haccp-entry-field-source')).toHaveTextContent('Pozzo')
    // nothing leaves without the laboratory and the outcome
    fireEvent.click(within(flyout).getByTestId('haccp-entry-save'))
    expect(await within(flyout).findAllByText('Obbligatorio.')).not.toHaveLength(0)
    expect(writes).toEqual([])

    fireEvent.change(within(flyout).getByTestId('haccp-entry-date'), { target: { value: '2026-11-20' } })
    fireEvent.change(within(flyout).getByTestId('haccp-entry-time'), { target: { value: '09:00' } })
    fireEvent.change(within(flyout).getByTestId('haccp-entry-area'), { target: { value: 'Rubinetto' } })
    fireEvent.change(within(flyout).getByTestId('haccp-entry-field-laboratory'), { target: { value: 'Lab Puglia' } })
    fireEvent.change(within(flyout).getByTestId('haccp-entry-field-source'), { target: { value: 'well' } })
    fireEvent.change(within(flyout).getByTestId('haccp-entry-outcome'), { target: { value: 'ko' } })
    await waitFor(() => expect(within(flyout).getByTestId('haccp-entry-tank')).toHaveTextContent('B05'))
    fireEvent.change(within(flyout).getByTestId('haccp-entry-tank'), { target: { value: '5' } })
    fireEvent.click(within(flyout).getByTestId('haccp-entry-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/haccp/entries/', form: false })
    expect(writes[0].body).toEqual({
      register: 'drinking_water', occurred_at: '2026-11-20T09:00', area: 'Rubinetto', values: { laboratory: 'Lab Puglia', source: 'well' },
      outcome: 'ko', operator_text: '', notes: '', tank_id: 5,
    })

    const warning = await screen.findByTestId('haccp-entry-ko-warning')
    fireEvent.click(within(warning).getByTestId('haccp-entry-open-nc'))
    const ncFlyout = await screen.findByTestId('haccp-nc-flyout')
    expect(within(ncFlyout).getByTestId('haccp-nc-description')).toHaveValue(proposal.description)
    expect(within(ncFlyout).getByTestId('haccp-nc-proposal')).toHaveTextContent('1 registrazione collegata')
    fireEvent.click(within(ncFlyout).getByTestId('haccp-nc-save'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1].body).toMatchObject({ description: proposal.description, tank_ids: [5], lot_ids: [], entry_ids: [41],
      opened_at: '2026-11-20T09:00' })
    await waitFor(() => expect(toasts.map((toast) => toast.title)).toContain('Non conformità 3/2026 aperta'))
  })

  it('sends an attachment as multipart and shows the server errors on their fields', async () => {
    const { writes } = server([
      ['/haccp/registers/', REGISTERS],
      [/^GET \/haccp\/entries\//, page([])],
      [/^POST \/haccp\/entries\//, () => [{ detail: 'Valori non validi.', code: 'invalid_values', errors: { laboratory: 'Al massimo 120 caratteri.' } }, 400]],
      ['/storage-tanks/', []],
    ])
    wrap(<HaccpPage user={office} />)
    fireEvent.click(await screen.findByTestId('haccp-register-open-drinking_water'))
    fireEvent.click(await screen.findByTestId('haccp-entry-new'))
    const flyout = await screen.findByTestId('haccp-entry-flyout')
    fireEvent.change(within(flyout).getByTestId('haccp-entry-field-laboratory'), { target: { value: 'Lab' } })
    fireEvent.change(within(flyout).getByTestId('haccp-entry-outcome'), { target: { value: 'ok' } })
    const file = new File(['%PDF-1.4'], 'rapporto.pdf', { type: 'application/pdf' })
    fireEvent.change(within(flyout).getByTestId('haccp-entry-attachment'), { target: { files: [file] } })
    fireEvent.click(within(flyout).getByTestId('haccp-entry-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].form).toBe(true)
    expect(writes[0].body.get('attachment').name).toBe('rapporto.pdf')
    expect(JSON.parse(writes[0].body.get('values'))).toEqual({ laboratory: 'Lab' })
    expect(writes[0].body.get('register')).toBe('drinking_water')
    expect(await within(flyout).findByText('Al massimo 120 caratteri.')).toBeInTheDocument()
    expect(within(flyout).getByTestId('haccp-entry-error')).toHaveTextContent('Controlla i dati del registro.')
  })

  it('refuses an entry in the future before sending it', async () => {
    const { writes } = server([['/haccp/registers/', REGISTERS], [/^GET \/haccp\/entries\//, page([])], ['/storage-tanks/', []]])
    wrap(<HaccpPage user={office} />)
    fireEvent.click(await screen.findByTestId('haccp-register-open-drinking_water'))
    fireEvent.click(await screen.findByTestId('haccp-entry-new'))
    const flyout = await screen.findByTestId('haccp-entry-flyout')
    fireEvent.change(within(flyout).getByTestId('haccp-entry-date'), { target: { value: '2999-01-01' } })
    fireEvent.change(within(flyout).getByTestId('haccp-entry-field-laboratory'), { target: { value: 'Lab' } })
    fireEvent.change(within(flyout).getByTestId('haccp-entry-outcome'), { target: { value: 'ok' } })
    fireEvent.click(within(flyout).getByTestId('haccp-entry-save'))
    expect(await within(flyout).findByText('La data non può essere futura.')).toBeInTheDocument()
    expect(writes).toEqual([])
  })

  it('voids an entry with its reason, and keeps the inactive registers closed to new entries', async () => {
    const { writes } = server([
      ['/haccp/registers/', REGISTERS],
      [/^GET \/haccp\/entries\//, page([entry({ outcome: 'ok', ko_without_nc: false, non_conformity: { id: 7, year: 2026, number: 3, status: 'open' } })])],
      [/^POST \/haccp\/entries\/41\/void\//, () => entry({ voided_at: '2026-11-25T10:00:00+01:00' })],
    ])
    wrap(<HaccpPage user={office} />)
    fireEvent.click(await screen.findByTestId('haccp-register-open-drinking_water'))
    const row = await screen.findByTestId('haccp-entry-row-41')
    expect(row).toHaveTextContent('Lab Puglia')
    expect(row).toHaveTextContent('Pozzo')
    expect(row).toHaveTextContent('NC 3/2026')
    fireEvent.click(within(row).getByTestId('haccp-entry-void'))
    const modal = await screen.findByTestId('haccp-void-modal')
    fireEvent.change(within(modal).getByTestId('haccp-void-reason'), { target: { value: 'no' } })
    fireEvent.click(within(modal).getByTestId('haccp-void-confirm'))
    expect(writes).toEqual([])
    fireEvent.change(within(modal).getByTestId('haccp-void-reason'), { target: { value: 'Registro sbagliato' } })
    fireEvent.click(within(modal).getByTestId('haccp-void-confirm'))
    await waitFor(() => expect(writes).toEqual([{ method: 'POST', path: '/haccp/entries/41/void/', body: { reason: 'Registro sbagliato' }, form: false }]))
    await waitFor(() => expect(toasts.map((toast) => toast.title)).toContain('Registrazione annullata'))

    fireEvent.click(screen.getByTestId('haccp-register-open-temperature'))
    expect(await screen.findByTestId('haccp-register-inactive')).toBeInTheDocument()
    expect(screen.queryByTestId('haccp-entry-new')).toBeNull()
    // a register kept by documents leads to their tab
    fireEvent.click(screen.getByTestId('haccp-register-open-training'))
    fireEvent.click(await screen.findByTestId('haccp-register-go-documents'))
    expect(screen.getByTestId('haccp-tab-documents')).toHaveAttribute('aria-selected', 'true')
  })
})

describe('non-conformities', { timeout: 30_000 }, () => {
  it('refuse to close without a corrective action (H-02) and show the DDT of their lots (H-04)', async () => {
    const { writes } = server([
      [/^GET \/haccp\/non-conformities\/7\//, NC],
      [/^POST \/haccp\/non-conformities\/7\/close\//, ({ init }) => (JSON.parse(init.body).corrective_action
        ? { ...NC, status: 'closed', corrective_action: JSON.parse(init.body).corrective_action, closed_at: '2026-11-25T11:00:00+01:00', closed_by: 'e2e.office' }
        : [{ detail: "Per chiudere serve l'azione correttiva.", code: 'corrective_action_required', field: 'corrective_action' }, 400])],
      ['/storage-tanks/', [{ id: 5, code: 'B05', name: 'Botte 5' }]],
      ['/bottling/lots/', page([{ id: 9, lot_code: 'L26-0003' }])],
    ])
    const onSaved = vi.fn()
    wrap(<NcFlyout user={office} ncId={7} onClose={vi.fn()} onSaved={onSaved} />)
    expect(await screen.findByTestId('haccp-nc-title')).toHaveTextContent('Non conformità 3/2026')
    const trace = screen.getByTestId('haccp-nc-trace-L26-0003')
    expect(within(trace).getByTestId('haccp-nc-ddt-12')).toHaveTextContent('44/2026')
    expect(within(trace).getByTestId('haccp-nc-ddt-12')).toHaveTextContent('C0002 · Bottega degli Ulivi')
    expect(within(trace).getByTestId('haccp-nc-ddt-12')).toHaveTextContent('150.00 L')

    fireEvent.click(screen.getByTestId('haccp-nc-close'))
    expect(await screen.findByTestId('haccp-nc-error')).toHaveTextContent("Per chiudere la non conformità serve l'azione correttiva.")
    expect(screen.getByTestId('haccp-nc-status')).toHaveTextContent('Aperta')
    expect(onSaved).not.toHaveBeenCalled()
    fireEvent.change(screen.getByTestId('haccp-nc-corrective'), { target: { value: 'Filtro sostituito e nuova analisi' } })
    fireEvent.click(screen.getByTestId('haccp-nc-close'))
    await waitFor(() => expect(screen.getByTestId('haccp-nc-status')).toHaveTextContent('Chiusa'))
    expect(writes.map((write) => write.body)).toEqual([{ corrective_action: '' }, { corrective_action: 'Filtro sostituito e nuova analisi' }])
    expect(onSaved).toHaveBeenCalledTimes(1)
    // closed: read only, the verification is next
    expect(screen.getByTestId('haccp-nc-corrective')).toHaveAttribute('readonly')
    expect(screen.queryByTestId('haccp-nc-close')).toBeNull()
    expect(screen.getByTestId('haccp-nc-verify')).toBeDisabled()
  })

  it('show the versions of their texts, newest first and without who (H-2)', async () => {
    const history = [
      { version: 1, event: 'opened', recorded_at: '2026-11-25T09:00:00+01:00', changed_fields: ['description'], description: 'Acqua: esito non conforme.',
        immediate_action: '', cause: '', corrective_action: '' },
      { version: 2, event: 'updated', recorded_at: '2026-11-25T10:00:00+01:00', changed_fields: ['cause'], description: 'Acqua: esito non conforme.',
        immediate_action: '', cause: 'Filtro intasato', corrective_action: '' },
    ]
    server([
      [/^GET \/haccp\/non-conformities\/7\//, { ...NC, cause: 'Filtro intasato', history }],
      ['/storage-tanks/', []],
      ['/bottling/lots/', page([])],
    ])
    wrap(<NcFlyout user={office} ncId={7} onClose={vi.fn()} onSaved={vi.fn()} />)
    const panel = await screen.findByTestId('haccp-nc-history')
    expect(panel).toHaveTextContent('Storico delle versioni (2)')
    fireEvent.click(within(panel).getByText('Storico delle versioni (2)'))
    const versions = within(panel).getAllByTestId(/^haccp-nc-version-/)
    expect(versions.map((node) => node.getAttribute('data-test-subj'))).toEqual(['haccp-nc-version-2', 'haccp-nc-version-1'])
    expect(versions[0]).toHaveTextContent('Versione 2')
    expect(versions[0]).toHaveTextContent('Modificati: Causa')
    expect(versions[0]).toHaveTextContent('Causa: Filtro intasato')
    expect(versions[1]).toHaveTextContent('Apertura')
    expect(versions[1]).not.toHaveTextContent('Filtro intasato')
    expect(panel).not.toHaveTextContent('e2e.office')
  })

  it('hide the history of a non-conformity never edited', async () => {
    server([
      [/^GET \/haccp\/non-conformities\/7\//, { ...NC, history: [{ version: 1, event: 'opened', recorded_at: NC.opened_at, changed_fields: ['description'],
        description: NC.description, immediate_action: '', cause: '', corrective_action: '' }] }],
      ['/storage-tanks/', []],
      ['/bottling/lots/', page([])],
    ])
    wrap(<NcFlyout user={office} ncId={7} onClose={vi.fn()} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('haccp-nc-title')).toBeInTheDocument()
    expect(screen.queryByTestId('haccp-nc-history')).toBeNull()
  })
})

describe('documents', { timeout: 30_000 }, () => {
  const DOCS = {
    count: 1, warning_days: 30, training: { count: 2, expired: 1, expiring: 0 },
    results: [{ id: 4, kind: 'moca_declaration', register_code: 'moca_suppliers', title: 'Dichiarazione tubazioni', issuer: '', document_number: '',
      version: '', valid_from: '2026-01-01', valid_to: '2026-12-05', status: 'expiring', days_left: 10, responsible: '', supplier: 'Inox Puglia',
      material: 'AISI 304', notes: '', file: null, created_by: 'e2e.office', created_at: '2026-11-25T09:00:00+01:00', voided_at: null, voided_by: null, void_reason: '' }],
  }
  const TRAINING = {
    count: 1, warning_days: 30,
    results: [{ id: 6, kind: 'training_certificate', register_code: 'training', title: 'Alimentarista', issuer: '', document_number: '', version: '',
      valid_from: '2026-03-01', valid_to: '2026-11-30', status: 'expiring', days_left: 5, responsible: '', supplier: '', material: '', notes: '',
      file: { id: 2, filename: 'attestato.pdf', content_type: 'application/pdf', size_bytes: 10 }, created_by: 'e2e.admin', created_at: '',
      voided_at: null, voided_by: null, void_reason: '', person_name: 'Mario Rossi', person_id: null, person_username: null, course: 'Alimentarista', hours: '8.0' }],
  }

  it('show the office the training certificates as counts only', async () => {
    const { reads } = server([['/haccp/documents/', DOCS]])
    wrap(<DocumentsTab user={office} />)
    const row = await screen.findByTestId('haccp-document-row-4')
    expect(within(row).getByTestId('haccp-document-status')).toHaveTextContent('Scade tra 10 giorni')
    expect(row).toHaveTextContent('Inox Puglia')
    expect(screen.getByTestId('haccp-training-counts')).toHaveTextContent('2 attestati in vigore: 1 scaduti, 0 in scadenza.')
    expect(screen.queryByTestId('haccp-training-table')).toBeNull()
    expect(screen.queryByTestId('haccp-training-new')).toBeNull()
    expect(reads()).not.toContain('/haccp/training/')
  })

  it('show a superseded document in the history only, with its successor (H-1)', async () => {
    const superseded = { ...DOCS.results[0], id: 3, title: 'Dichiarazione tubazioni 2025', status: 'superseded', superseded_at: '2026-11-20T10:00:00+01:00',
      superseded_by_id: 4, supersedes_ids: [] }
    const { fetchMock } = server([
      [/^GET \/haccp\/documents\/\?include_voided=true&include_superseded=true/, { ...DOCS, count: 2, results: [superseded, { ...DOCS.results[0], supersedes_ids: [3] }] }],
      [/^GET \/haccp\/documents\//, DOCS],
    ])
    wrap(<DocumentsTab user={office} />)
    expect(await screen.findByTestId('haccp-document-row-4')).toBeInTheDocument()
    expect(screen.queryByTestId('haccp-document-row-3')).toBeNull()
    expect(String(fetchMock.mock.calls[0][0])).toContain('include_voided=false&include_superseded=false')
    fireEvent.click(screen.getByTestId('haccp-documents-include-voided'))
    const row = await screen.findByTestId('haccp-document-row-3')
    expect(within(row).getByTestId('haccp-document-status')).toHaveTextContent('Sostituito')
    expect(within(row).getByTestId('haccp-document-superseded-by')).toHaveTextContent('Sostituito dal documento n. 4')
  })

  // a file of the protected archive: a blob: URL has the app's origin, so it is saved to disk with
  // the server's name, never opened in a tab (lib/download.js), whatever type it claims
  it('download the file of a document with the server\'s name, never opening it in a tab', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue({})
    const saved = []
    const made = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function recordClick() { saved.push(this.download) })
    const { createObjectURL, revokeObjectURL } = URL
    URL.createObjectURL = vi.fn((blob) => {
      made.push(blob)
      return 'blob:haccp'
    })
    URL.revokeObjectURL = vi.fn()
    try {
      const xhtml = '<html xmlns="http://www.w3.org/1999/xhtml"><script>alert(1)</script></html>'
      const { reads } = server([
        [/^GET \/haccp\/documents\/4\/file\/$/, { __raw: { ok: true, status: 200, json: async () => null, blob: async () => new Blob([xhtml], { type: 'text/xml' }),
          headers: new Headers({ 'Content-Type': 'text/xml', 'Content-Disposition': 'attachment; filename="dichiarazione-moca.xml"' }) } }],
        [/^GET \/haccp\/documents\//, { ...DOCS, results: [{ ...DOCS.results[0], file: { id: 3, filename: 'dichiarazione-moca.xml', content_type: 'text/xml', size_bytes: 80 } }] }],
      ])
      wrap(<DocumentsTab user={office} />)
      const row = await screen.findByTestId('haccp-document-row-4')
      fireEvent.click(within(row).getByTestId('haccp-document-download'))
      await waitFor(() => expect(saved).toEqual(['dichiarazione-moca.xml']))
      expect(reads()).toContain('/haccp/documents/4/file/')
      expect(open).not.toHaveBeenCalled()
      expect(made[0].type).toBe('application/octet-stream')
    } finally {
      open.mockRestore()
      click.mockRestore()
      URL.createObjectURL = createObjectURL
      URL.revokeObjectURL = revokeObjectURL
    }
  })

  it('show the administrators the certificates with the names, and record a new document', async () => {
    const { writes } = server([
      [/^GET \/haccp\/training\//, TRAINING],
      [/^GET \/haccp\/documents\//, DOCS],
      [/^POST \/haccp\/documents\//, () => [{ ...DOCS.results[0], id: 5, kind: 'self_control_plan', title: 'Piano di autocontrollo' }, 201]],
    ])
    wrap(<DocumentsTab user={admin} />)
    const training = await screen.findByTestId('haccp-training-row-6')
    expect(training).toHaveTextContent('Mario Rossi')
    expect(training).toHaveTextContent('Scade tra 5 giorni')
    expect(screen.queryByTestId('haccp-training-restricted')).toBeNull()

    fireEvent.click(screen.getByTestId('haccp-document-new'))
    const flyout = await screen.findByTestId('haccp-document-flyout')
    fireEvent.change(within(flyout).getByTestId('haccp-document-title'), { target: { value: 'Piano di autocontrollo' } })
    fireEvent.click(within(flyout).getByTestId('haccp-document-save'))
    // the plan wants its version and its date
    expect(within(flyout).getAllByText('Obbligatorio.')).toHaveLength(2)
    expect(writes).toEqual([])
    fireEvent.change(within(flyout).getByTestId('haccp-document-version'), { target: { value: '4' } })
    fireEvent.change(within(flyout).getByTestId('haccp-document-valid-from'), { target: { value: '2026-07-01' } })
    fireEvent.click(within(flyout).getByTestId('haccp-document-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ kind: 'self_control_plan', title: 'Piano di autocontrollo', version: '4', valid_from: '2026-07-01' })
    await waitFor(() => expect(toasts.map((toast) => toast.title)).toContain('Documento salvato: Piano di autocontrollo'))
  })
})

describe('temperatures', { timeout: 30_000 }, () => {
  it('lists the millings readings read only, with the cold limit, and the storage room', async () => {
    server([
      [/^GET \/haccp\/temperatures\//, { ...page([{ id: 1, line: { id: 1, code: 'L1', name: 'Linea 1' }, milling_batch_id: 3, ticket_id: 4, queue_number: 12,
        campaign: '2026/27', point: 'malaxer_paste', measured_at: '2026-11-25T09:00:00+01:00', celsius: '27.0', source: 'device', probe_ref: 'S1',
        voided_at: null, void_reason: '', at_or_above_cold_limit: true }]), cold_max_c: '27.0' }],
      [/^GET \/haccp\/entries\//, page([])],
      ['/haccp/registers/', REGISTERS],
      ['/admin-policy/haccp/', { haccp_retention_years: 5, haccp_expiry_warning_days: 30, haccp_storage_min_celsius: '12.0', haccp_storage_max_celsius: null }],
    ])
    wrap(<TemperaturesTab user={office} />)
    const row = await screen.findByTestId('haccp-temperature-row-1')
    expect(row).toHaveTextContent('Pasta in gramola')
    expect(row).toHaveTextContent('Partita n. 12 (2026/27)')
    expect(row).toHaveTextContent('Sonda')
    expect(within(row).getByTestId('haccp-temperature-value')).toHaveTextContent('27,0 °C')
    expect(screen.getByTestId('haccp-cold-limit')).toHaveTextContent('sotto 27,0 °C')
    expect(screen.getByTestId('haccp-room-thresholds')).toHaveTextContent('minima 12,0 °C, massima —')
    expect(screen.getByTestId('haccp-room-inactive')).toBeInTheDocument()
  })
})

describe('HaccpPolicyPanel', { timeout: 30_000 }, () => {
  const POLICY = { haccp_retention_years: 5, haccp_expiry_warning_days: 30, haccp_storage_min_celsius: null, haccp_storage_max_celsius: null,
    updated_at: null, updated_by_username: null }
  const RETENTION = { retention_years: 5, cutoff: '2021-11-25', entries: 3, held_by_open_non_conformities: 1, non_conformities: 0, documents: 2,
    automatic_purge: false }

  it('renders nothing for the other roles', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    for (const role of ['tablet', 'forklift', 'viewer']) {
      const { container, unmount } = wrap(<HaccpPolicyPanel user={{ role }} onSaved={vi.fn()} />)
      expect(container).toBeEmptyDOMElement()
      unmount()
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('saves the section, the registers and asks before switching an obligation off', async () => {
    let patched = 0
    const { writes } = server([
      [/^GET \/admin-policy\/haccp\//, POLICY],
      [/^PATCH \/admin-policy\/haccp\//, ({ init }) => {
        const body = JSON.parse(init.body)
        if (body.haccp_storage_min_celsius === '25') {
          return [{ detail: 'Regole HACCP non valide.', code: 'invalid_policy', errors: { haccp_storage_min_celsius: 'La minima deve essere sotto la massima.' } }, 400]
        }
        return { ...POLICY, ...body, updated_by_username: 'e2e.admin', updated_at: '2026-11-25T10:00:00+01:00' }
      }],
      [/^GET \/haccp\/registers\//, REGISTERS],
      [/^PATCH \/haccp\/registers\/2\//, ({ init }) => {
        patched += 1
        return JSON.parse(init.body).acknowledge ? { ...REGISTERS[1], is_active: false }
          : [{ detail: 'Confermi?', code: 'confirmation_required', warnings: ['obligation_deactivated'] }, 409]
      }],
      [/^PATCH \/haccp\/registers\/8\//, () => ({ ...REGISTERS[2], is_active: true, expected_frequency_days: 7 })],
      [/^GET \/haccp\/retention\//, RETENTION],
    ])
    const onSaved = vi.fn()
    wrap(<HaccpPolicyPanel user={admin} onSaved={onSaved} />)
    expect(await screen.findByTestId('policy-haccp-retention-years')).toHaveValue(5)
    expect(await screen.findByTestId('policy-haccp-retention-counts')).toHaveTextContent('3 registrazioni')
    expect(screen.getByTestId('policy-haccp-retention-counts')).toHaveTextContent('1 registrazione trattenuta da una non conformità aperta')
    expect(screen.getByTestId('policy-haccp-save')).toBeDisabled()

    fireEvent.change(screen.getByTestId('policy-haccp-storage-min'), { target: { value: '25' } })
    fireEvent.click(screen.getByTestId('policy-haccp-save'))
    expect(await screen.findByText('La minima deve essere sotto la massima.')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('policy-haccp-storage-min'), { target: { value: '12,5' } })
    fireEvent.change(screen.getByTestId('policy-haccp-storage-max'), { target: { value: '20' } })
    fireEvent.click(screen.getByTestId('policy-haccp-save'))
    expect(await screen.findByTestId('policy-haccp-saved')).toBeInTheDocument()
    expect(writes.filter((write) => write.path === '/admin-policy/haccp/').map((write) => write.body)).toEqual([
      { haccp_storage_min_celsius: '25' },
      { haccp_storage_min_celsius: '12.5', haccp_storage_max_celsius: '20' },
    ])
    expect(onSaved).toHaveBeenCalledTimes(1)

    // a good practice: switched on with its frequency
    fireEvent.click(screen.getByTestId('policy-haccp-register-active-temperature'))
    fireEvent.change(screen.getByTestId('policy-haccp-register-frequency-temperature'), { target: { value: '7' } })
    fireEvent.click(screen.getByTestId('policy-haccp-register-save-temperature'))
    await waitFor(() => expect(writes.some((write) => write.path === '/haccp/registers/8/')).toBe(true))
    expect(writes.find((write) => write.path === '/haccp/registers/8/').body).toEqual({ is_active: true, expected_frequency_days: 7 })

    // an obligation: the server asks, the modal confirms
    fireEvent.click(screen.getByTestId('policy-haccp-register-active-training'))
    fireEvent.click(screen.getByTestId('policy-haccp-register-save-training'))
    const modal = await screen.findByTestId('policy-haccp-confirm-modal')
    fireEvent.click(within(modal).getByTestId('policy-haccp-confirm'))
    await waitFor(() => expect(patched).toBe(2))
    expect(writes.filter((write) => write.path === '/haccp/registers/2/').map((write) => write.body)).toEqual([
      { is_active: false }, { is_active: false, acknowledge: true },
    ])
  })
})

describe('the office toasts of the HACCP documents (H-03)', () => {
  const t = i18n.t.bind(i18n)

  it('are generic, with counts only, and open the documents tab', () => {
    expect(staffToast({ event: 'haccp.document_expired', count: 1, document_ids: [6] }, t)).toEqual({
      kind: 'warning', title: 'Documenti HACCP scaduti', message: "Documenti dell'autocontrollo scaduti: 1", link: { path: '/haccp?tab=documents' },
    })
    expect(staffToast({ event: 'haccp.document_expiring', count: 2 }, t)).toMatchObject({ kind: 'info', message: "Documenti dell'autocontrollo in scadenza: 2" })
    expect(staffLink({ event: 'haccp.document_expired' })).toEqual({ path: '/haccp?tab=documents' })
    const summary = SUMMARY_COUNTS.find((item) => item.key === 'haccp_documents')
    expect(summary.link).toEqual({ path: '/haccp?tab=documents' })
    expect(ROUTES.map((route) => pathFor(route.id))).toContain('/haccp')
    expect(t('staff_alerts.summary.haccp_documents', { count: 3 })).toBe('Documenti HACCP: 3')
    // the states without plural forms keep their one text whatever the days
    expect(t('haccp.document_status.expired', { count: 3 })).toBe('Scaduto')
    expect(t('haccp.document_status.voided', { count: 0 })).toBe('Annullato')
  })
})

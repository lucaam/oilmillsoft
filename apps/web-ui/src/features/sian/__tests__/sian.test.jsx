import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../notifications/NotificationProvider', () => import('../../../test/toasts'))

import ReconciliationPage from '../../../pages/ReconciliationPage'
import SianCodesTab from '../SianCodesTab'
import SianDeadlinesPanel from '../SianDeadlinesPanel'
import SianPolicyPanel from '../SianPolicyPanel'
import SianSubjectCodeField from '../SianSubjectCodeField'
import SianSubmissionsTab from '../SianSubmissionsTab'
import { TankCapacityKgCell } from '../TankCapacityKg'
import { renderUi } from '../../../test/renderUi'
import { clearToasts, findToast } from '../../../test/toasts'

// The SIAN deadlines of the dashboard, the `sian`
// section of the administrative rules, the submissions with the download, the upload and the
// outcome, the codes of the superuser, the customer's subject code, the tank's capacity in kg and
// the SIAN actions of the reconciliation.
const admin = { role: 'admin', username: 'e2e.admin', policy_roles: { sian_confirm_roles: 'admins' } }
const office = { role: 'office', username: 'e2e.office', policy_roles: { sian_confirm_roles: 'admins' } }
const superuser = { role: 'superuser', username: 'admin', policy_roles: {} }
const response = (body, status = 200, headers = {}) => ({
  ok: status < 400, status, headers: new Headers(headers), json: async () => body, blob: async () => new Blob(['PK'], { type: 'application/zip' }),
})

function server(routes) {
  const writes = []
  const reads = []
  const fetchMock = vi.fn(async (url, init = {}) => {
    const full = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method === 'GET') reads.push(full)
    else writes.push({ method, path: full, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body ?? null, headers: init.headers ?? {} })
    for (const [pattern, answer] of routes) {
      if (pattern.test(`${method} ${full}`)) {
        const value = typeof answer === 'function' ? answer({ method, path: full, init }) : answer
        if (value && value.__raw) return value.__raw
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, writes, reads }
}

function Where() {
  const location = useLocation()
  return <div data-test-subj="where">{`${location.pathname}${location.search}`}</div>
}
const wrap = (node, path = '/') => renderUi(<Routes><Route path="*" element={<>{node}<Where /></>} /></Routes>, { route: path })

afterEach(() => {
  clearToasts()
  vi.unstubAllGlobals()
})

describe('SianDeadlinesPanel', () => {
  it('shows the registrations due soon and overdue, each linking the registry', async () => {
    server([[/^GET \/sian\/deadlines\//, { due_soon: 2, overdue: 1, due_warning_days: 2, day: '2026-11-25' }]])
    wrap(<SianDeadlinesPanel user={office} />, '/dashboard')
    expect(await screen.findByTestId('sian-deadlines-due-soon')).toHaveTextContent('2')
    expect(screen.getByTestId('sian-deadlines-due-soon')).toHaveTextContent('entro 2 giorni')
    expect(screen.getByTestId('sian-deadlines-overdue')).toHaveTextContent('1')
    fireEvent.click(screen.getByTestId('sian-deadlines-open-overdue'))
    expect(screen.getByTestId('where')).toHaveTextContent('/sian_registry?tab=all&due=overdue')
    fireEvent.click(screen.getByTestId('sian-deadlines-open-due-soon'))
    expect(screen.getByTestId('where')).toHaveTextContent('/sian_registry?tab=all&due=soon')
  })

  it('says a failed read is a failure, never "no deadline"', async () => {
    server([[/^GET \/sian\/deadlines\//, [{ detail: 'boom' }, 500]]])
    wrap(<SianDeadlinesPanel user={office} />)
    expect(await screen.findByTestId('sian-deadlines-error')).toBeInTheDocument()
    expect(screen.queryByTestId('sian-deadlines-due-soon')).toBeNull()
  })
})

const POLICY = {
  sian_confirm_roles: 'admins', sian_four_eyes: false, sian_rettifica_four_eyes: true, sian_due_warning_days: 2,
  sian_check_policies: { chronological_order: 'block' }, sian_export_adapter: 'provisional_csv_v0', sian_establishment_code: '',
  sian_operator_cuaa: '', sian_registry_start_date: null, sian_default_origin_code: '1', updated_at: '2026-11-20T10:00:00+01:00',
  updated_by: 'e2e.admin', sian_reg_days: 6,
  checks: [
    { code: 'code_valid', default: 'block', fixed: true, severity: 'block' },
    { code: 'needs_review', default: 'warn', fixed: true, severity: 'warn' },
    { code: 'chronological_order', default: 'warn', fixed: false, severity: 'block' },
    { code: 'deadline', default: 'warn', fixed: false, severity: 'warn' },
    { code: 'document_required', default: 'by_code', fixed: false, severity: 'by_code' },
  ],
  adapters: [{ code: 'provisional_csv_v0', version: '0', official: false, description: 'Formato provvisorio' }],
  categories: [], origin_codes: ['1', '2', '13'],
}

describe('SianPolicyPanel', () => {
  it('shows the fixed checks read-only and saves only what changed', async () => {
    const onSaved = vi.fn()
    const { writes } = server([
      [/^GET \/admin-policy\/sian\//, POLICY],
      [/^PATCH \/admin-policy\/sian\//, ({ init }) => ({ ...POLICY, ...JSON.parse(init.body) })],
    ])
    wrap(<SianPolicyPanel user={admin} onSaved={onSaved} />)
    expect(await screen.findByTestId('policy-sian-check-code_valid-fixed')).toHaveTextContent('Blocco')
    expect(screen.queryByTestId('policy-sian-check-code_valid')).toBeNull()
    expect(screen.getByTestId('policy-sian-check-chronological_order')).toHaveValue('block')
    expect(screen.getByTestId('policy-sian-check-document_required')).toHaveTextContent('Predefinito: Secondo il codice')
    // the export format by its name, never its code
    expect(screen.getByTestId('policy-sian-adapter')).toHaveTextContent('CSV per la revisione e l\'inserimento a mano · Provvisorio')
    expect(screen.getByTestId('policy-sian-adapter')).not.toHaveTextContent('provisional_csv_v0')
    expect(screen.getByTestId('policy-sian-save')).toBeDisabled()
    fireEvent.change(screen.getByTestId('policy-sian-roles'), { target: { value: 'staff' } })
    fireEvent.click(screen.getByTestId('policy-sian-four-eyes'))
    fireEvent.change(screen.getByTestId('policy-sian-check-deadline'), { target: { value: 'block' } })
    fireEvent.change(screen.getByTestId('policy-sian-check-chronological_order'), { target: { value: '' } })
    fireEvent.change(screen.getByTestId('policy-sian-due-days'), { target: { value: '4' } })
    fireEvent.click(screen.getByTestId('policy-sian-save'))
    expect(await screen.findByTestId('policy-sian-saved')).toBeInTheDocument()
    expect(writes[0].body).toEqual({
      sian_confirm_roles: 'staff', sian_four_eyes: true, sian_due_warning_days: 4, sian_check_policies: { deadline: 'block' },
    })
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('shows the errors per field of an invalid policy', async () => {
    server([
      [/^GET \/admin-policy\/sian\//, POLICY],
      [/^PATCH \/admin-policy\/sian\//, [{ detail: 'Regole SIAN non valide.', code: 'invalid_policy',
        errors: { sian_operator_cuaa: 'CUAA del frantoio: 16 caratteri (codice fiscale) o 11 cifre (partita IVA).' } }, 400]],
    ])
    const onSaved = vi.fn()
    wrap(<SianPolicyPanel user={admin} onSaved={onSaved} />)
    fireEvent.change(await screen.findByTestId('policy-sian-operator-cuaa'), { target: { value: '123' } })
    fireEvent.click(screen.getByTestId('policy-sian-save'))
    expect(await screen.findByText('CUAA del frantoio: 16 caratteri (codice fiscale) o 11 cifre (partita IVA).')).toBeInTheDocument()
    expect(screen.getByTestId('policy-sian-save-error')).toBeInTheDocument()
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('says who changed the rules last, and only the date without an author', async () => {
    server([[/^GET \/admin-policy\/sian\//, POLICY]])
    const { unmount } = wrap(<SianPolicyPanel user={admin} />)
    expect(await screen.findByTestId('policy-sian-updated')).toHaveTextContent(/da e2e\.admin$/)
    unmount()
    server([[/^GET \/admin-policy\/sian\//, { ...POLICY, updated_by: null }]])
    wrap(<SianPolicyPanel user={admin} />)
    const updated = await screen.findByTestId('policy-sian-updated')
    expect(updated).toHaveTextContent(/^Ultima modifica il /)
    expect(updated).not.toHaveTextContent('—')
  })

  it('is read-only for the office', async () => {
    server([[/^GET \/admin-policy\/sian\//, POLICY]])
    wrap(<SianPolicyPanel user={office} />)
    expect(await screen.findByTestId('policy-sian-readonly')).toBeInTheDocument()
    expect(screen.getByTestId('policy-sian-roles')).toBeDisabled()
    expect(screen.getByTestId('policy-sian-measured-tolerance')).toBeDisabled()
    expect(screen.queryByTestId('policy-sian-save')).toBeNull()
  })

  it('saves the tolerance of the oil measured as the decimal text the server takes', async () => {
    const { writes } = server([
      [/^GET \/admin-policy\/sian\//, { ...POLICY, sian_measured_tolerance_percent: '0.00' }],
      [/^PATCH \/admin-policy\/sian\//, ({ init }) => ({ ...POLICY, ...JSON.parse(init.body) })],
    ])
    wrap(<SianPolicyPanel user={admin} />)
    const input = await screen.findByTestId('policy-sian-measured-tolerance')
    expect(input).toHaveValue('0,00')
    fireEvent.change(input, { target: { value: '1,5' } })
    fireEvent.click(screen.getByTestId('policy-sian-save'))
    expect(await screen.findByTestId('policy-sian-saved')).toBeInTheDocument()
    expect(writes[0].body).toEqual({ sian_measured_tolerance_percent: '1.5' })
  })

  it('shows the refusal of the tolerance under it', async () => {
    server([
      [/^GET \/admin-policy\/sian\//, { ...POLICY, sian_measured_tolerance_percent: '0.00' }],
      [/^PATCH \/admin-policy\/sian\//, [{ detail: 'Regole SIAN non valide.', code: 'invalid_policy',
        errors: { sian_measured_tolerance_percent: 'Una percentuale da 0 a 100, al massimo 2 decimali.' } }, 400]],
    ])
    wrap(<SianPolicyPanel user={admin} />)
    fireEvent.change(await screen.findByTestId('policy-sian-measured-tolerance'), { target: { value: '100.5' } })
    fireEvent.click(screen.getByTestId('policy-sian-save'))
    const input = await screen.findByTestId('policy-sian-measured-tolerance')
    await waitFor(() => expect(input).toHaveAttribute('aria-invalid', 'true'))
    expect(screen.getByText('Una percentuale da 0 a 100, al massimo 2 decimali.')).toBeInTheDocument()
  })
})

const SUBMISSION = {
  id: 3, adapter: 'provisional_csv_v0', adapter_version: '0', official: false, status: 'generated', filename: 'sian-stabilimento-20261125-0900-3.zip',
  sha256: 'ab'.repeat(32), line_count: 2, created_at: '2026-11-25T09:00:00+01:00', created_by: 'e2e.admin', uploaded_at: null, uploaded_by: null,
  outcome_imported_at: null, outcome_imported_by: null, outcome_status: '', outcome_sha256: '', counts: { exported: 2, accepted: 0, accepted_with_errors: 0, rejected: 0 },
}
const exported = (id) => ({ id, status: 'exported', code: { code: 'T0A' }, customer: { id: 7, customer_number: 'F2ADM401', name: 'Fase Collaudo A' },
  operation_date: '2026-11-24', oil_kg: '48.00', oil_liters: null })

describe('SianSubmissionsTab', () => {
  it('downloads the ZIP through the API, then marks it uploaded after a confirmation', async () => {
    let current = SUBMISSION
    const { writes, reads } = server([
      [/^GET \/sian\/submissions\/3\/file\//, { __raw: response(null, 200, { 'Content-Disposition': 'attachment; filename="sian-stabilimento-20261125-0900-3.zip"' }) }],
      [/^GET \/sian\/submissions\/\?/, () => ({ count: 1, next: null, previous: null, results: [current] })],
      [/^POST \/sian\/submissions\/3\/uploaded\//, () => {
        current = { ...SUBMISSION, status: 'uploaded', uploaded_at: '2026-11-25T09:30:00+01:00', uploaded_by: 'e2e.admin' }
        return current
      }],
    ])
    const createObjectURL = vi.fn(() => 'blob:sian')
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    wrap(<SianSubmissionsTab user={admin} />)
    const row = await screen.findByTestId('sian-submission-row-3')
    expect(within(row).getByTestId('sian-submission-status-3')).toHaveTextContent('Generato')
    expect(within(row).queryByTestId('sian-outcome-import')).toBeNull() // not uploaded yet
    fireEvent.click(within(row).getByTestId('sian-submission-download'))
    await waitFor(() => expect(click).toHaveBeenCalled())
    expect(reads).toContain('/sian/submissions/3/file/')
    expect(createObjectURL).toHaveBeenCalled()
    fireEvent.click(within(row).getByTestId('sian-submission-uploaded'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(within(screen.getByTestId('sian-submission-row-3')).getByTestId('sian-submission-status-3')).toHaveTextContent('Caricato sul portale'))
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/sian/submissions/3/uploaded/' })
    expect(writes[0].headers['Idempotency-Key']).toBeTruthy()
    expect(within(screen.getByTestId('sian-submission-row-3')).getByTestId('sian-outcome-import')).toBeInTheDocument()
  })

  it('imports the outcome line by line, the accepted one with its SIAN number', async () => {
    const uploaded = { ...SUBMISSION, status: 'uploaded', uploaded_at: '2026-11-25T09:30:00+01:00' }
    const { writes } = server([
      [/^GET \/sian\/submissions\/\?/, { count: 1, next: null, previous: null, results: [uploaded] }],
      [/^GET \/sian\/operations\/\?submission_id=3/, { count: 2, next: null, previous: null, results: [exported(11), exported(12)] }],
      [/^POST \/sian\/submissions\/3\/outcome\//, { submission: { ...uploaded, status: 'outcome_imported' }, counts: { accepted: 1, accepted_with_errors: 0, rejected: 1, processing: 0 }, revision_ids: [21] }],
    ])
    wrap(<SianSubmissionsTab user={admin} />)
    fireEvent.click(await screen.findByTestId('sian-outcome-import'))
    const modal = await screen.findByTestId('sian-outcome-modal')
    await within(modal).findByTestId('sian-outcome-row-11')
    fireEvent.change(within(modal).getByTestId('sian-outcome-row-11-outcome'), { target: { value: 'accepted' } })
    fireEvent.change(within(modal).getByTestId('sian-outcome-row-12-outcome'), { target: { value: 'rejected' } })
    fireEvent.change(within(modal).getByTestId('sian-outcome-row-12-message'), { target: { value: 'Botte sconosciuta' } })
    fireEvent.click(within(modal).getByTestId('sian-outcome-save'))
    expect(await within(modal).findByTestId('sian-outcome-error')).toHaveTextContent('numero dell\'operazione SIAN')
    expect(writes).toEqual([])
    fireEvent.change(within(modal).getByTestId('sian-outcome-row-11-number'), { target: { value: '2026/000123' } })
    fireEvent.click(within(modal).getByTestId('sian-outcome-save'))
    await waitFor(() => expect(screen.queryByTestId('sian-outcome-modal')).toBeNull())
    expect(writes[0].body).toEqual({ lines: [
      { operation_id: 11, outcome: 'accepted', sian_operation_number: '2026/000123' },
      { operation_id: 12, outcome: 'rejected', message: 'Botte sconosciuta' },
    ] })
    expect(writes[0].headers['Idempotency-Key']).toBeTruthy()
    await findToast('Nuove revisioni in bozza: 1.', 'green')
  })

  it('sends the outcome file as multipart and shows a line that is not in the submission', async () => {
    const uploaded = { ...SUBMISSION, status: 'uploaded' }
    const { writes } = server([
      [/^GET \/sian\/submissions\/\?/, { count: 1, next: null, previous: null, results: [uploaded] }],
      [/^GET \/sian\/operations\/\?submission_id=3/, { count: 1, next: null, previous: null, results: [exported(11)] }],
      [/^POST \/sian\/submissions\/3\/outcome\//, [{ detail: 'Una riga degli esiti non appartiene all\'invio.', code: 'outcome_line_unknown', operation_id: 99 }, 400]],
    ])
    wrap(<SianSubmissionsTab user={admin} />)
    fireEvent.click(await screen.findByTestId('sian-outcome-import'))
    const modal = await screen.findByTestId('sian-outcome-modal')
    fireEvent.click(within(modal).getByLabelText(/File degli esiti \(esiti.csv\)/))
    const file = new File(['id_riga;revisione;esito;numero_operazione_sian;messaggio\n99;0;ACQUISITA;1;\n'], 'esiti.csv', { type: 'text/csv' })
    fireEvent.change(within(modal).getByTestId('sian-outcome-file'), { target: { files: [file] } })
    fireEvent.click(within(modal).getByTestId('sian-outcome-save'))
    expect(await within(modal).findByTestId('sian-outcome-error')).toHaveTextContent('(#99)')
    expect(writes[0].body).toBeInstanceOf(FormData)
    expect(writes[0].body.get('file').name).toBe('esiti.csv')
  })

  it('shows the office the files without the actions of the policy', async () => {
    server([[/^GET \/sian\/submissions\/\?/, { count: 1, next: null, previous: null, results: [SUBMISSION] }]])
    wrap(<SianSubmissionsTab user={office} />)
    const row = await screen.findByTestId('sian-submission-row-3')
    expect(within(row).getByTestId('sian-submission-lines')).toBeInTheDocument()
    expect(within(row).queryByTestId('sian-submission-download')).toBeNull()
    expect(within(row).queryByTestId('sian-submission-uploaded')).toBeNull()
  })
})

const CODE = { id: 1, code: 'T0A', description: 'Carico di olive', unit: 'kg', requires_tank: false, requires_lot: false, requires_document: false,
  requires_category_end: false, third_party: true, valid_from: '2026-07-01', valid_to: null, verified: false, source: 'Guida v6 §8.13' }

describe('SianSubmissionsTab: the pages of the files', () => {
  it('asks the server for the next page', async () => {
    const files = (from) => Array.from({ length: 25 }, (_, index) => ({ ...SUBMISSION, id: from + index }))
    const { reads } = server([
      [/^GET \/sian\/submissions\/\?/, ({ path }) => ({ count: 30, next: null, previous: null,
        results: new URLSearchParams(path.split('?')[1]).get('page') === '2' ? files(200).slice(0, 5) : files(100) })],
    ])
    wrap(<SianSubmissionsTab user={admin} />)
    await screen.findByTestId('sian-submission-row-100')
    fireEvent.click(screen.getByRole('button', { name: 'Pagina 2' }))
    expect(await screen.findByTestId('sian-submission-row-204')).toBeInTheDocument()
    expect(Object.fromEntries(new URLSearchParams(reads.filter((path) => path.startsWith('/sian/submissions/?')).at(-1).split('?')[1])))
      .toMatchObject({ page: '2', page_size: '25' })
    expect(screen.queryByTestId('sian-submission-row-100')).toBeNull()
  })
})

describe('SianCodesTab', () => {
  it('lets the superuser verify a code, sending only what changed', async () => {
    const onChanged = vi.fn()
    const { writes } = server([[/^PATCH \/sian\/codes\/1\//, { ...CODE, verified: true }]])
    wrap(<SianCodesTab user={superuser} codes={[CODE]} loading={false} error="" onChanged={onChanged} />)
    expect(screen.getByTestId('sian-code-verified-1')).toHaveTextContent('Da verificare')
    fireEvent.click(screen.getByTestId('sian-code-edit'))
    const modal = await screen.findByTestId('sian-code-modal')
    expect(within(modal).getByTestId('sian-code-save')).toBeDisabled()
    fireEvent.click(within(modal).getByTestId('sian-code-verified'))
    fireEvent.click(within(modal).getByTestId('sian-code-save'))
    expect(await screen.findByTestId('sian-code-saved')).toHaveTextContent('Codice T0A salvato.')
    expect(writes[0].body).toEqual({ verified: true })
    expect(onChanged).toHaveBeenCalled()
  })

  it('is read-only for the administrators and the office', () => {
    server([])
    wrap(<SianCodesTab user={admin} codes={[CODE]} loading={false} error="" />)
    expect(screen.getByTestId('sian-codes-readonly')).toBeInTheDocument()
    expect(screen.queryByTestId('sian-code-edit')).toBeNull()
  })
})

describe('the customer\'s subject code and the tank\'s capacity in kg', () => {
  it('saves the subject code with its own PUT, letters and digits only', async () => {
    const { writes } = server([[/^PUT \/customers\/7\/sian-subject\//, { customer_id: 7, customer_number: 'C7', sian_subject_code: 'SOG1' }]])
    wrap(<SianSubjectCodeField customer={{ id: 7 }} user={office} />)
    expect(screen.getByTestId('sian-subject-code-state')).toHaveTextContent('Inserisci il codice')
    fireEvent.change(screen.getByTestId('sian-subject-code-input'), { target: { value: 'SOG 1' } })
    expect(screen.getByTestId('sian-subject-code-save')).toBeDisabled()
    fireEvent.change(screen.getByTestId('sian-subject-code-input'), { target: { value: 'SOG1' } })
    fireEvent.click(screen.getByTestId('sian-subject-code-save'))
    expect(await screen.findByTestId('sian-subject-code-saved')).toBeInTheDocument()
    expect(screen.getByTestId('sian-subject-code-state')).toHaveTextContent('Codice attuale: SOG1')
    expect(writes[0]).toMatchObject({ method: 'PUT', body: { sian_subject_code: 'SOG1' } })
  })

  it('is not shown to a role without sian.edit', () => {
    server([])
    wrap(<SianSubjectCodeField customer={{ id: 7 }} user={{ role: 'viewer' }} />)
    expect(screen.queryByTestId('sian-subject-code')).toBeNull()
  })

  it('changes the capacity in kg of a tank with a PATCH, two decimals', async () => {
    const onSaved = vi.fn()
    const { writes } = server([[/^PATCH \/storage-tanks\/4\//, { id: 4, code: 'S9', capacity_kg: '916.50' }]])
    wrap(<TankCapacityKgCell tank={{ id: 4, code: 'S9', capacity_kg: null }} user={office} onSaved={onSaved} />)
    expect(screen.getByTestId('tanks-capacity-kg-S9')).toHaveTextContent('—')
    fireEvent.click(screen.getByTestId('tanks-capacity-kg-edit'))
    const modal = await screen.findByTestId('sian-tank-capacity-modal')
    fireEvent.change(within(modal).getByTestId('sian-tank-capacity-input'), { target: { value: '1.234' } })
    expect(within(modal).getByTestId('sian-tank-capacity-save')).toBeDisabled()
    fireEvent.change(within(modal).getByTestId('sian-tank-capacity-input'), { target: { value: '916,5' } })
    fireEvent.click(within(modal).getByTestId('sian-tank-capacity-save'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(writes[0].body).toEqual({ capacity_kg: '916.50' })
  })
})

describe('the SIAN in the reconciliation', () => {
  const partita = {
    ticket_id: 40, queue_number: 12, campaign: { id: 3, label: '2026/27' }, customer: { id: 7, customer_number: 'F2ADM401', full_name: 'Fase Collaudo A' },
    milling_date: '2026-11-24', olives_kg: '333.50', oil_kg: '48.00', oil_corrected: false,
    sian: { available: true, source_key: 'batch:5:T0A', operation_id: 11, status: 'draft', draft_kg: '48.00', confirmed_kg: null, exported_kg: null, accepted_kg: null },
    credit_id: null, amount_due: null, amount_estimated: false, paid: '0.00', certified: '0.00', amount_to_certify: null, oil_value: '0.00',
    certification_missing: '0.00', certification_delay_days: null, items: [],
  }
  const item = (code, details, actions = ['create_sian_draft', 'open_sian_line', 'record_manual_sian', 'close']) => ({
    id: 90, code, severity: 'warning', status: 'open', campaign: { id: 3, label: '2026/27' }, customer: { id: 7, customer_number: 'F2ADM401', full_name: 'Fase Collaudo A' },
    ticket: { id: 40, queue_number: 12 }, payment: null, document: null, sale: null, details, age_days: 0, actions,
  })

  it('shows the kg and the state the registry has for the partita, with its link', async () => {
    server([[/^GET \/reconciliation\/partite\//, { count: 1, page: 1, page_size: 25, results: [partita], sian_available: true, campaign: { id: 3, label: '2026/27' }, campaigns: [] }]])
    wrap(<ReconciliationPage user={office} />, '/reconciliation')
    const cell = await screen.findByTestId('recon-cell-sian')
    expect(within(cell).getByTestId('recon-sian-kg')).toHaveTextContent('48 kg')
    expect(within(cell).getByTestId('recon-sian-status')).toHaveTextContent('Bozza')
    fireEvent.click(within(cell).getByTestId('recon-sian-open'))
    expect(screen.getByTestId('where')).toHaveTextContent('/sian_registry?tab=all&ticket_id=40&operation=11')
  })

  it('lets the administrator create the draft of a milling without a registration (a rebuild of its partita)', async () => {
    const { writes } = server([
      [/^GET \/reconciliation\/items\//, { count: 1, page: 1, page_size: 25, results: [item('MILLING_WITHOUT_SIAN', { batch_id: 5, oil_kg: '48.00', source_key: 'batch:5:T0A' })], sian_available: true }],
      [/^POST \/sian\/operations\/rebuild\//, [{ created: 1, existing: 0, skipped: 0, operation_ids: [11] }, 202]],
    ])
    wrap(<ReconciliationPage user={admin} />, '/reconciliation?tab=items')
    const row = await screen.findByTestId('recon-item-row-90')
    expect(row).toHaveTextContent('olio 48 kg senza registrazione')
    fireEvent.click(within(row).getByTestId('recon-action-create_sian_draft'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/sian/operations/rebuild/', body: { ticket_id: 40 } })
    await findToast('Bozze SIAN della partita: create 1, già presenti 0.', 'green')
  })

  it('records by hand on the item\'s source key, and opens the line of a mismatch', async () => {
    const { writes } = server([
      [/^GET \/reconciliation\/items\//, { count: 1, page: 1, page_size: 25, results: [item('SIAN_OIL_MISMATCH', {
        batch_id: 5, oil_kg: '48.50', registered_kg: '48.00', operation_id: 21, source_key: 'batch:5:T0A' })], sian_available: true }],
      [/^POST \/sian\/operations\/manual\//, [{ id: 21, status: 'accepted' }, 201]],
    ])
    wrap(<ReconciliationPage user={admin} />, '/reconciliation?tab=items')
    const row = await screen.findByTestId('recon-item-row-90')
    expect(row).toHaveTextContent('olio 48,5 kg, nel SIAN 48 kg')
    fireEvent.click(within(row).getByTestId('recon-action-record_manual_sian'))
    const modal = await screen.findByTestId('sian-manual-modal')
    // the fact in words, read-only; the key goes with the request
    expect(within(modal).getByTestId('sian-manual-source')).toHaveValue('Molitura #5 · T0A')
    expect(within(modal).getByTestId('sian-manual-source')).toHaveAttribute('readonly')
    expect(within(modal).queryByTestId('sian-manual-source-key')).toBeNull()
    fireEvent.change(within(modal).getByTestId('sian-manual-number'), { target: { value: '2026/000777' } })
    fireEvent.change(within(modal).getByTestId('sian-manual-date'), { target: { value: '2026-11-24' } })
    fireEvent.change(within(modal).getByTestId('sian-manual-reason'), { target: { value: 'Rettifica inserita a mano sul portale' } })
    fireEvent.click(within(modal).getByTestId('sian-manual-save'))
    await waitFor(() => expect(screen.queryByTestId('sian-manual-modal')).toBeNull())
    expect(writes[0].body).toEqual({ source_key: 'batch:5:T0A', sian_operation_number: '2026/000777', operation_date: '2026-11-24', reason: 'Rettifica inserita a mano sul portale' })
    expect(writes[0].headers['Idempotency-Key']).toBeTruthy()
    fireEvent.click(within(screen.getByTestId('recon-item-row-90')).getByTestId('recon-action-open_sian_line'))
    expect(screen.getByTestId('where')).toHaveTextContent('/sian_registry?tab=all&ticket_id=40&operation=21')
  })

  it('hides from the office what the SIAN policies keep to the administrators', async () => {
    server([[/^GET \/reconciliation\/items\//, { count: 1, page: 1, page_size: 25, results: [item('MILLING_WITHOUT_SIAN', { batch_id: 5, oil_kg: '48.00', source_key: 'batch:5:T0A' }, ['create_sian_draft', 'open_sian_line', 'record_manual_sian'])], sian_available: true }]])
    wrap(<ReconciliationPage user={office} />, '/reconciliation?tab=items')
    const row = await screen.findByTestId('recon-item-row-90')
    expect(within(row).getByTestId('recon-action-open_sian_line')).toBeInTheDocument()
    expect(within(row).queryByTestId('recon-action-create_sian_draft')).toBeNull()
    expect(within(row).queryByTestId('recon-action-record_manual_sian')).toBeNull()
  })

  it('follows the backend\'s narrowing: the manual entry by sian_confirm_roles, the draft by the administrators', async () => {
    // the server lists the actions by role: the UI keeps the same rule
    server([[/^GET \/reconciliation\/items\//, { count: 1, page: 1, page_size: 25, results: [item('MILLING_WITHOUT_SIAN', { batch_id: 5, oil_kg: '48.00', source_key: 'batch:5:T0A' }, ['create_sian_draft', 'open_sian_line', 'record_manual_sian'])], sian_available: true }]])
    wrap(<ReconciliationPage user={{ ...office, policy_roles: { sian_confirm_roles: 'staff' } }} />, '/reconciliation?tab=items')
    const row = await screen.findByTestId('recon-item-row-90')
    expect(within(row).getByTestId('recon-action-record_manual_sian')).toBeInTheDocument()
    expect(within(row).queryByTestId('recon-action-create_sian_draft')).toBeNull()
  })
})

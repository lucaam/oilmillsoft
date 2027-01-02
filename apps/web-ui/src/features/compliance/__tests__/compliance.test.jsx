import { act, fireEvent, renderHook, screen, waitFor, within } from '@testing-library/react'
import { renderUi } from '../../../test/renderUi'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import undoStore from '../../../lib/undoStore'
import { addDays, millToday } from '../../../lib/format'
import { earlierUndoIsBack, heldAnswer, registerEarlierUndo } from '../../../test/undo'
import ComplianceBadges from '../ComplianceBadges'
import CompliancePolicyPanel from '../CompliancePolicyPanel'
import CustomerCompliancePanel, { customerComplianceTab } from '../CustomerCompliancePanel'
import OilCorrectionAction from '../OilCorrectionAction'
import ThresholdsPanel from '../ThresholdsPanel'
import useCustomerDocumentActions from '../useCustomerDocumentActions'
import useMillingStartGuard from '../useMillingStartGuard'
import { changedFields, correctionPreview, progressOf, reasonState, thresholdValue } from '../complianceModel'
import i18n from '../../../i18n'
import { resetPendingCorrections } from '../pendingCorrections'

const wrap = (ui) => ui
const respond = (data, status = 200) => Promise.resolve(new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } }))
const OFFICE = { role: 'office' }
const ADMIN = { role: 'admin', policy_roles: { oil_correction_roles: 'admins' } }

let calls
function stubApi(routes) {
  calls = []
  vi.stubGlobal('fetch', vi.fn((url, init = {}) => {
    const path = String(url)
    const method = init.method || 'GET'
    calls.push({ path, method, body: init.body ? JSON.parse(init.body) : undefined, headers: new Headers(init.headers) })
    for (const [match, answer] of routes) {
      if (match(path, method)) return typeof answer === 'function' ? answer(path, init) : respond(answer)
    }
    return respond({ detail: 'not found' }, 404)
  }))
}

beforeEach(() => {
  undoStore.clearLastAction()
  resetPendingCorrections()
})
afterEach(() => undoStore.clearLastAction())

describe('compliance model', () => {
  it('checks the reasons, the changed fields and the progress', () => {
    expect(reasonState('', { min: 10, max: 200 })).toBe('empty')
    expect(reasonState('  breve  ', { min: 10, max: 200 })).toBe('short')
    expect(reasonState('x'.repeat(201), { min: 10, max: 200 })).toBe('long')
    expect(reasonState('Fascicolo in corso', { min: 10, max: 200 })).toBe('ok')
    expect(changedFields({ a: '1.00', b: 'x', c: null }, { a: '1.00', b: ' y ', c: '' }, ['a', 'b', 'c'])).toEqual(['b'])
    expect(progressOf('390.00', '350.00')).toEqual({ value: 390, max: 420 })
    expect(progressOf('900.00', '350.00').value).toBe(420)
  })

  it('previews a correction as the server computes it', () => {
    // 41.25 L (37.79 kg) -> 39.80 L at 0.9160: 36.46 kg, 3.52 %
    expect(correctionPreview({ value: '39.80', unit: 'l', density: '0.9160', beforeKg: 37.79 })).toEqual({ kg: 36.46, liters: 39.8, deviation: 3.52 })
    expect(correctionPreview({ value: '40,65', unit: 'l', density: '0.9160', beforeKg: 37.79 }).deviation).toBe(1.46)
    expect(correctionPreview({ value: '37.50', unit: 'kg', density: '0.9160', beforeKg: 37.79 })).toEqual({ kg: 37.5, liters: 40.94, deviation: 0.77 })
    expect(correctionPreview({ value: '0', unit: 'l', density: '0.9160', beforeKg: 37.79 })).toBeNull()
  })
})

describe('ComplianceBadges', () => {
  const codes = [
    { code: 'FASCICOLO_REQUIRED', severity: 'danger', reason: 'threshold', total_kg: '390.00', threshold_kg: '350.00' },
    { code: 'COMPLIANCE_PROFILE_MISSING', severity: 'info' },
  ]

  it('shows a badge per code to the staff only', () => {
    const { container, rerender } = renderUi(wrap(<ComplianceBadges compliance={codes} user={OFFICE} context="queue" />))
    expect(screen.getByTestId('compliance-badge-FASCICOLO_REQUIRED')).toHaveTextContent('Fascicolo richiesto')
    expect(screen.getByTestId('compliance-badge-COMPLIANCE_PROFILE_MISSING')).toBeInTheDocument()
    rerender(wrap(<ComplianceBadges compliance={codes} user={{ role: 'tablet' }} context="queue" />))
    expect(container.querySelector('[data-test-subj^="compliance-badge-"]')).toBeNull()
    rerender(wrap(<ComplianceBadges compliance={[]} user={OFFICE} context="weighing" />))
    expect(container.querySelector('[data-test-subj^="compliance-badge-"]')).toBeNull()
  })

  it('reads a code it does not know as a generic warning, the code only in the tooltip', async () => {
    renderUi(wrap(<ComplianceBadges compliance={[{ code: 'NEW_SERVER_CODE', severity: 'warning' }]} user={OFFICE} context="queue" />))
    const badge = screen.getByTestId('compliance-badge-NEW_SERVER_CODE')
    expect(badge).toHaveTextContent('Avviso di conformità')
    expect(badge).not.toHaveTextContent('NEW_SERVER_CODE')
    // the tooltip's target is the focusable span around the badge
    fireEvent.mouseEnter(badge.parentElement)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('NEW_SERVER_CODE')
  })
})

describe('useMillingStartGuard', () => {
  const refusal = { code: 'fascicolo_required', reason_required: true, overridable: true, total_kg: '390.00', forecast_kg: '90.00',
    loaded_kg: '300.00', external_kg: '0.00', threshold_kg: '350.00', policy: 'confirm', reason_code: 'threshold' }
  const ticket = { id: 4, queue_number: 12, status: 'queued', customer: { customer_number: 'F2ADM101' } }

  function Host({ onReady }) {
    const guard = useMillingStartGuard({ user: { role: 'tablet' } })
    onReady(guard)
    return wrap(<>{guard.element}</>)
  }

  it('always lets the request go and never asks before', async () => {
    const { result } = renderHook(() => useMillingStartGuard({ user: { role: 'tablet' } }))
    await expect(result.current.beforeStart(ticket)).resolves.toEqual({ proceed: true })
    expect(result.current.element).toBeNull()
  })

  it('asks the reason on a refusal and retries with it', async () => {
    let guard
    renderUi(<Host onReady={(value) => { guard = value }} />)
    let answer
    act(() => { answer = guard.onStartRefused(ticket, refusal) })
    const modal = await screen.findByTestId('compliance-override-modal')
    expect(within(modal).getByTestId('compliance-override-totals')).toHaveTextContent('390')
    fireEvent.change(screen.getByTestId('compliance-override-reason'), { target: { value: 'corto' } })
    fireEvent.click(screen.getByTestId('compliance-override-confirm'))
    expect(screen.getByTestId('compliance-override-modal')).toHaveTextContent('Almeno 10 caratteri')
    fireEvent.change(screen.getByTestId('compliance-override-reason'), { target: { value: '  Fascicolo in corso  ' } })
    fireEvent.click(screen.getByTestId('compliance-override-confirm'))
    // the structured reason (domain review A8): "other" with its text
    await expect(answer).resolves.toEqual({ retry: true, body: { override_reason_code: 'other', override_reason_date: null, override_reason: 'Fascicolo in corso' } })
    await waitFor(() => expect(screen.queryByTestId('compliance-override-modal')).toBeNull())
  })

  it('cancelling leaves the partita queued; a block shows only the callout', async () => {
    let guard
    renderUi(<Host onReady={(value) => { guard = value }} />)
    let answer
    act(() => { answer = guard.onStartRefused(ticket, refusal) })
    fireEvent.click(await screen.findByTestId('compliance-override-cancel'))
    await expect(answer).resolves.toEqual({ retry: false })
    act(() => { answer = guard.onStartRefused(ticket, { ...refusal, overridable: false, reason_required: false, policy: 'block' }) })
    expect(await screen.findByTestId('compliance-blocked-callout')).toBeInTheDocument()
    expect(screen.queryByTestId('compliance-override-reason')).toBeNull()
    expect(screen.queryByTestId('compliance-override-confirm')).toBeNull()
    fireEvent.click(screen.getByTestId('compliance-override-cancel'))
    await expect(answer).resolves.toEqual({ retry: false })
  })
})

describe('CustomerCompliancePanel', () => {
  const compliance = (profile = {}, evaluation = {}) => ({
    customer_id: 9, customer_number: 'F2ADM101', cuaa: '', cuaa_source: 'tax_code',
    campaign: { id: 3, label: '2026/27', is_current: true },
    campaigns: [{ id: 3, label: '2026/27', is_current: true }, { id: 2, label: '2025/26', is_current: false }],
    profile: { exists: true, oil_destination: 'self_use', fascicolo_status: 'absent', fascicolo_checked_on: null, external_oil_kg: '0.00',
      forecast_yield_percent: '18.00', notes: '', collected_at: null, updated_at: null, ...profile },
    evaluation: { status: 'red', fascicolo_ok: false, required_reason: 'threshold', loaded_kg: '300.00', external_kg: '0.00',
      forecast_kg: '90.00', total_kg: '390.00', threshold_kg: '350.00', residual_kg: '-40.00', monthly_reg_max_kg: '700.00',
      forecast_yield_percent: '18.00', forecast_yield_source: 'customer', group_size: 1, is_current_campaign: true,
      codes: [{ code: 'FASCICOLO_REQUIRED', severity: 'danger', reason: 'threshold', total_kg: '390.00', threshold_kg: '350.00' }],
      warnings: [], ...evaluation },
    sources: [{ code: 'FASCICOLO_SELF_USE_MAX', value: '350', unit: 'KG', valid_from: '2016-08-25', source_title: 'L. 9/2013', source_url: '' }],
    warnings: [],
  })

  it('has a tab for the staff only, on a known customer', () => {
    expect(customerComplianceTab({ user: OFFICE, customer: { id: 9 } })).toEqual({ id: 'compliance', labelKey: 'compliance.tab', 'data-test-subj': 'compliance-tab' })
    expect(customerComplianceTab({ user: { role: 'tablet' }, customer: { id: 9 } })).toBeNull()
    expect(customerComplianceTab({ user: OFFICE, customer: { id: 'tmp-1', provisional: true } })).toBeNull()
  })

  it('shows the totals and the required callout, saves only the changed fields and registers the undo after ok', async () => {
    stubApi([
      [(path, method) => path.includes('/customers/9/compliance/') && method === 'PATCH', (_path, init) => respond({
        ...compliance({ fascicolo_status: JSON.parse(init.body).fascicolo_status }, { status: 'green', fascicolo_ok: true, required_reason: null, codes: [] }),
      })],
      [(path) => path.includes('/customers/9/compliance/'), compliance()],
    ])
    const onChanged = vi.fn()
    renderUi(wrap(<CustomerCompliancePanel customer={{ id: 9, customer_number: 'F2ADM101' }} user={OFFICE} onChanged={onChanged} />))
    expect(await screen.findByTestId('compliance-callout-required')).toBeInTheDocument()
    expect(screen.getByTestId('compliance-total-total')).toHaveTextContent('390')
    expect(screen.getByTestId('compliance-progress')).toBeInTheDocument()
    expect(screen.getByTestId('compliance-warnings')).toHaveTextContent('L. 9/2013')
    expect(screen.getByTestId('compliance-save')).toBeDisabled()

    fireEvent.change(screen.getByTestId('compliance-fascicolo'), { target: { value: 'present' } })
    fireEvent.click(screen.getByTestId('compliance-save'))
    expect(await screen.findByTestId('compliance-fascicolo-ok')).toHaveTextContent('Fascicolo presente')
    const patch = calls.find((call) => call.method === 'PATCH')
    expect(patch.path).toContain('/customers/9/compliance/?campaign=3')
    expect(patch.body).toEqual({ fascicolo_status: 'present' })
    expect(undoStore.getLastAction().undo).toEqual({ endpoint: '/customers/9/compliance/?campaign=3', method: 'PATCH', body: { fascicolo_status: 'absent' } })
    expect(onChanged).toHaveBeenCalled()
    expect(screen.queryByTestId('compliance-callout-required')).toBeNull()
  })

  it('hides the undo before while the profile is on its way, and gives it back when it is refused', async () => {
    const answer = heldAnswer()
    stubApi([
      [(path, method) => method === 'PATCH', () => answer.promise],
      [(path) => path.includes('/customers/9/compliance/'), compliance()],
    ])
    registerEarlierUndo()
    renderUi(wrap(<CustomerCompliancePanel customer={{ id: 9 }} user={OFFICE} onChanged={vi.fn()} />))
    fireEvent.change(await screen.findByTestId('compliance-fascicolo'), { target: { value: 'present' } })
    fireEvent.click(screen.getByTestId('compliance-save'))
    await waitFor(() => expect(undoStore.getLastAction()).toBeNull())
    answer.send(new Response(JSON.stringify({ detail: 'Dati del profilo non validi.', code: 'invalid_profile' }), { status: 400, headers: { 'Content-Type': 'application/json' } }))
    expect(await screen.findByTestId('compliance-save-error')).toBeInTheDocument()
    expect(earlierUndoIsBack()).toBe(true)
  })

  it('shows the field errors of a refused save and registers no undo', async () => {
    stubApi([
      [(path, method) => method === 'PATCH', () => respond({ detail: 'Dati del profilo non validi.', code: 'invalid_profile', errors: { cuaa: 'Il CUAA ha da 11 a 16 lettere o cifre.' } }, 400)],
      [(path) => path.includes('/customers/9/compliance/'), compliance()],
    ])
    renderUi(wrap(<CustomerCompliancePanel customer={{ id: 9 }} user={OFFICE} onChanged={vi.fn()} />))
    fireEvent.change(await screen.findByTestId('compliance-cuaa'), { target: { value: 'abc' } })
    fireEvent.click(screen.getByTestId('compliance-save'))
    expect(await screen.findByTestId('compliance-save-error')).toBeInTheDocument()
    expect(screen.getByText('Il CUAA ha da 11 a 16 lettere o cifre.')).toBeInTheDocument()
    expect(undoStore.getLastAction()).toBeNull()
  })
})

describe('OilCorrectionAction', () => {
  const ticket = { id: 11, queue_number: 7, status: 'completed', customer: { customer_number: 'F2ADM101' },
    batch: { id: 31, oil_liters: '41.25', oil_kg: '37.79', oil_density_kg_per_l: '0.9160', oil_measured_unit: 'l' } }
  const pending = { id: 5, batch_id: 31, ticket_id: 11, status: 'pending', before_kg: '37.79', before_liters: '41.25', after_kg: '36.46',
    after_liters: '39.80', deviation_percent: '3.52', reason: 'Rilettura del contatore', requested_by_username: 'admin1',
    requested_at: '2026-11-18T10:00:00+01:00', can_approve: true, can_cancel: false }

  it('is hidden from the roles that cannot correct, and only on milled partite', async () => {
    stubApi([[(path) => path.includes('/oil-corrections/'), { results: [] }]])
    const { container, rerender } = renderUi(wrap(<OilCorrectionAction ticket={ticket} user={{ role: 'tablet' }} onChanged={vi.fn()} />))
    expect(container).toBeEmptyDOMElement()
    rerender(wrap(<OilCorrectionAction ticket={ticket} user={OFFICE} onChanged={vi.fn()} />))
    await waitFor(() => expect(calls.length).toBeGreaterThan(0))
    expect(container.querySelector('[data-test-subj="oilcorr-open"]')).toBeNull() // office with the default policy (admins)
    rerender(wrap(<OilCorrectionAction ticket={{ ...ticket, status: 'milling' }} user={ADMIN} onChanged={vi.fn()} />))
    expect(container.querySelector('[data-test-subj="oilcorr-open"]')).toBeNull()
    rerender(wrap(<OilCorrectionAction ticket={ticket} user={ADMIN} onChanged={vi.fn()} />))
    expect(await screen.findByTestId('oilcorr-open')).toBeInTheDocument()
  })

  it('requests a correction with the reason and shows it pending', async () => {
    let created = false
    stubApi([
      [(path, method) => path.includes('/milling-batches/31/oil-corrections/') && method === 'POST', () => {
        created = true
        return respond({ correction: { ...pending, can_approve: false, can_cancel: true }, applied: false, warnings: [] }, 201)
      }],
      [(path) => path.includes('/oil-corrections/?batch_id=31'), () => respond({ results: created ? [{ ...pending, can_approve: false, can_cancel: true }] : [] })],
      [(path) => path.includes('/oil-corrections/?status=pending'), { results: [] }],
      [(path) => path.includes('/admin-policy/compliance/'), { oil_correction_four_eyes_percent: '2.00' }],
    ])
    renderUi(wrap(<OilCorrectionAction ticket={ticket} user={ADMIN} onChanged={vi.fn()} />))
    fireEvent.click(await screen.findByTestId('oilcorr-open'))
    const flyout = await screen.findByTestId('oilcorr-flyout')
    fireEvent.change(await within(flyout).findByTestId('oilcorr-value'), { target: { value: '39.80' } })
    await waitFor(() => expect(screen.getByTestId('oilcorr-deviation')).toHaveTextContent('3,52'))
    expect(screen.getByTestId('oilcorr-deviation')).toHaveTextContent('seconda conferma')
    fireEvent.click(screen.getByTestId('oilcorr-submit'))
    expect(calls.some((call) => call.method === 'POST')).toBe(false) // no reason: refused here
    fireEvent.change(screen.getByTestId('oilcorr-reason'), { target: { value: 'Rilettura del contatore' } })
    fireEvent.click(screen.getByTestId('oilcorr-submit'))
    expect(await screen.findByTestId('oilcorr-pending')).toHaveTextContent('In attesa di seconda conferma')
    expect(calls.find((call) => call.method === 'POST').body).toEqual({ reason: 'Rilettura del contatore', oil_liters: '39.80' })
    expect(screen.queryByTestId('oilcorr-approve')).toBeNull()
    expect(screen.getByTestId('oilcorr-cancel')).toBeInTheDocument()
    expect(undoStore.getLastAction()).toBeNull() // no undo: a correction is corrected by another one
  })

  it('writes the oil with two decimals, and in the history the kg under the litres', async () => {
    stubApi([
      [(path) => path.includes('/oil-corrections/?batch_id=31'), { results: [{ ...pending, can_approve: false, can_cancel: true }] }],
      [(path) => path.includes('/oil-corrections/?status=pending'), { results: [] }],
      [(path) => path.includes('/admin-policy/compliance/'), { oil_correction_four_eyes_percent: '2.00' }],
    ])
    renderUi(wrap(<OilCorrectionAction ticket={ticket} user={ADMIN} onChanged={vi.fn()} />))
    fireEvent.click(await screen.findByTestId('oilcorr-open'))
    expect(await screen.findByTestId('oilcorr-pending')).toHaveTextContent('41,25 L · 37,79 kg → 39,80 L · 36,46 kg')
    const row = await screen.findByTestId('oilcorr-history-row-5')
    for (const text of ['41,25 L', '37,79 kg', '39,80 L', '36,46 kg']) expect(within(row).getByText(text)).toBeInTheDocument()
  })

  it('shows the pending badge and lets another administrator approve', async () => {
    let approved = false
    stubApi([
      [(path, method) => path.includes('/oil-corrections/5/approve/') && method === 'POST', () => {
        approved = true
        return respond({ correction: { ...pending, status: 'applied' }, applied: true, warnings: [] })
      }],
      [(path) => path.includes('/oil-corrections/?status=pending'), () => respond({ results: approved ? [] : [pending] })],
      [(path) => path.includes('/oil-corrections/?batch_id=31'), { results: [pending] }],
      [(path) => path.includes('/admin-policy/compliance/'), { oil_correction_four_eyes_percent: '2.00' }],
    ])
    const onChanged = vi.fn()
    renderUi(wrap(<OilCorrectionAction ticket={ticket} user={{ role: 'superuser' }} onChanged={onChanged} />))
    fireEvent.click(await screen.findByTestId('oilcorr-badge-pending'))
    fireEvent.click(await screen.findByTestId('oilcorr-approve'))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(calls.filter((call) => call.path.includes('/approve/'))).toHaveLength(1)
    expect(screen.queryByTestId('oilcorr-flyout')).toBeNull()
  })
})

describe('useCustomerDocumentActions', () => {
  it('hides the undo before while the document is on its way, and gives it back when it is refused', async () => {
    const answer = heldAnswer()
    stubApi([[(path, method) => path.includes('/weighings/5/customer-document/') && method === 'PUT', () => answer.promise]])
    registerEarlierUndo()
    const { result } = renderHook(() => useCustomerDocumentActions({ user: { role: 'forklift' }, onChanged: vi.fn() }))
    act(() => result.current.actions[0].onClick({ id: 5, version: 3, customer_document: { number: '', date: null } }))
    renderUi(wrap(result.current.element))
    fireEvent.change(screen.getByTestId('custdoc-number'), { target: { value: 'DDT 45/2026' } })
    fireEvent.click(screen.getByTestId('custdoc-save'))
    await waitFor(() => expect(undoStore.getLastAction()).toBeNull())
    answer.send(new Response(JSON.stringify({ detail: 'Documento non valido.', code: 'invalid_document' }), { status: 400, headers: { 'Content-Type': 'application/json' } }))
    await waitFor(() => expect(earlierUndoIsBack()).toBe(true))
  })


  it('offers the row action to intake and saves with If-Match, the undo after ok', async () => {
    stubApi([[(path, method) => path.includes('/weighings/5/customer-document/') && method === 'PUT', (_path, init) => respond({
      weighing_id: 5, version: 4, customer_document: JSON.parse(init.body), changed: true,
    })]])
    const onChanged = vi.fn()
    const { result } = renderHook(() => useCustomerDocumentActions({ user: { role: 'forklift' }, onChanged }))
    const [action] = result.current.actions
    expect(action['data-test-subj']).toBe('custdoc-open')
    expect(action.available({ id: 5 })).toBe(true)
    expect(action.available({ id: 'tmp', provisional: true })).toBe(false)
    // OPS-B says when the document can no longer change; a backend without the field offers it
    expect(action.available({ id: 5, customer_document_editable: false })).toBe(false)
    expect(action.available({ id: 5, customer_document_editable: true })).toBe(true)
    act(() => action.onClick({ id: 5, version: 3, customer_document: { number: '', date: null } }))
    renderUi(wrap(result.current.element))
    fireEvent.change(screen.getByTestId('custdoc-number'), { target: { value: ' DDT 45/2026 ' } })
    fireEvent.click(screen.getByTestId('custdoc-save'))
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith({ quiet: true }))
    const put = calls.find((call) => call.method === 'PUT')
    expect(put.body).toEqual({ number: 'DDT 45/2026', date: null })
    expect(put.headers.get('If-Match')).toBe('"3"')
    expect(undoStore.getLastAction().undo).toEqual({ endpoint: '/weighings/5/customer-document/', method: 'PUT', body: { number: '', date: null }, ifMatch: 4 })
    expect(renderHook(() => useCustomerDocumentActions({ user: { role: 'tablet' } })).result.current.actions).toEqual([])
    await expect(result.current.onWeighingCreated({ id: 5 })).resolves.toBeUndefined()
  })
})

describe('the administrative panels', () => {
  const policy = {
    self_use_cap_kg: null, self_use_prewarning_ratio: '0.80', self_use_policy: 'confirm', forecast_yield_mode: 'history',
    forecast_yield_percent: null, forecast_yield_fallback_percent: '20.00', oil_correction_roles: 'admins',
    oil_correction_four_eyes_percent: '2.00', oil_edit_lock: 'delivery', legal_threshold_kg: '350.00', threshold_kg: '350.00',
    mill_history_yield_percent: null, mill_history_batches: 0, campaigns: [{ id: 3, label: '2026/27', is_current: true, forecast_yield_percent: null }],
  }

  it('saves only the changed policy fields and tells the page', async () => {
    stubApi([
      [(path, method) => path.includes('/admin-policy/compliance/') && method === 'PATCH', (_path, init) => respond({ ...policy, ...JSON.parse(init.body), warnings: [] })],
      [(path) => path.includes('/admin-policy/compliance/'), policy],
    ])
    const onSaved = vi.fn()
    renderUi(wrap(<CompliancePolicyPanel user={ADMIN} onSaved={onSaved} />))
    fireEvent.click(within(await screen.findByTestId('policy-selfuse-mode-block')).getByRole('radio'))
    // the legal threshold as the language writes it, never the API's «350.00»
    expect(screen.getByTestId('policy-selfuse-cap')).toHaveAttribute('placeholder', '350')
    fireEvent.change(screen.getByTestId('policy-selfuse-cap'), { target: { value: '250' } })
    fireEvent.click(screen.getByTestId('policy-compliance-save'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(calls.find((call) => call.method === 'PATCH').body).toEqual({ self_use_cap_kg: '250', self_use_policy: 'block' })
    expect(await screen.findByTestId('policy-compliance-saved')).toBeInTheDocument()
  })

  it('keeps each number as wide as its value, not as the form', async () => {
    stubApi([[(path) => path.includes('/admin-policy/compliance/'), policy]])
    renderUi(wrap(<CompliancePolicyPanel user={ADMIN} onSaved={vi.fn()} />))
    const width = (subj) => screen.getByTestId(subj).closest('.mantine-InputWrapper-root').style.maxWidth
    await screen.findByTestId('policy-selfuse-cap')
    for (const subj of ['policy-selfuse-cap', 'policy-selfuse-ratio', 'policy-forecast-manual', 'policy-forecast-fallback', 'policy-forecast-previous-days',
      'policy-oilcorr-four-eyes']) {
      expect(width(subj), subj).toContain('20rem')
    }
  })

  it('is read-only for the office and shows a cap above the law on its field', async () => {
    stubApi([[(path) => path.includes('/admin-policy/compliance/'), policy]])
    const { unmount } = renderUi(wrap(<CompliancePolicyPanel user={OFFICE} onSaved={vi.fn()} />))
    expect(await screen.findByTestId('policy-selfuse-cap')).toBeDisabled()
    expect(screen.queryByTestId('policy-compliance-save')).toBeNull()
    unmount()
    stubApi([
      [(path, method) => method === 'PATCH', () => respond({ detail: 'Il tetto non può superare la soglia di legge (350.00 kg).', code: 'cap_above_legal', legal_threshold_kg: '350.00' }, 400)],
      [(path) => path.includes('/admin-policy/compliance/'), policy],
    ])
    renderUi(wrap(<CompliancePolicyPanel user={ADMIN} onSaved={vi.fn()} />))
    fireEvent.change(await screen.findByTestId('policy-selfuse-cap'), { target: { value: '351' } })
    fireEvent.click(screen.getByTestId('policy-compliance-save'))
    expect(await screen.findByTestId('policy-compliance-error')).toHaveTextContent('soglia di legge')
  })

  it('lists the thresholds; the administrators add a version', async () => {
    const rows = { results: [
      { id: 1, code: 'FASCICOLO_SELF_USE_MAX', value: '350', unit: 'KG', period: 'campaign', valid_from: '2016-08-25', valid_to: null,
        source_title: 'L. 9/2013', source_url: 'https://www.normattiva.it/', notes: '', in_force: true, editable_value: false },
      { id: 9, code: 'FASCICOLO_SELF_USE_MAX', value: '400', unit: 'KG', period: 'campaign', valid_from: '2027-07-01', valid_to: null,
        source_title: '', source_url: '', notes: '', in_force: false, editable_value: true },
    ] }
    stubApi([
      [(path, method) => path.includes('/regulatory-thresholds/') && method === 'POST', () => respond({ id: 10 }, 201)],
      [(path) => path.includes('/regulatory-thresholds/'), rows],
    ])
    const { unmount } = renderUi(wrap(<ThresholdsPanel user={ADMIN} onSaved={vi.fn()} />))
    expect(await screen.findByTestId('thresholds-row-FASCICOLO_SELF_USE_MAX')).toHaveTextContent('350 kg')
    expect(screen.getByTestId('thresholds-row-FASCICOLO_SELF_USE_MAX-9')).toHaveTextContent('Futura')
    // the source of the law, an external link; a version without a source has none
    expect(screen.getByTestId('thresholds-source-link-1')).toHaveAttribute('href', 'https://www.normattiva.it/')
    expect(screen.getByTestId('thresholds-source-link-1')).toHaveAttribute('target', '_blank')
    expect(screen.getByRole('link', { name: 'L. 9/2013' })).toBe(screen.getByTestId('thresholds-source-link-1'))
    // 48 px to tap in touch mode (the variable is 0 on a desktop)
    expect(screen.getByTestId('thresholds-source-link-1').style.minHeight).toBe('var(--app-touch-target)')
    expect(screen.getByTestId('thresholds-source-link-1').style.display).toBe('inline-flex')
    expect(screen.queryByTestId('thresholds-source-link-9')).toBeNull()
    // the ADMINS add a version (domain review A12; the PATCH of a version stays the superuser's)
    expect(screen.getByTestId('thresholds-new')).toBeInTheDocument()
    unmount()
    const onSaved = vi.fn()
    renderUi(wrap(<ThresholdsPanel user={{ role: 'superuser' }} onSaved={onSaved} />))
    fireEvent.click(await screen.findByTestId('thresholds-new'))
    fireEvent.change(screen.getByTestId('thresholds-new-value'), { target: { value: '380' } })
    fireEvent.change(screen.getByTestId('thresholds-new-source-title'), { target: { value: 'Legge di prova' } })
    fireEvent.click(screen.getByTestId('thresholds-save'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(calls.find((call) => call.method === 'POST').body).toMatchObject({ code: 'FASCICOLO_SELF_USE_MAX', value: '380', source_title: 'Legge di prova' })
    expect(renderUi(wrap(<ThresholdsPanel user={OFFICE} onSaved={vi.fn()} />)).container).toBeEmptyDOMElement()
  })
})

describe('the units of the legal thresholds', () => {
  afterEach(async () => {
    await i18n.changeLanguage('it')
  })

  it('reads a value with its unit in words, singular or plural, in either language', async () => {
    const t = i18n.t.bind(i18n)
    expect(thresholdValue(t, '12', 'MONTHS')).toBe('12 mesi')
    expect(thresholdValue(t, '1', 'MONTHS')).toBe('1 mese')
    expect(thresholdValue(t, '30', 'DAYS')).toBe('30 giorni')
    expect(thresholdValue(t, '6', 'HOURS')).toBe('6 ore')
    expect(thresholdValue(t, '4', 'PERCENT')).toBe('4%')
    expect(thresholdValue(t, '0.6', 'RATIO')).toBe('0,6')
    expect(thresholdValue(t, '5000.0000', 'EUR')).toBe('5000 €')
    expect(thresholdValue(t, '1.2', 'MM')).toBe('1,2 mm')
    expect(thresholdValue(t, '3', 'FURLONGS')).toBe('3')
    await i18n.changeLanguage('en')
    expect(thresholdValue(t, '12', 'MONTHS')).toBe('12 months')
    expect(thresholdValue(t, '1', 'DAYS')).toBe('1 day')
    expect(thresholdValue(t, '4', 'PERCENT')).toBe('4%')
  })

  it('shows the units of the list and of the value being corrected in words, never their codes', async () => {
    const version = { period: 'operation', valid_to: null, source_title: '', source_url: '', notes: '', in_force: false, editable_value: true }
    stubApi([[(path) => path.endsWith('/regulatory-thresholds/'), { results: [
      { ...version, id: 1, code: 'AGRI_CONTRACT_MIN_MONTHS', value: '12', unit: 'MONTHS', valid_from: '2027-01-01' },
      { ...version, id: 2, code: 'AGRI_PAYMENT_DAYS_PERISHABLE', value: '30', unit: 'DAYS', valid_from: '2027-01-01' },
      { ...version, id: 3, code: 'AGRI_COMPENSATION_OLIVES', value: '4', unit: 'PERCENT', valid_from: '2027-01-01' },
    ], to_set: [] }]])
    renderUi(wrap(<ThresholdsPanel user={{ role: 'superuser' }} onSaved={vi.fn()} />))
    const panel = await screen.findByTestId('thresholds-panel')
    await within(panel).findByTestId('thresholds-edit-3')
    expect(panel).toHaveTextContent('12 mesi')
    expect(panel).toHaveTextContent('30 giorni')
    expect(panel).toHaveTextContent('4%')
    expect(panel).not.toHaveTextContent(/MONTHS|DAYS|PERCENT/)
    fireEvent.click(within(panel).getByTestId('thresholds-edit-3'))
    const flyout = await screen.findByTestId('thresholds-edit-flyout')
    expect(flyout).toHaveTextContent('%')
    expect(flyout).not.toHaveTextContent('PERCENT')
  })
})

describe('the thresholds still to set', () => {
  const body = {
    results: [{ id: 1, code: 'CASH_LIMIT', value: '5000.0000', unit: 'EUR', period: 'operation', valid_from: '2023-01-01', valid_to: null,
      source_title: 'D.Lgs. 231/2007', source_url: '', notes: '', in_force: true, editable_value: false }],
    to_set: [{ code: 'AGRI_COMPENSATION_OLIVES', unit: 'PERCENT', period: 'operation' }, { code: 'AGRI_COMPENSATION_OLIVE_OIL', unit: 'PERCENT', period: 'operation' }],
    today: '2026-12-29',
  }

  it('lists the compensation rates to set; an administrator sets one with its source', async () => {
    const onSaved = vi.fn()
    stubApi([
      [(path, method) => path.endsWith('/regulatory-thresholds/') && method === 'POST', () => respond({ id: 2, code: 'AGRI_COMPENSATION_OLIVES', value: '6.4', unit: 'PERCENT' }, 201)],
      [(path) => path.endsWith('/regulatory-thresholds/'), body],
    ])
    renderUi(wrap(<ThresholdsPanel user={{ role: 'superuser' }} onSaved={onSaved} />))
    const row = await screen.findByTestId('thresholds-row-AGRI_COMPENSATION_OLIVES')
    expect(row).toHaveTextContent('Percentuale di compensazione delle olive')
    expect(within(row).getByTestId('thresholds-to-set-AGRI_COMPENSATION_OLIVES')).toHaveTextContent('Da impostare')
    expect(screen.getByTestId('thresholds-row-AGRI_COMPENSATION_OLIVE_OIL')).toHaveTextContent('Da impostare')
    // a code to set has no version to correct
    expect(within(row).queryByTestId('thresholds-edit-to-set-AGRI_COMPENSATION_OLIVES')).toBeNull()
    expect(screen.getByTestId('thresholds-edit-1')).toBeInTheDocument()

    fireEvent.click(within(row).getByTestId('thresholds-set-AGRI_COMPENSATION_OLIVES'))
    const flyout = await screen.findByTestId('thresholds-new-flyout')
    expect(within(flyout).getByTestId('thresholds-new-code')).toHaveValue('AGRI_COMPENSATION_OLIVES')
    expect(within(flyout).getByTestId('thresholds-new-source-title')).toBeRequired()
    expect(within(flyout).getByTestId('thresholds-new-source-url')).toBeRequired()
    fireEvent.change(within(flyout).getByTestId('thresholds-new-value'), { target: { value: '6,4' } })
    // a start in the future: one in the past would also ask for a reason
    const startsOn = addDays(millToday(), 30)
    fireEvent.change(within(flyout).getByTestId('thresholds-new-valid-from'), { target: { value: startsOn } })
    fireEvent.change(within(flyout).getByTestId('thresholds-new-source-title'), { target: { value: 'DM 12/5/1992' } })
    fireEvent.change(within(flyout).getByTestId('thresholds-new-source-url'), { target: { value: 'https://www.gazzettaufficiale.it/' } })
    fireEvent.click(within(flyout).getByTestId('thresholds-save'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(calls.find((call) => call.method === 'POST').body).toEqual({
      code: 'AGRI_COMPENSATION_OLIVES', value: '6.4', valid_from: startsOn, source_title: 'DM 12/5/1992',
      source_url: 'https://www.gazzettaufficiale.it/', notes: '',
    })
  })

  it('keeps a new version of a threshold already set without the required source', async () => {
    stubApi([[(path) => path.endsWith('/regulatory-thresholds/'), body]])
    renderUi(wrap(<ThresholdsPanel user={ADMIN} onSaved={vi.fn()} />))
    fireEvent.click(await screen.findByTestId('thresholds-new'))
    const flyout = await screen.findByTestId('thresholds-new-flyout')
    expect(within(flyout).getByTestId('thresholds-new-code')).toHaveValue('CASH_LIMIT')
    expect(within(flyout).getByTestId('thresholds-new-source-title')).not.toBeRequired()
    // the codes to set are offered too
    expect([...within(flyout).getByTestId('thresholds-new-code').querySelectorAll('option')].map((option) => option.value))
      .toEqual(['CASH_LIMIT', 'AGRI_COMPENSATION_OLIVES', 'AGRI_COMPENSATION_OLIVE_OIL'])
  })
})

describe('the correction of a threshold by the superuser', () => {
  const rows = { results: [
    { id: 1, code: 'CASH_LIMIT', value: '5000.0000', unit: 'EUR', period: 'operation', valid_from: '2023-01-01', valid_to: null,
      source_title: 'D.Lgs. 231/2007', source_url: '', notes: '', in_force: true, editable_value: false },
    { id: 9, code: 'FASCICOLO_SELF_USE_MAX', value: '400.0000', unit: 'KG', period: 'campaign', valid_from: '2027-07-01', valid_to: null,
      source_title: '', source_url: '', notes: '', in_force: false, editable_value: true },
  ] }

  it('is offered to the superuser only', async () => {
    stubApi([[(path) => path.includes('/regulatory-thresholds/'), rows]])
    const { unmount } = renderUi(wrap(<ThresholdsPanel user={ADMIN} onSaved={vi.fn()} />))
    await screen.findByTestId('thresholds-row-CASH_LIMIT')
    expect(screen.queryByTestId('thresholds-edit-1')).toBeNull()
    unmount()
    renderUi(wrap(<ThresholdsPanel user={{ role: 'superuser' }} onSaved={vi.fn()} />))
    expect(await screen.findByTestId('thresholds-edit-1')).toBeInTheDocument()
  })

  it('sends the changed fields only; the value of a threshold in force cannot change', async () => {
    stubApi([
      [(path, method) => path.includes('/regulatory-thresholds/9/') && method === 'PATCH', (_path, init) => respond({ ...rows.results[1], ...JSON.parse(init.body) })],
      [(path) => path.includes('/regulatory-thresholds/'), rows],
    ])
    const onSaved = vi.fn()
    renderUi(wrap(<ThresholdsPanel user={{ role: 'superuser' }} onSaved={onSaved} />))
    fireEvent.click(await screen.findByTestId('thresholds-edit-1'))
    expect(await screen.findByTestId('thresholds-edit-value')).toBeDisabled()
    fireEvent.click(screen.getByTestId('thresholds-edit-cancel'))
    fireEvent.click(await screen.findByTestId('thresholds-edit-9'))
    const value = await screen.findByTestId('thresholds-edit-value')
    expect(value).toBeEnabled()
    expect(screen.getByTestId('thresholds-edit-save')).toBeDisabled() // nothing changed yet
    fireEvent.change(value, { target: { value: '380,5' } })
    fireEvent.change(screen.getByTestId('thresholds-edit-source-title'), { target: { value: 'Decreto di prova' } })
    fireEvent.click(screen.getByTestId('thresholds-edit-save'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(calls.find((call) => call.method === 'PATCH').body).toEqual({ value: '380.5', source_title: 'Decreto di prova' })
  })

  it('shows a field refused by the server under its field', async () => {
    stubApi([
      [(path, method) => method === 'PATCH', () => respond({ detail: 'Soglia non valida.', code: 'invalid_threshold', errors: { source_url: 'Inserisci un URL valido.' } }, 400)],
      [(path) => path.includes('/regulatory-thresholds/'), rows],
    ])
    renderUi(wrap(<ThresholdsPanel user={{ role: 'superuser' }} onSaved={vi.fn()} />))
    fireEvent.click(await screen.findByTestId('thresholds-edit-9'))
    fireEvent.change(await screen.findByTestId('thresholds-edit-source-url'), { target: { value: 'non un url' } })
    fireEvent.click(screen.getByTestId('thresholds-edit-save'))
    expect(await screen.findByText('Inserisci un URL valido.')).toBeInTheDocument()
    expect(screen.getByTestId('thresholds-edit-error')).toBeInTheDocument()
  })
})

// A failed read shows its error with «Riprova», which reads again: the panel then shows the data.
describe('the retry of a failed read', () => {
  // the first GET fails, the next ones answer `data`
  const failingOnce = (data) => {
    let reads = 0
    return () => (reads++ === 0 ? respond({ detail: 'Servizio non disponibile.' }, 503) : respond(data))
  }
  const gets = (fragment) => calls.filter((call) => call.method === 'GET' && call.path.includes(fragment)).length

  it('reads the customer compliance again', async () => {
    const data = {
      customer_id: 9, customer_number: 'F2ADM101', cuaa: '', cuaa_source: 'tax_code', campaign: { id: 3, label: '2026/27', is_current: true },
      campaigns: [{ id: 3, label: '2026/27', is_current: true }],
      profile: { exists: true, oil_destination: 'self_use', fascicolo_status: 'absent', fascicolo_checked_on: null, external_oil_kg: '0.00',
        forecast_yield_percent: '18.00', notes: '', collected_at: null, updated_at: null },
      evaluation: { status: 'green', fascicolo_ok: true, required_reason: null, loaded_kg: '100.00', external_kg: '0.00', forecast_kg: '18.00',
        total_kg: '118.00', threshold_kg: '350.00', residual_kg: '232.00', monthly_reg_max_kg: '700.00', forecast_yield_percent: '18.00',
        forecast_yield_source: 'customer', group_size: 1, is_current_campaign: true, codes: [], warnings: [] },
      sources: [], warnings: [],
    }
    stubApi([[(path) => path.includes('/customers/9/compliance/'), failingOnce(data)]])
    renderUi(<CustomerCompliancePanel customer={{ id: 9, customer_number: 'F2ADM101' }} user={OFFICE} onChanged={vi.fn()} />)
    expect(await screen.findByTestId('compliance-load-error')).toHaveTextContent('Servizio non disponibile.')
    const retry = screen.getByTestId('compliance-retry')
    expect(retry).toHaveAccessibleName('Riprova')
    fireEvent.click(retry)
    expect(await screen.findByTestId('compliance-total-total')).toHaveTextContent('118')
    expect(screen.queryByTestId('compliance-load-error')).toBeNull()
    expect(gets('/customers/9/compliance/')).toBe(2)
  })

  it('reads the compliance policy again', async () => {
    const policy = {
      self_use_cap_kg: null, self_use_prewarning_ratio: '0.80', self_use_policy: 'confirm', forecast_yield_mode: 'history',
      forecast_yield_percent: null, forecast_yield_fallback_percent: '20.00', oil_correction_roles: 'admins',
      oil_correction_four_eyes_percent: '2.00', oil_edit_lock: 'delivery', legal_threshold_kg: '350.00', threshold_kg: '350.00',
      mill_history_yield_percent: null, mill_history_batches: 0, campaigns: [{ id: 3, label: '2026/27', is_current: true, forecast_yield_percent: null }],
    }
    stubApi([[(path) => path.includes('/admin-policy/compliance/'), failingOnce(policy)]])
    renderUi(<CompliancePolicyPanel user={ADMIN} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-compliance-load-error')).toHaveTextContent('Servizio non disponibile.')
    const retry = screen.getByTestId('policy-compliance-retry')
    expect(retry).toHaveAccessibleName('Riprova')
    fireEvent.click(retry)
    expect(await screen.findByTestId('policy-selfuse-cap')).toHaveAttribute('placeholder', '350')
    expect(screen.queryByTestId('policy-compliance-load-error')).toBeNull()
    expect(gets('/admin-policy/compliance/')).toBe(2)
  })

  it('reads the thresholds again', async () => {
    const rows = { results: [{ id: 1, code: 'FASCICOLO_SELF_USE_MAX', value: '350', unit: 'KG', period: 'campaign', valid_from: '2016-08-25',
      valid_to: null, source_title: 'L. 9/2013', source_url: '', notes: '', in_force: true, editable_value: false }] }
    stubApi([[(path) => path.includes('/regulatory-thresholds/'), failingOnce(rows)]])
    renderUi(<ThresholdsPanel user={ADMIN} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('thresholds-error')).toHaveTextContent('Servizio non disponibile.')
    const retry = screen.getByTestId('thresholds-retry')
    expect(retry).toHaveAccessibleName('Riprova')
    fireEvent.click(retry)
    expect(await screen.findByTestId('thresholds-row-FASCICOLO_SELF_USE_MAX')).toHaveTextContent('350 kg')
    expect(screen.queryByTestId('thresholds-error')).toBeNull()
    expect(gets('/regulatory-thresholds/')).toBe(2)
  })
})

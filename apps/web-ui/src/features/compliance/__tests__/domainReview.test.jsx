// The domain review of wave E on the ADM-1 side (docs/specs/amministrazione-revisione-ondata-e.md):
// the structured reasons of an override (A8), the guard without the legal threshold (A6), the
// cumulative four eyes and the crossing of the fascicolo threshold of a correction (A2, A3), the
// policy of the previous campaign's weighings (A9), the thresholds the ADMINS add with a past
// date and a reason (A12), the CUAA group and the carried fascicolo of the Compliance tab (A5,
// A8) and the customer's document older than the weighing (A10).
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CompliancePolicyPanel from '../CompliancePolicyPanel'
import CustomerCompliancePanel from '../CustomerCompliancePanel'
import OilCorrectionFlyout from '../OilCorrectionFlyout'
import ThresholdsPanel from '../ThresholdsPanel'
import useCustomerDocumentActions from '../useCustomerDocumentActions'
import useMillingStartGuard from '../useMillingStartGuard'
import { REASON_CODES, structuredReasonBody, structuredReasonState } from '../complianceModel'

const wrap = (ui) => <EuiProvider colorMode="light">{ui}</EuiProvider>
const respond = (data, status = 200) => Promise.resolve(new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } }))
const ADMIN = { role: 'admin', policy_roles: { oil_correction_roles: 'admins' } }

let calls
function stubApi(routes) {
  calls = []
  vi.stubGlobal('fetch', vi.fn((url, init = {}) => {
    const path = String(url)
    const method = init.method || 'GET'
    calls.push({ path, method, body: init.body ? JSON.parse(init.body) : undefined })
    for (const [match, answer] of routes) {
      if (match(path, method)) return typeof answer === 'function' ? answer(path, init) : respond(answer)
    }
    return respond({ detail: 'not found' }, 404)
  }))
}

afterEach(() => vi.unstubAllGlobals())

const iso = (offsetDays) => {
  const day = new Date()
  day.setDate(day.getDate() + offsetDays)
  const pad = (value) => String(value).padStart(2, '0')
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
}

describe('the structured reasons (A8)', () => {
  it('mirror the rules of the server', () => {
    expect(REASON_CODES).toEqual(['caa_pending', 'sian_verified', 'other'])
    expect(structuredReasonState({ code: 'other', text: 'breve' })).toBe('short')
    expect(structuredReasonState({ code: 'other', text: 'Fascicolo in corso' })).toBe('ok')
    expect(structuredReasonState({ code: 'sian_verified', text: '' })).toBe('ok')
    expect(structuredReasonState({ code: 'caa_pending', date: '' })).toBe('date_required')
    expect(structuredReasonState({ code: 'caa_pending', date: iso(1) })).toBe('date_future')
    expect(structuredReasonState({ code: 'caa_pending', date: iso(-400) })).toBe('date_old')
    expect(structuredReasonState({ code: 'caa_pending', date: iso(-3) })).toBe('ok')
    expect(structuredReasonState({ code: 'sian_verified', text: 'x'.repeat(201) })).toBe('long')
    expect(structuredReasonState({ code: 'guessed' })).toBe('code')
  })

  it('give the bodies of the guard and of the delivery confirmation', () => {
    expect(structuredReasonBody({ code: 'caa_pending', date: '2026-11-15', text: ' CAA di Andria ' }, 'override_')).toEqual({
      override_reason_code: 'caa_pending', override_reason_date: '2026-11-15', override_reason: 'CAA di Andria' })
    expect(structuredReasonBody({ code: 'sian_verified', date: '2026-11-15', text: '' })).toEqual({
      reason_code: 'sian_verified', reason_date: null, reason: '' })
  })
})

describe('useMillingStartGuard with the structured reasons', { timeout: 20_000 }, () => {
  const ticket = { id: 4, queue_number: 12, status: 'queued', customer: { customer_number: 'F2ADM101' } }
  function Host({ onReady }) {
    const guard = useMillingStartGuard({ user: { role: 'tablet' } })
    onReady(guard)
    return wrap(<>{guard.element}</>)
  }

  it('sends the code and the day of a fascicolo being set up at the CAA', async () => {
    let guard
    render(<Host onReady={(value) => { guard = value }} />)
    let answer
    act(() => {
      answer = guard.onStartRefused(ticket, { code: 'fascicolo_required', reason_required: true, overridable: true, total_kg: '430.00',
        forecast_kg: '220.00', forecast_yield_percent: '22.00', threshold_kg: '350.00', reason_codes: REASON_CODES })
    })
    const modal = await screen.findByTestId('compliance-override-modal')
    expect(within(modal).getByTestId('compliance-override-totals')).toHaveTextContent('22,0')
    fireEvent.click(within(modal).getByTestId('compliance-override-reason-code-caa_pending').querySelector('input'))
    fireEvent.click(screen.getByTestId('compliance-override-confirm'))
    expect(screen.getByTestId('compliance-override-modal')).toBeInTheDocument() // no date yet
    fireEvent.change(screen.getByTestId('compliance-override-reason-date'), { target: { value: iso(1) } })
    fireEvent.click(screen.getByTestId('compliance-override-confirm'))
    expect(screen.getByTestId('compliance-override-modal')).toBeInTheDocument() // a day in the future
    fireEvent.change(screen.getByTestId('compliance-override-reason-date'), { target: { value: iso(-5) } })
    fireEvent.click(screen.getByTestId('compliance-override-confirm'))
    await expect(answer).resolves.toEqual({ retry: true, body: { override_reason_code: 'caa_pending', override_reason_date: iso(-5), override_reason: '' } })
  })

  it('takes the SIAN check without a date', async () => {
    let guard
    render(<Host onReady={(value) => { guard = value }} />)
    let answer
    act(() => { answer = guard.onStartRefused(ticket, { code: 'fascicolo_required', reason_required: true, overridable: true }) })
    const modal = await screen.findByTestId('compliance-override-modal')
    fireEvent.click(within(modal).getByTestId('compliance-override-reason-code-sian_verified').querySelector('input'))
    expect(screen.queryByTestId('compliance-override-reason-date')).toBeNull()
    fireEvent.click(screen.getByTestId('compliance-override-confirm'))
    await expect(answer).resolves.toEqual({ retry: true, body: { override_reason_code: 'sian_verified', override_reason_date: null, override_reason: '' } })
  })

  it('asks a reason when the legal threshold is missing (A6)', async () => {
    let guard
    render(<Host onReady={(value) => { guard = value }} />)
    let answer
    act(() => {
      answer = guard.onStartRefused(ticket, { code: 'threshold_missing', reason_required: true, overridable: true, threshold: 'FASCICOLO_SELF_USE_MAX', policy: 'confirm' })
    })
    const modal = await screen.findByTestId('compliance-override-modal')
    expect(modal).toHaveTextContent(/soglia di legge|legal threshold/i)
    fireEvent.change(screen.getByTestId('compliance-override-reason'), { target: { value: 'Soglia da registrare oggi' } })
    fireEvent.click(screen.getByTestId('compliance-override-confirm'))
    await expect(answer).resolves.toEqual({ retry: true, body: { override_reason_code: 'other', override_reason_date: null, override_reason: 'Soglia da registrare oggi' } })
  })
})

describe('OilCorrectionFlyout (A2, A3)', { timeout: 20_000 }, () => {
  const ticket = { id: 5, queue_number: 7, status: 'completed', customer: { customer_number: 'F2ADM102' },
    batch: { id: 8, oil_kg: '37.30', oil_liters: '40.72', oil_density_kg_per_l: '0.9160', oil_measured_unit: 'kg' } }

  it('previews the deviation from the oil measured at the completion and shows the crossing', async () => {
    const applied = { id: 1, status: 'applied', batch_id: 8, before_kg: '37.79', before_liters: '41.25', after_kg: '37.30', after_liters: '40.72',
      deviation_percent: '1.30', baseline_kg: '37.79', cumulative_deviation_percent: '1.30', crosses_fascicolo_threshold: false, reason: 'Prima',
      requested_by_username: 'admin', requested_at: '2026-11-18T10:00:00+01:00', measured_unit: 'kg', density: '0.9160' }
    stubApi([
      [(path) => path.includes('/oil-corrections/?batch_id=8'), { results: [applied] }],
      [(path) => path.endsWith('/admin-policy/compliance/'), { oil_correction_four_eyes_percent: '2.00' }],
    ])
    render(wrap(<OilCorrectionFlyout ticket={ticket} user={ADMIN} onClose={vi.fn()} initial={{ unit: 'kg', value: '36.80' }} />))
    const preview = await screen.findByTestId('oilcorr-deviation')
    await waitFor(() => expect(preview).toHaveTextContent('1,34'))
    expect(preview).toHaveTextContent('2,62') // from 37.79: the second user is needed
    expect(screen.getByTestId('oilcorr-value')).toHaveValue(36.8)
    expect(screen.getByTestId('oilcorr-history-cumulative-1')).toHaveTextContent('1,30')
  })

  it('says when a pending correction crosses the fascicolo threshold', async () => {
    const pending = { id: 2, status: 'pending', batch_id: 8, before_kg: '349.00', before_liters: '381.00', after_kg: '351.00', after_liters: '383.19',
      deviation_percent: '0.57', baseline_kg: '349.00', cumulative_deviation_percent: '0.57', crosses_fascicolo_threshold: true,
      requires_second_approval: true, reason: 'Rilettura', requested_by_username: 'admin', can_approve: false, can_cancel: true,
      requested_at: '2026-11-18T10:00:00+01:00', measured_unit: 'kg', density: '0.9160' }
    stubApi([
      [(path) => path.includes('/oil-corrections/?batch_id=8'), { results: [pending] }],
      [(path) => path.endsWith('/admin-policy/compliance/'), { oil_correction_four_eyes_percent: '2.00' }],
    ])
    render(wrap(<OilCorrectionFlyout ticket={ticket} user={ADMIN} onClose={vi.fn()} />))
    expect(await screen.findByTestId('oilcorr-crosses-threshold')).toBeInTheDocument()
  })
})

describe('the administrative panels of the review', { timeout: 20_000 }, () => {
  it('saves the days of the previous campaign\'s weighings as a number (A9)', async () => {
    const policy = { self_use_cap_kg: null, self_use_prewarning_ratio: '0.80', self_use_policy: 'confirm', forecast_yield_mode: 'history',
      forecast_yield_percent: null, forecast_yield_fallback_percent: '20.00', oil_correction_roles: 'admins',
      oil_correction_four_eyes_percent: '2.00', oil_edit_lock: 'completion', self_use_previous_weighings_days: 30,
      legal_threshold_kg: '350.00', threshold_kg: '350.00', mill_history_yield_percent: null, mill_history_batches: 0, campaigns: [] }
    stubApi([
      [(path, method) => path.endsWith('/admin-policy/compliance/') && method === 'PATCH', (path, init) => respond({ ...policy, ...JSON.parse(init.body), warnings: [] })],
      [(path) => path.endsWith('/admin-policy/compliance/'), policy],
    ])
    render(wrap(<CompliancePolicyPanel user={ADMIN} onSaved={vi.fn()} />))
    const field = await screen.findByTestId('policy-forecast-previous-days')
    expect(field).toHaveValue(30)
    fireEvent.change(field, { target: { value: '45' } })
    fireEvent.click(screen.getByTestId('policy-compliance-save'))
    await waitFor(() => expect(calls.some((call) => call.method === 'PATCH')).toBe(true))
    expect(calls.find((call) => call.method === 'PATCH').body).toEqual({ self_use_previous_weighings_days: 45 })
  })

  it('lets an admin add a version, with the reason of a past date (A12)', async () => {
    const rows = [{ id: 1, code: 'CASH_LIMIT', value: '5000', unit: 'EUR', period: 'operation', valid_from: '2023-01-01', valid_to: null,
      source_title: 'D.Lgs. 231/2007', source_url: '', notes: '', in_force: true, editable_value: false }]
    stubApi([
      [(path, method) => path.endsWith('/regulatory-thresholds/') && method === 'POST', { ...rows[0], id: 2 }],
      [(path) => path.endsWith('/regulatory-thresholds/'), { results: rows }],
    ])
    render(wrap(<ThresholdsPanel user={ADMIN} onSaved={vi.fn()} />))
    fireEvent.click(await screen.findByTestId('thresholds-new'))
    const flyout = await screen.findByTestId('thresholds-new-flyout')
    expect(within(flyout).queryByTestId('thresholds-new-reason')).toBeNull()
    fireEvent.change(within(flyout).getByTestId('thresholds-new-value'), { target: { value: '4000' } })
    const day = within(flyout).getByTestId('thresholds-new-valid-from')
    fireEvent.change(day.tagName === 'INPUT' ? day : day.querySelector('input'), { target: { value: '01/01/2025' } })
    const reason = await within(flyout).findByTestId('thresholds-new-reason')
    fireEvent.change(reason, { target: { value: 'Norma pubblicata e registrata in ritardo' } })
    fireEvent.click(within(flyout).getByTestId('thresholds-save'))
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true))
    expect(calls.find((call) => call.method === 'POST').body).toMatchObject({ code: 'CASH_LIMIT', value: '4000', valid_from: '2025-01-01',
      reason: 'Norma pubblicata e registrata in ritardo' })
  })
})

describe('the Compliance tab and the customer document (A5, A8, A10)', { timeout: 20_000 }, () => {
  const body = {
    customer_id: 9, customer_number: 'F2ADM101', cuaa: '', cuaa_source: 'tax_code',
    campaign: { id: 3, label: '2026/27', is_current: true }, campaigns: [{ id: 3, label: '2026/27', is_current: true }],
    profile: { exists: false, oil_destination: 'unknown', fascicolo_status: 'to_reconfirm', fascicolo_checked_on: '2025-10-02', external_oil_kg: '0.00',
      forecast_yield_percent: null, notes: '', collected_at: null, updated_at: null },
    evaluation: { status: 'green', fascicolo_ok: true, required_reason: null, loaded_kg: '400.00', external_kg: '0.00', forecast_kg: '0.00',
      total_kg: '400.00', threshold_kg: '350.00', residual_kg: '-50.00', monthly_reg_max_kg: '700.00', forecast_yield_percent: '20.00',
      forecast_yield_source: 'fallback', is_current_campaign: true, group_size: 2, group_key: 'F2ADM101', group_destination: 'sale_own',
      fascicolo_status: 'to_reconfirm', fascicolo_carried_over: true, warnings: [],
      codes: [{ code: 'FASCICOLO_TO_RECONFIRM', severity: 'warning', customer_ids: [9] }, { code: 'COMPLIANCE_PROFILE_CONFLICT', severity: 'warning', fields: ['oil_destination'] }],
      members: [
        { customer_id: 9, customer_number: 'F2ADM101', display_name: 'Rosso Uno', oil_destination: 'unknown', fascicolo_status: 'to_reconfirm',
          fascicolo_ok: true, fascicolo_carried_over: true, loaded_kg: '400.00', external_kg: '0.00', forecast_kg: '0.00' },
        { customer_id: 10, customer_number: 'F2ADM102', display_name: 'Rosso Due', oil_destination: 'sale_own', fascicolo_status: 'unknown',
          fascicolo_ok: false, fascicolo_carried_over: false, loaded_kg: '0.00', external_kg: '0.00', forecast_kg: '0.00' },
      ] },
    sources: [], warnings: [],
  }

  it('shows the group of the CUAA and the fascicolo to confirm again', async () => {
    stubApi([[(path) => path.includes('/customers/9/compliance/'), body]])
    render(wrap(<CustomerCompliancePanel customer={{ id: 9, customer_number: 'F2ADM101' }} user={{ role: 'office' }} onChanged={vi.fn()} />))
    expect(await screen.findByTestId('compliance-reconfirm-callout')).toBeInTheDocument()
    expect(screen.getByTestId('compliance-group-member-10')).toHaveTextContent('F2ADM102')
    expect(screen.getByTestId('compliance-group-member-9')).toHaveTextContent('400')
    expect(screen.getByTestId('compliance-group-destination')).toBeInTheDocument()
    expect(screen.getByTestId('compliance-badge-FASCICOLO_TO_RECONFIRM')).toBeInTheDocument()
    // the carried state is shown, never offered
    const option = within(screen.getByTestId('compliance-fascicolo')).getByRole('option', { name: /riconfermare|confirmed again/i })
    expect(option).toBeDisabled()
  })

  it('keeps the document modal open on a date older than the weighing by more than 3 days', async () => {
    stubApi([[(path, method) => path.includes('/weighings/5/customer-document/') && method === 'PUT', (_path, init) => respond({
      weighing_id: 5, version: 4, customer_document: JSON.parse(init.body), changed: true,
      warnings: [{ code: 'document_date_early', severity: 'warning', days: 5 }] })]])
    const onChanged = vi.fn()
    const { result } = renderHook(() => useCustomerDocumentActions({ user: { role: 'office' }, onChanged }))
    act(() => result.current.actions[0].onClick({ id: 5, version: 3, occurred_at: '2026-11-16T09:00:00+01:00', customer_document: { number: '', date: null } }))
    const { rerender } = render(wrap(result.current.element))
    fireEvent.change(screen.getByTestId('custdoc-number'), { target: { value: 'DDT 7' } })
    fireEvent.click(screen.getByTestId('custdoc-save'))
    expect(await screen.findByTestId('custdoc-warning-early')).toHaveTextContent('5')
    expect(onChanged).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('custdoc-close'))
    rerender(wrap(result.current.element))
    expect(onChanged).toHaveBeenCalledWith({ quiet: true })
  })
})

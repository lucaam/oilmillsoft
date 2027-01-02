import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'
import { expectNoSubmit } from '../../../test/confirm'
import i18n from '../../../i18n'


import { DATA_CHANGED_EVENT } from '../../../lib/api'
import { millToday } from '../../../lib/format'
import CooperativePage from '../../../pages/CooperativePage'
import ContributionsTab from '../ContributionsTab'
import MembersTab from '../MembersTab'
import RistorniTab from '../RistorniTab'
import SettlementsTab from '../SettlementsTab'
import SharesTab from '../SharesTab'
import { findToast } from '../../../test/toasts'

// What the tabs of the cooperative send and show, written before their move to Mantine: the campaign
// of the page, the shares and their voids, a contribution and a commitment, a member's exit, a ristorno
// from its resolution to its approval, a plan created and computed, an advance voided, one payment per
// double click. Library-independent: subjects, roles and the requests at the fetch boundary.
const office = { id: 3, role: 'office' }
const admin = { id: 1, role: 'admin' }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const page = (results) => ({ count: results.length, next: null, previous: null, results })
const wrap = (node) => renderUi(node, { route: '/cooperative' })
const pause = () => new Promise((resolve) => setTimeout(resolve, 50))
// an answer held back until the test releases it with its body
function held() {
  let resolve
  const promise = new Promise((done) => { resolve = done })
  return { promise, release: (body) => resolve(response(body)) }
}
const chooseCampaign = (campaign) => fireEvent.change(screen.getByTestId('cooperative-campaign'), { target: { value: String(campaign.id) } })

function server(routes) {
  const writes = []
  const reads = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method === 'GET') reads.push(path)
    else writes.push({ method, path, body: typeof init.body === 'string' ? JSON.parse(init.body) : null })
    for (const [pattern, answer] of routes) {
      if (typeof pattern === 'string' ? path.startsWith(pattern) && method === 'GET' : pattern.test(`${method} ${path}`)) {
        const value = typeof answer === 'function' ? answer({ path, body: typeof init.body === 'string' ? JSON.parse(init.body) : null }) : answer
        if (value instanceof Promise) return value
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  }))
  return { writes, reads }
}

const CAMPAIGN = { id: 4, label: '2026/27', start_date: '2026-07-01', end_date: '2027-06-30' }
const EARLIER = { id: 3, label: '2025/26', start_date: '2025-07-01', end_date: '2026-06-30' }
const OVERVIEW = { cooperative_mode: 'on', enabled: true, member_delivery_default: 'contribution', member_invoice_mode: 'cooperative_issues',
  advance_max_ratio: '0.80', ristorno_withholding: 'off', share_nominal_value: '25.00', share_value_min: null, share_value_max: null,
  campaign: CAMPAIGN, campaigns: [CAMPAIGN, EARLIER] }
const REF = { id: 9, number: 1, full_name: 'Socio Uno', customer_id: 30, status: 'active' }
const MOVEMENT = { id: 5, kind: 'subscription', occurred_on: '2026-11-20', shares: 4, amount: '100.00', voided_at: null }
const MEMBER = { id: 9, number: 1, category: 'cooperator', status: 'active', customer: { id: 30, customer_number: 'C0030', full_name: 'Socio Uno' },
  admission_date: '2026-05-01', exit_date: null, admission_resolution: 'Delibera n. 1',
  shares: { shares: 4, subscribed: '100.00', paid: '100.00', outstanding: '0.00' }, files: { application: null, admission: null, exit: null },
  share_movements: [MOVEMENT], commitments: [], withholding_eligible: null, withholding_proposal: { proposed: null, reason: 'vat_regime_unknown' } }
const RISTORNO = { id: 3, campaign: CAMPAIGN, resolution_date: '2026-11-20', resolution_ref: 'Assemblea del 20/11', total_amount: '1000.00',
  basis: 'value', capital_percent: '0.00', status: 'draft', allocated: '0.00', legal_note: 'art. 12 DPR 601/1973', allocations: [] }
const PLAN = { id: 2, kind: 'regular', status: 'draft', campaign: CAMPAIGN, adjusts_id: null, warnings: [], pools: [
  { id: 5, category: null, is_organic: false, certification: null, method: 'per_kg_olives', unit_price: '1.0000', quality_grid: [] }],
members: [{ member: REF, kg: '1000.000', value: '1000.00', advances: '300.00', balance: '700.00' }], lines: [], total_kg: '1000.000', total_value: '1000.00' }
const PREVALENCE = { campaign_id: 4, campaign: '2026/27', period_start: '2026-07-01', period_end: '2027-06-30', members_kg: '600.000',
  purchases_kg: '400.000', own_kg: '0.000', kg_ratio_percent: '60.0', members_value: '600.00', purchases_value: '400.00', value_ratio_percent: '60.0',
  services_members: '0.00', services_total: '0.00', services_ratio_percent: null, weighted_ratio_percent: '60.0', threshold_percent: '50.0', warnings: [] }
const COMMITMENT = { id: 2, member: REF, campaign: CAMPAIGN, hectares: '2.50', expected_kg: '8000.000', obligation: 'all_production',
  delivery_mode: null, effective_delivery_mode: 'contribution', notes: '', delivered_kg: '0.000', shortfall_kg: '8000.000', warnings: [] }
const CONTRIBUTION = { id: 6, received_at: '2026-11-20T09:00:00+01:00', member: REF, kg: '320.000', receipt_number: 12,
  queue_ticket_id: null, pending_confirmations: [] }
const ALLOCATION = { id: 1, member: REF, amount: '1000.00', capital_amount: '0.00', cash_amount: '1000.00', withholding_amount: '0.00' }
const ADVANCE = { id: 15, kind: 'advance', member: REF, campaign: '2026/27', amount: '300.00', due_on: '2026-11-25', warnings: [], payments: [],
  nature: 'contribution', payable: { kind: 'member_settlement', id: 15, amount: '300.00', paid: '0.00', residual: '300.00', state: 'open', warnings: [] } }

afterEach(() => vi.unstubAllGlobals())

describe('CooperativePage', () => {
  it('reads the tabs for the campaign chosen', async () => {
    const { reads } = server([['/cooperative/overview/', OVERVIEW], ['/cooperative/contributions/', page([])]])
    wrap(<CooperativePage user={office} />)
    expect(await screen.findByTestId('cooperative-contributions-table')).toBeInTheDocument()
    await waitFor(() => expect(reads.some((read) => read.startsWith('/cooperative/contributions/?campaign_id=4'))).toBe(true))
    fireEvent.change(screen.getByTestId('cooperative-campaign'), { target: { value: '3' } })
    await waitFor(() => expect(reads.some((read) => read.startsWith('/cooperative/contributions/?campaign_id=3'))).toBe(true))
  })

  it('keeps the members and the shares, which no campaign scopes, when another campaign is chosen', async () => {
    const { reads } = server([['/cooperative/overview/', OVERVIEW], ['/cooperative/members/', page([MEMBER])]])
    const membersRead = () => reads.filter((read) => read.startsWith('/cooperative/members/')).length
    for (const tab of ['members', 'shares']) {
      const { unmount } = renderUi(<CooperativePage user={admin} />, { route: `/cooperative?tab=${tab}` })
      expect(await screen.findByTestId(tab === 'members' ? 'cooperative-member-row-1' : 'cooperative-shares-row-1')).toBeInTheDocument()
      const before = membersRead()
      chooseCampaign(EARLIER)
      await act(pause)
      expect(screen.getByTestId('cooperative-campaign')).toHaveValue(String(EARLIER.id))
      expect(membersRead()).toBe(before)
      unmount()
    }
  })

  it('says when the cooperative cannot be read, and reads it again on request', async () => {
    let calls = 0
    server([['/cooperative/overview/', () => {
      calls += 1
      return calls === 1 ? [{ detail: 'Errore interno.' }, 500] : { ...OVERVIEW, enabled: false, cooperative_mode: 'off' }
    }]])
    wrap(<CooperativePage user={admin} />)
    expect(await screen.findByTestId('cooperative-error')).toHaveTextContent('Errore interno.')
    expect(screen.queryByTestId('cooperative-off')).toBeNull()
    fireEvent.click(screen.getByTestId('cooperative-retry'))
    expect(await screen.findByTestId('cooperative-off')).toBeInTheDocument()
    expect(screen.queryByTestId('cooperative-error')).toBeNull()
  })

  it('shows another campaign without the rows, prevalence, read errors or refusal of the previous one', async () => {
    server([
      ['/cooperative/overview/', OVERVIEW],
      [/^POST \/cooperative\/contributions\/$/, [{ code: 'weighing_not_validated', detail: 'La pesata non è validata.' }, 409]],
      ['/cooperative/contributions/?campaign_id=4', page([CONTRIBUTION])],
      ['/cooperative/contributions/?campaign_id=3', page([])],
      ['/cooperative/prevalence/?campaign_id=4', PREVALENCE],
      ['/cooperative/prevalence/?campaign_id=3', [{ detail: 'Prevalenza non calcolabile.' }, 500]],
      ['/cooperative/commitments/?campaign_id=4', [{ detail: 'Impegni non leggibili.' }, 500]],
      ['/cooperative/commitments/?campaign_id=3', { results: [{ ...COMMITMENT, campaign: EARLIER }] }],
    ])
    renderUi(<CooperativePage user={admin} />, { route: '/cooperative?tab=contributions' })
    expect(await screen.findByTestId('cooperative-contribution-row-6')).toBeInTheDocument()
    expect(await screen.findByTestId('cooperative-prevalence-kg')).toHaveTextContent('60,0%')
    expect(await within(screen.getByTestId('cooperative-commitments')).findByRole('alert')).toHaveTextContent('Impegni non leggibili.')
    fireEvent.change(screen.getByTestId('cooperative-contribution-weighing'), { target: { value: '101' } })
    fireEvent.click(screen.getByTestId('cooperative-contribution-record'))
    expect(await screen.findByTestId('cooperative-contributions-error')).toHaveTextContent('La pesata non è validata.')

    chooseCampaign(EARLIER)
    expect(screen.queryByTestId('cooperative-contributions-error')).toBeNull()
    expect(await screen.findByTestId('cooperative-commitment-row-1')).toBeInTheDocument()
    expect(await within(screen.getByTestId('cooperative-prevalence')).findByRole('alert')).toHaveTextContent('Prevalenza non calcolabile.')
    expect(screen.queryByTestId('cooperative-prevalence-kg')).toBeNull()
    expect(within(screen.getByTestId('cooperative-commitments')).queryByRole('alert')).toBeNull()
    expect(screen.queryByTestId('cooperative-contribution-row-6')).toBeNull()
  })

  it('never lets a late answer of the previous campaign replace the ristorni of the one chosen', async () => {
    const late = held()
    const { reads } = server([
      ['/cooperative/overview/', OVERVIEW],
      ['/cooperative/ristorni/?campaign_id=4', () => late.promise],
      ['/cooperative/ristorni/?campaign_id=3', { results: [{ ...RISTORNO, id: 8, campaign: EARLIER, resolution_ref: 'Assemblea 2025' }] }],
    ])
    renderUi(<CooperativePage user={admin} />, { route: '/cooperative?tab=ristorni' })
    await waitFor(() => expect(reads.some((read) => read.startsWith('/cooperative/ristorni/?campaign_id=4'))).toBe(true))
    chooseCampaign(EARLIER)
    expect(await screen.findByTestId('cooperative-ristorno-8')).toBeInTheDocument()
    await act(async () => {
      late.release({ results: [RISTORNO] })
      await pause()
    })
    expect(screen.getByTestId('cooperative-ristorno-8')).toBeInTheDocument()
    expect(screen.queryByTestId('cooperative-ristorno-3')).toBeNull()
  })

  it('leaves the ristorni and the refusal of one behind as soon as another campaign is chosen', async () => {
    const earlier = held()
    server([
      ['/cooperative/overview/', OVERVIEW],
      [/^POST \/cooperative\/ristorni\/3\/approve\/$/, [{ code: 'cooperative_mode_off', detail: 'x' }, 409]],
      ['/cooperative/ristorni/?campaign_id=4', { results: [{ ...RISTORNO, allocations: [ALLOCATION] }] }],
      ['/cooperative/ristorni/?campaign_id=3', () => earlier.promise],
    ])
    renderUi(<CooperativePage user={admin} />, { route: '/cooperative?tab=ristorni' })
    fireEvent.click(await screen.findByTestId('cooperative-ristorno-approve-3'))
    expect(await screen.findByTestId('cooperative-ristorni-error')).toHaveTextContent('Le funzioni della cooperativa sono spente')
    chooseCampaign(EARLIER)
    // the earlier campaign still being read: nothing of the other one on screen meanwhile
    expect(screen.queryByTestId('cooperative-ristorni-error')).toBeNull()
    expect(screen.queryByTestId('cooperative-ristorno-3')).toBeNull()
    await act(async () => { earlier.release({ results: [{ ...RISTORNO, id: 8, campaign: EARLIER }] }) })
    expect(await screen.findByTestId('cooperative-ristorno-8')).toBeInTheDocument()
    expect(screen.queryByTestId('cooperative-ristorni-error')).toBeNull()
  })

  it('leaves the settlements and the failure of a statement behind as soon as another campaign is chosen', async () => {
    const earlier = held()
    server([
      ['/cooperative/overview/', OVERVIEW],
      [/^GET \/cooperative\/members\/9\/statement\//, [{}, 500]],
      ['/cooperative/plans/?campaign_id=4', { campaign: CAMPAIGN, results: [PLAN] }],
      ['/cooperative/plans/?campaign_id=3', { campaign: EARLIER, results: [] }],
      ['/cooperative/settlements/?campaign_id=4', page([ADVANCE])],
      ['/cooperative/settlements/?campaign_id=3', () => earlier.promise],
      ['/cooperative/members/', page([MEMBER])],
    ])
    renderUi(<CooperativePage user={admin} />, { route: '/cooperative?tab=settlements' })
    fireEvent.click(await screen.findByTestId('cooperative-settlement-statement-15'))
    expect(await screen.findByTestId('cooperative-settlements-error')).toHaveTextContent('Impossibile scaricare il prospetto.')
    chooseCampaign(EARLIER)
    expect(screen.queryByTestId('cooperative-settlements-error')).toBeNull()
    expect(screen.queryByTestId('cooperative-settlement-row-15')).toBeNull()
    await act(async () => { earlier.release(page([{ ...ADVANCE, id: 16, campaign: '2025/26' }])) })
    expect(await screen.findByTestId('cooperative-settlement-row-16')).toBeInTheDocument()
    expect(screen.queryByTestId('cooperative-settlements-error')).toBeNull()
  })
})

describe('SharesTab', () => {
  it('records a subscription by shares at the nominal value, then voids a movement with its reason', async () => {
    const { writes } = server([
      [/^POST \/cooperative\/members\/9\/shares\/$/, [MEMBER, 201]],
      [/^POST \/cooperative\/share-movements\/5\/void\/$/, { ...MEMBER, share_movements: [{ ...MOVEMENT, voided_at: '2026-11-27T10:00:00+01:00' }] }],
      ['/cooperative/members/9/', MEMBER],
      ['/cooperative/members/', page([MEMBER])],
    ])
    wrap(<SharesTab user={admin} overview={OVERVIEW} />)
    expect(await screen.findByTestId('cooperative-shares-row-1')).toHaveTextContent('100,00')
    expect(screen.getByTestId('cooperative-shares-statute')).toHaveTextContent('25,00')
    fireEvent.click(screen.getByTestId('cooperative-shares-record-1'))
    const modal = await screen.findByTestId('cooperative-shares-modal')
    fireEvent.change(within(modal).getByTestId('cooperative-shares-count'), { target: { value: '4' } })
    fireEvent.click(within(modal).getByTestId('cooperative-shares-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toEqual({ method: 'POST', path: '/cooperative/members/9/shares/', body: { kind: 'subscription', occurred_on: millToday(), shares: 4 } })
    await waitFor(() => expect(screen.queryByTestId('cooperative-shares-modal')).toBeNull())
    await findToast('Movimento registrato.', 'green')
    const movements = await screen.findByTestId('cooperative-shares-movements')
    fireEvent.click(within(movements).getByTestId('cooperative-share-void-5'))
    const confirm = await screen.findByTestId('cooperative-share-void-modal')
    fireEvent.change(within(confirm).getByTestId('cooperative-share-void-modal-reason'), { target: { value: 'No' } })
    fireEvent.click(within(confirm).getByTestId('cooperative-share-void-modal-confirm'))
    await pause()
    expect(writes).toHaveLength(1)
    fireEvent.change(within(confirm).getByTestId('cooperative-share-void-modal-reason'), { target: { value: 'Doppio' } })
    fireEvent.click(within(confirm).getByTestId('cooperative-share-void-modal-confirm'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1]).toEqual({ method: 'POST', path: '/cooperative/share-movements/5/void/', body: { reason: 'Doppio' } })
  })

  it('shows the ristorno to capital as the server records it, net of the withholding, without a void', async () => {
    const net = { id: 6, kind: 'ristorno_capital', occurred_on: '2027-03-01', shares: null, amount: '87.50', voided_at: null }
    server([['/cooperative/members/9/', { ...MEMBER, share_movements: [MOVEMENT, net] }], ['/cooperative/members/', page([MEMBER])]])
    wrap(<SharesTab user={admin} overview={OVERVIEW} />)
    fireEvent.click(await screen.findByTestId('cooperative-shares-show-1'))
    const row = await screen.findByTestId('cooperative-share-movement-6')
    expect(row).toHaveTextContent('Ristorno a capitale')
    expect(row).toHaveTextContent('87,50')
    expect(within(row).queryByTestId('cooperative-share-void-6')).toBeNull()
    expect(screen.getByTestId('cooperative-share-void-5')).toBeInTheDocument()
  })

  it('asks a reason for a movement outside the statute, then sends it acknowledged', async () => {
    let calls = 0
    const { writes } = server([
      [/^POST \/cooperative\/members\/9\/shares\/$/, () => {
        calls += 1
        return calls === 1
          ? [{ code: 'confirmation_required', detail: 'Conferma', warnings: [{ code: 'share_value_out_of_statute', confirm: true, subscribed: '5000.00' }] }, 409]
          : [MEMBER, 201]
      }],
      ['/cooperative/members/', page([MEMBER])],
    ])
    wrap(<SharesTab user={admin} overview={OVERVIEW} />)
    fireEvent.click(await screen.findByTestId('cooperative-shares-record-1'))
    const modal = await screen.findByTestId('cooperative-shares-modal')
    fireEvent.change(within(modal).getByTestId('cooperative-shares-kind'), { target: { value: 'payment' } })
    fireEvent.change(within(modal).getByTestId('cooperative-shares-amount'), { target: { value: '5000' } })
    fireEvent.click(within(modal).getByTestId('cooperative-shares-save'))
    const warning = await within(modal).findByTestId('cooperative-shares-confirm-warning-share_value_out_of_statute')
    expect(within(modal).getByTestId('cooperative-shares-confirm-warnings')).toContainElement(warning)
    expect(warning).toHaveTextContent('Capitale del socio 5000,00 € fuori dai valori dello statuto.')
    fireEvent.change(within(modal).getByTestId('cooperative-shares-confirm-reason'), { target: { value: 'Deliberato dal consiglio' } })
    const save = within(modal).getByTestId('cooperative-shares-save')
    // right after the question neither a click nor Enter confirms it, the reason typed or not
    expect(within(modal).getByRole('group', { name: 'Avvisi da confermare' })).toHaveFocus()
    expectNoSubmit(save)
    fireEvent.click(save)
    fireEvent.submit(within(modal).getByTestId('cooperative-shares-amount').closest('form'))
    await waitFor(() => expect(save).toBeEnabled(), { timeout: 2000 })
    expect(writes).toHaveLength(1)
    fireEvent.click(save)
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[0].body).toEqual({ kind: 'payment', occurred_on: millToday(), amount: '5000' })
    expect(writes[1].body).toEqual({ kind: 'payment', occurred_on: millToday(), amount: '5000', acknowledge: ['share_value_out_of_statute'],
      reason: 'Deliberato dal consiglio' })
  })
})

describe('ContributionsTab', () => {
  it('records a validated own weighing as a contribution, and an administrator adds a commitment', async () => {
    const { writes } = server([
      [/^POST \/cooperative\/contributions\/$/, [{ id: 6, kg: '320.000' }, 201]],
      [/^POST \/cooperative\/commitments\/$/, [{ id: 2 }, 201]],
      ['/cooperative/contributions/', page([])],
      ['/cooperative/prevalence/', { kg_ratio_percent: null, value_ratio_percent: null, members_kg: '0.000', purchases_kg: '0.000', warnings: [] }],
      ['/cooperative/commitments/', { results: [] }],
      ['/cooperative/members/', page([MEMBER])],
    ])
    wrap(<ContributionsTab user={admin} campaign={CAMPAIGN} />)
    fireEvent.change(await screen.findByTestId('cooperative-contribution-weighing'), { target: { value: '101' } })
    fireEvent.click(screen.getByTestId('cooperative-contribution-record'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toEqual({ method: 'POST', path: '/cooperative/contributions/', body: { weighing_id: 101 } })
    await findToast('Conferimento di 320 kg registrato.', 'green')
    fireEvent.click(screen.getByTestId('cooperative-commitment-new'))
    const modal = await screen.findByTestId('cooperative-commitment-modal')
    await waitFor(() => expect(within(modal).getByRole('option', { name: '1 - Socio Uno' })).toBeInTheDocument())
    fireEvent.change(within(modal).getByTestId('cooperative-commitment-hectares'), { target: { value: '2,5' } })
    fireEvent.change(within(modal).getByTestId('cooperative-commitment-expected'), { target: { value: '8000' } })
    fireEvent.change(within(modal).getByTestId('cooperative-commitment-mode'), { target: { value: 'service' } })
    fireEvent.click(within(modal).getByTestId('cooperative-commitment-save'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1]).toEqual({ method: 'POST', path: '/cooperative/commitments/', body: {
      member_id: 9, campaign_id: 4, obligation: 'all_production', delivery_mode: 'service', hectares: '2.5', expected_kg: '8000' } })
  })

  it('says why a weighing is refused, and keeps saying it when the list is read again', async () => {
    let listed = 0
    const contribution = { id: 6, received_at: '2026-11-20T09:00:00+01:00', member: REF, kg: '320.000', receipt_number: 12,
      queue_ticket_id: null, pending_confirmations: [] }
    server([
      [/^POST \/cooperative\/contributions\/$/, [{ code: 'weighing_not_validated', detail: 'La pesata non è validata.' }, 409]],
      ['/cooperative/contributions/', () => page((listed += 1) > 1 ? [contribution] : [])],
    ])
    wrap(<ContributionsTab user={office} campaign={CAMPAIGN} />)
    fireEvent.change(await screen.findByTestId('cooperative-contribution-weighing'), { target: { value: '101' } })
    fireEvent.click(screen.getByTestId('cooperative-contribution-record'))
    expect(await screen.findByTestId('cooperative-contributions-error')).toHaveTextContent('La pesata non è validata.')
    // another change announced: the list read again (its new row drawn) leaves the refusal on screen
    act(() => { window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event: 'purchases.updated', id: 7 } })) })
    expect(await screen.findByTestId('cooperative-contribution-row-6')).toBeInTheDocument()
    expect(screen.getByTestId('cooperative-contributions-error')).toHaveTextContent('La pesata non è validata.')
  })

  it('takes the failure of the commitments away once they are read again after a save', async () => {
    let listed = 0
    server([
      [/^POST \/cooperative\/commitments\/$/, [{ id: 2 }, 201]],
      ['/cooperative/contributions/', page([])],
      ['/cooperative/prevalence/', PREVALENCE],
      ['/cooperative/commitments/', () => ((listed += 1) > 1 ? { results: [COMMITMENT] } : [{ detail: 'Impegni non leggibili.' }, 500])],
      ['/cooperative/members/', page([MEMBER])],
    ])
    wrap(<ContributionsTab user={admin} campaign={CAMPAIGN} />)
    const commitments = await screen.findByTestId('cooperative-commitments')
    expect(await within(commitments).findByRole('alert')).toHaveTextContent('Impegni non leggibili.')
    fireEvent.click(within(commitments).getByTestId('cooperative-commitment-new'))
    const modal = await screen.findByTestId('cooperative-commitment-modal')
    await waitFor(() => expect(within(modal).getByRole('option', { name: '1 - Socio Uno' })).toBeInTheDocument())
    fireEvent.click(within(modal).getByTestId('cooperative-commitment-save'))
    expect(await within(commitments).findByTestId('cooperative-commitment-row-1')).toBeInTheDocument()
    expect(within(commitments).queryByRole('alert')).toBeNull()
  })

  it('takes the failure of the prevalence away once it is read again, in the language chosen', async () => {
    let read = 0
    server([
      ['/cooperative/contributions/', page([])],
      ['/cooperative/prevalence/', () => ((read += 1) > 1 ? PREVALENCE : [{ detail: 'Prevalenza non calcolabile.' }, 500])],
      ['/cooperative/commitments/', { results: [] }],
    ])
    wrap(<ContributionsTab user={admin} campaign={CAMPAIGN} />)
    const prevalence = await screen.findByTestId('cooperative-prevalence')
    expect(await within(prevalence).findByRole('alert')).toHaveTextContent('Prevalenza non calcolabile.')
    try {
      await act(() => i18n.changeLanguage('en'))
      expect(await within(prevalence).findByTestId('cooperative-prevalence-kg')).toHaveTextContent('60.0%')
      expect(within(prevalence).queryByRole('alert')).toBeNull()
    } finally {
      await act(() => i18n.changeLanguage('it'))
    }
  })
})

describe('the commitment of a member', () => {
  it('puts a refused choice under its field, with the choices the server admits', async () => {
    server([
      [/^POST \/cooperative\/commitments\/$/, [{ code: 'invalid_value', detail: 'Valori ammessi (obligation).', field: 'obligation',
        allowed: ['all_production', 'quota'] }, 400]],
      ['/cooperative/contributions/', page([])],
      ['/cooperative/prevalence/', { warnings: [] }],
      ['/cooperative/commitments/', { results: [] }],
      ['/cooperative/members/', page([MEMBER])],
    ])
    wrap(<ContributionsTab user={admin} campaign={CAMPAIGN} />)
    fireEvent.click(await screen.findByTestId('cooperative-commitment-new'))
    const modal = await screen.findByTestId('cooperative-commitment-modal')
    await waitFor(() => expect(within(modal).getByRole('option', { name: '1 - Socio Uno' })).toBeInTheDocument())
    fireEvent.click(within(modal).getByTestId('cooperative-commitment-save'))
    expect(await within(modal).findByText('Valore non valido. Ammessi: Tutta la produzione, Una quota.')).toBeInTheDocument()
    expect(within(modal).queryByTestId('cooperative-commitment-error')).toBeNull()
  })

  it('says when the members cannot be read, never an empty choice, and reads them again on request', async () => {
    let read = 0
    server([
      ['/cooperative/contributions/', page([])],
      ['/cooperative/prevalence/', { warnings: [] }],
      ['/cooperative/commitments/', { results: [] }],
      ['/cooperative/members/', () => ((read += 1) > 1 ? page([MEMBER]) : [{ detail: 'Errore interno.' }, 500])],
    ])
    wrap(<ContributionsTab user={admin} campaign={CAMPAIGN} />)
    fireEvent.click(await screen.findByTestId('cooperative-commitment-new'))
    const modal = await screen.findByTestId('cooperative-commitment-modal')
    expect(await within(modal).findByTestId('cooperative-commitment-members-error')).toHaveTextContent('Errore interno.')
    expect(within(modal).getByTestId('cooperative-commitment-save')).toBeDisabled()
    fireEvent.click(within(modal).getByTestId('cooperative-commitment-members-error-retry'))
    expect(await within(modal).findByRole('option', { name: '1 - Socio Uno' })).toBeInTheDocument()
    expect(within(modal).queryByTestId('cooperative-commitment-members-error')).toBeNull()
    expect(within(modal).getByTestId('cooperative-commitment-member')).toHaveValue('9')
  })
})

describe('the change of a commitment', () => {
  it('sends only the fields changed of a member\'s commitment', async () => {
    const { writes } = server([
      [/^PATCH \/cooperative\/commitments\/2\/$/, { ...COMMITMENT, expected_kg: '9000.000', delivery_mode: 'service' }],
      ['/cooperative/contributions/', page([])],
      ['/cooperative/prevalence/', { warnings: [] }],
      ['/cooperative/commitments/', { results: [COMMITMENT] }],
      ['/cooperative/members/', page([MEMBER])],
    ])
    wrap(<ContributionsTab user={admin} campaign={CAMPAIGN} />)
    // the hectares with the language's separator
    expect(within(await screen.findByTestId('cooperative-commitment-row-1')).getByText('2,50')).toBeInTheDocument()
    fireEvent.click(await screen.findByTestId('cooperative-commitment-edit-1'))
    const modal = await screen.findByTestId('cooperative-commitment-modal')
    expect(within(modal).getByTestId('cooperative-commitment-member')).toHaveTextContent('1 - Socio Uno')
    expect(within(modal).getByTestId('cooperative-commitment-hectares')).toHaveValue('2,50')
    expect(within(modal).getByTestId('cooperative-commitment-save')).toBeDisabled()
    fireEvent.change(within(modal).getByTestId('cooperative-commitment-expected'), { target: { value: '9000' } })
    fireEvent.change(within(modal).getByTestId('cooperative-commitment-mode'), { target: { value: 'service' } })
    fireEvent.click(within(modal).getByTestId('cooperative-commitment-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toEqual({ method: 'PATCH', path: '/cooperative/commitments/2/', body: { expected_kg: '9000', delivery_mode: 'service' } })
    await waitFor(() => expect(screen.queryByTestId('cooperative-commitment-modal')).toBeNull())
  })
})

describe('MembersTab', () => {
  it('records the exit of a member with its cause and resolution', async () => {
    const { writes } = server([
      [/^POST \/cooperative\/members\/9\/exit\/$/, { ...MEMBER, status: 'withdrawn', exit_date: millToday() }],
      ['/cooperative/members/9/', MEMBER],
      ['/cooperative/members/', page([MEMBER])],
    ])
    wrap(<MembersTab user={admin} />)
    fireEvent.click(await screen.findByTestId('cooperative-member-open-1'))
    const flyout = await screen.findByTestId('cooperative-member-flyout')
    const cause = await within(flyout).findByTestId('cooperative-exit-cause')
    expect(within(flyout).getByTestId('cooperative-exit-save')).toBeDisabled()
    fireEvent.change(cause, { target: { value: 'Recesso volontario' } })
    fireEvent.change(within(flyout).getByTestId('cooperative-exit-resolution'), { target: { value: 'Delibera del CdA n. 7' } })
    fireEvent.click(within(flyout).getByTestId('cooperative-exit-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toEqual({ method: 'POST', path: '/cooperative/members/9/exit/', body: {
      status: 'withdrawn', exit_date: millToday(), exit_cause: 'Recesso volontario', exit_resolution: 'Delibera del CdA n. 7' } })
    await findToast('Uscita registrata.', 'green')
  })
})

describe('RistorniTab', () => {
  it('records a ristorno from its resolution, allocates, approves and deletes a draft', async () => {
    const { writes } = server([
      [/^POST \/cooperative\/ristorni\/$/, [RISTORNO, 201]],
      [/^POST \/cooperative\/ristorni\/3\/allocate\/$/, { ...RISTORNO, result_warnings: [] }],
      [/^POST \/cooperative\/ristorni\/3\/approve\/$/, { ...RISTORNO, status: 'approved', result_warnings: [] }],
      [/^DELETE \/cooperative\/ristorni\/3\/$/, [null, 204]],
      ['/cooperative/ristorni/', { results: [{ ...RISTORNO, capital_percent: '40.00', allocations: [{ id: 1, member: REF, amount: '1000.00', capital_amount: '0.00',
        cash_amount: '1000.00', withholding_amount: '0.00' }], allocated: '1000.00' }] }],
    ])
    wrap(<RistorniTab campaign={CAMPAIGN} />)
    expect(await screen.findByTestId('cooperative-ristorno-note-3')).toHaveTextContent('art. 12 DPR 601/1973')
    // the share to capital with the language's separator, never the API's «40.00»
    expect(screen.getByTestId('cooperative-ristorno-3')).toHaveTextContent('40,00% a capitale')
    fireEvent.change(screen.getByTestId('cooperative-ristorno-ref'), { target: { value: 'Assemblea del 20/11' } })
    fireEvent.change(screen.getByTestId('cooperative-ristorno-total'), { target: { value: '1000' } })
    fireEvent.click(screen.getByTestId('cooperative-ristorno-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toEqual({ method: 'POST', path: '/cooperative/ristorni/', body: { campaign_id: 4, resolution_date: millToday(),
      resolution_ref: 'Assemblea del 20/11', total_amount: '1000', basis: 'value', capital_percent: '0' } })
    fireEvent.click(screen.getByTestId('cooperative-ristorno-allocate-3'))
    await waitFor(() => expect(writes).toHaveLength(2))
    fireEvent.click(screen.getByTestId('cooperative-ristorno-approve-3'))
    await waitFor(() => expect(writes).toHaveLength(3))
    fireEvent.click(screen.getByTestId('cooperative-ristorno-delete-3'))
    await waitFor(() => expect(writes).toHaveLength(4))
    expect(writes.slice(1).map(({ method, path }) => `${method} ${path}`)).toEqual([
      'POST /cooperative/ristorni/3/allocate/', 'POST /cooperative/ristorni/3/approve/', 'DELETE /cooperative/ristorni/3/'])
    expect(writes[1].body).toEqual({})
    expect(writes[2].body).toEqual({})
  })

  it('shows the withholding of an approved ristorno, its source and the capital net of it', async () => {
    const reference = { source_title: 'TUIR art. 266', source_url: 'https://example.org/tuir', rate: '12.50', valid_from: '2027-01-01', valid_to: null }
    const { writes } = server([
      [/^POST \/cooperative\/ristorni\/3\/approve\/$/, { ...RISTORNO, status: 'approved', result_warnings: [{ code: 'ristorno_withholding_due',
        severity: 'info', due_on: '2027-04-16', rate: '12.50', amount: '12.50', source_title: 'TUIR art. 266' }] }],
      ['/cooperative/ristorni/', () => ({ results: [{ ...RISTORNO, capital_percent: '100.00', withholding: writes.length > 0,
        withholding_total: writes.length ? '12.50' : null, withholding_due_on: writes.length ? '2027-04-16' : null, withholding_reference: reference,
        allocations: [{ id: 1, member: REF, amount: '100.00', capital_amount: '100.00', cash_amount: '0.00', withholding_amount: writes.length ? '12.50' : '0.00',
          capital_credited: writes.length ? '87.50' : '100.00' }] }] })],
    ])
    wrap(<RistorniTab campaign={CAMPAIGN} />)
    fireEvent.click(await screen.findByTestId('cooperative-ristorno-approve-3'))
    expect(await screen.findByText('Ritenuta di 12,50 € da versare entro il 16/04/2027 (TUIR art. 266).')).toBeInTheDocument()
    expect(await screen.findByTestId('cooperative-ristorno-withholding-3')).toHaveTextContent(/^Ritenuta da versare: 12,50\s€ entro il 16\/04\/2027\.$/)
    const source = screen.getByTestId('cooperative-ristorno-reference-3')
    expect(source).toHaveTextContent('Aliquota 12,50% dal 01/01/2027: TUIR art. 266')
    expect(within(source).getByRole('link')).toHaveAttribute('href', 'https://example.org/tuir')
    expect(within(source).getByRole('link')).toHaveAttribute('data-test-subj', 'cooperative-ristorno-source-3')
    expect(screen.getByTestId('cooperative-ristorno-3')).toHaveTextContent('87,50')
  })

  it('approves with a reason a ristorno whose withholding asks it, naming the members', async () => {
    const { writes } = server([
      [/^POST \/cooperative\/ristorni\/3\/approve\/$/, ({ body }) => (body?.acknowledge
        ? { ...RISTORNO, status: 'approved', result_warnings: [] }
        : [{ code: 'confirmation_required', detail: 'Conferma gli avvisi con un motivo.', warnings: [
          { code: 'withholding_qualified_participation', severity: 'warning', confirm: true, member_numbers: [4, 7] }] }, 409])],
      ['/cooperative/ristorni/', { results: [{ ...RISTORNO, allocations: [{ id: 1, member: REF, amount: '1000.00', capital_amount: '0.00',
        cash_amount: '1000.00', withholding_amount: '0.00' }] }] }],
    ])
    wrap(<RistorniTab campaign={CAMPAIGN} />)
    fireEvent.click(await screen.findByTestId('cooperative-ristorno-approve-3'))
    const warning = await screen.findByTestId('cooperative-ristorno-confirm-3-warning-withholding_qualified_participation')
    expect(warning).toHaveTextContent('Ritenuta confermata per i soci n. 4, 7 prima che la loro partecipazione diventasse qualificata')
    expect(screen.queryByTestId('cooperative-ristorni-error')).toBeNull()
    expect(screen.getByTestId('cooperative-ristorno-approve-3')).toBeDisabled()
    fireEvent.change(screen.getByTestId('cooperative-ristorno-confirm-3-reason'), { target: { value: 'Delibera confermata dal CdA' } })
    const approve = screen.getByTestId('cooperative-ristorno-approve-3')
    // right after the question a click does not confirm it, the reason typed or not
    expect(screen.getByRole('group', { name: 'Avvisi da confermare' })).toHaveFocus()
    fireEvent.click(approve)
    await waitFor(() => expect(approve).toBeEnabled(), { timeout: 2000 })
    expect(writes).toHaveLength(1)
    fireEvent.click(approve)
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1].body).toEqual({ acknowledge: ['withholding_qualified_participation'], reason: 'Delibera confermata dal CdA' })
    await waitFor(() => expect(screen.queryByTestId('cooperative-ristorno-confirm-3-reason')).toBeNull())
  })

  it('says why a ristorno is refused, and keeps saying it after the reload', async () => {
    // each read of the list names itself in the resolution's reference: the test waits for the
    // answer of the reload, not only for its request
    let listReads = 0
    server([
      [/^POST \/cooperative\/ristorni\/3\/approve\/$/, [{ code: 'cooperative_mode_off', detail: 'x' }, 409]],
      ['/cooperative/ristorni/', () => {
        listReads += 1
        return { results: [{ ...RISTORNO, resolution_ref: `Assemblea, lettura ${listReads}`, allocations: [{ id: 1, member: REF, amount: '1000.00', capital_amount: '0.00',
          cash_amount: '1000.00', withholding_amount: '0.00' }] }] }
      }],
    ])
    wrap(<RistorniTab campaign={CAMPAIGN} />)
    fireEvent.click(await screen.findByTestId('cooperative-ristorno-approve-3'))
    expect(await screen.findByTestId('cooperative-ristorni-error')).toHaveTextContent('Le funzioni della cooperativa sono spente')
    // the list read again after the action, its answer on screen: the refusal stays
    expect(await screen.findByText(/Assemblea, lettura 2/)).toBeInTheDocument()
    await act(pause)
    expect(screen.getByTestId('cooperative-ristorni-error')).toHaveTextContent('Le funzioni della cooperativa sono spente')
  })

  it('never lets an earlier read of the same campaign replace a later one', async () => {
    const first = held()
    let listReads = 0
    server([['/cooperative/ristorni/?campaign_id=4', () => ((listReads += 1) === 1
      ? first.promise
      : { results: [{ ...RISTORNO, id: 8, resolution_ref: 'Lettura recente' }] })]])
    wrap(<RistorniTab campaign={CAMPAIGN} />)
    await waitFor(() => expect(listReads).toBe(1))
    // a change announced while the first read is still out: the list read again
    act(() => { window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event: 'cooperative.updated', id: 8 } })) })
    expect(await screen.findByTestId('cooperative-ristorno-8')).toBeInTheDocument()
    await act(async () => {
      first.release({ results: [RISTORNO] })
      await pause()
    })
    expect(screen.getByTestId('cooperative-ristorno-8')).toBeInTheDocument()
    expect(screen.queryByTestId('cooperative-ristorno-3')).toBeNull()
  })
})

describe('SettlementsTab', () => {
  it('creates the plan of the campaign with its pools', async () => {
    const { writes } = server([
      [/^POST \/cooperative\/plans\/$/, [PLAN, 201]],
      ['/cooperative/plans/', { campaign: CAMPAIGN, results: [] }],
      ['/cooperative/settlements/', page([])],
      ['/cooperative/members/', page([MEMBER])],
    ])
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={OVERVIEW} />)
    const form = await screen.findByTestId('cooperative-plan-form')
    expect(within(form).getByTestId('cooperative-plan-create')).toBeDisabled()
    fireEvent.change(within(form).getByTestId('cooperative-pool-0-price'), { target: { value: '1,2' } })
    fireEvent.click(within(form).getByTestId('cooperative-plan-create'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toEqual({ method: 'POST', path: '/cooperative/plans/', body: { campaign_id: 4, pools: [
      { category: '', is_organic: false, certification: '', method: 'per_kg_olives', unit_price: '1.2', quality_grid: [] }] } })
  })

  it('takes the coefficient grid with a comma and sends it with dots', async () => {
    const { writes } = server([
      [/^POST \/cooperative\/plans\/$/, [PLAN, 201]],
      ['/cooperative/plans/', { campaign: CAMPAIGN, results: [] }],
      ['/cooperative/settlements/', page([])],
      ['/cooperative/members/', page([MEMBER])],
    ])
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={OVERVIEW} />)
    const form = await screen.findByTestId('cooperative-plan-form')
    fireEvent.change(within(form).getByTestId('cooperative-pool-0-method'), { target: { value: 'per_quality' } })
    fireEvent.change(within(form).getByTestId('cooperative-pool-0-price'), { target: { value: '8,5' } })
    const grid = within(form).getByTestId('cooperative-pool-0-grid')
    expect(within(form).getByText('Acidità massima = coefficiente, per fascia: «0,50=1,00; 0,80=0,95».')).toBeInTheDocument()
    fireEvent.change(grid, { target: { value: '0,50=1,00; 0.80 = 0,95' } })
    fireEvent.click(within(form).getByTestId('cooperative-plan-create'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body.pools).toEqual([{ category: '', is_organic: false, certification: '', method: 'per_quality', unit_price: '8.5',
      quality_grid: [{ acidity_max: '0.50', coefficient: '1.00' }, { acidity_max: '0.80', coefficient: '0.95' }] }])
  })

  it('shows a plan\'s grid with the language\'s separator when its prices are edited', async () => {
    const graded = { ...PLAN, pools: [{ ...PLAN.pools[0], method: 'per_quality', unit_price: '8.0000',
      quality_grid: [{ acidity_max: '0.50', coefficient: '1.0000' }, { acidity_max: '0.80', coefficient: '0.9500' }] }] }
    const { writes } = server([
      [/^PATCH \/cooperative\/plans\/2\/$/, graded],
      ['/cooperative/plans/', { campaign: CAMPAIGN, results: [graded] }],
      ['/cooperative/settlements/', page([])],
      ['/cooperative/members/', page([MEMBER])],
    ])
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={OVERVIEW} />)
    fireEvent.click(await screen.findByTestId('cooperative-plan-prices'))
    expect(screen.getByTestId('cooperative-pool-0-grid')).toHaveValue('0,50=1,0000; 0,80=0,9500')
    fireEvent.click(screen.getByTestId('cooperative-plan-prices-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body.pools[0].quality_grid).toEqual([{ acidity_max: '0.50', coefficient: '1.0000' }, { acidity_max: '0.80', coefficient: '0.9500' }])
  })

  it('shows the grid with dots in English', async () => {
    const graded = { ...PLAN, pools: [{ ...PLAN.pools[0], method: 'per_quality', quality_grid: [{ acidity_max: '0.50', coefficient: '1.0000' }] }] }
    server([['/cooperative/plans/', { campaign: CAMPAIGN, results: [graded] }], ['/cooperative/settlements/', page([])], ['/cooperative/members/', page([MEMBER])]])
    await i18n.changeLanguage('en')
    try {
      wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={OVERVIEW} />)
      fireEvent.click(await screen.findByTestId('cooperative-plan-prices'))
      expect(screen.getByTestId('cooperative-pool-0-grid')).toHaveValue('0.50=1.0000')
    } finally {
      await i18n.changeLanguage('it')
    }
  })

  it('computes the draft and voids an unpaid advance with its reason', async () => {
    const { writes } = server([
      [/^POST \/cooperative\/plans\/2\/compute\/$/, { ...PLAN, result: { warnings: [], errors: [] } }],
      [/^POST \/cooperative\/settlements\/15\/void\/$/, { ...ADVANCE, voided_at: '2026-11-27T10:00:00+01:00' }],
      ['/cooperative/plans/', { campaign: CAMPAIGN, results: [PLAN] }],
      ['/cooperative/settlements/', page([ADVANCE])],
      ['/cooperative/members/', page([MEMBER])],
    ])
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={OVERVIEW} />)
    expect(await screen.findByTestId('cooperative-plan-member-1')).toHaveTextContent('700,00')
    fireEvent.click(screen.getByTestId('cooperative-plan-compute'))
    await waitFor(() => expect(writes).toEqual([{ method: 'POST', path: '/cooperative/plans/2/compute/', body: {} }]))
    await findToast('Piano ricalcolato.', 'green')
    fireEvent.click(await screen.findByTestId('cooperative-settlement-void-15'))
    const modal = await screen.findByTestId('cooperative-settlement-void-modal')
    fireEvent.change(within(modal).getByTestId('cooperative-settlement-void-modal-reason'), { target: { value: 'Acconto doppio' } })
    fireEvent.click(within(modal).getByTestId('cooperative-settlement-void-modal-confirm'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1]).toEqual({ method: 'POST', path: '/cooperative/settlements/15/void/', body: { reason: 'Acconto doppio' } })
    await waitFor(() => expect(screen.queryByTestId('cooperative-settlement-void-modal')).toBeNull())
  })

  it('names the contributions already priced as purchases, computed and under a refused approval', async () => {
    const excluded = { code: 'contribution_priced_as_purchase', intake_id: 12, price_status: 'approved', member_number: 3 }
    const { writes } = server([
      [/^POST \/cooperative\/plans\/2\/approve\/$/, [{ detail: 'Alcuni conferimenti non si possono liquidare con questo piano.',
        code: 'contribution_priced_as_purchase', errors: [excluded] }, 409]],
      ['/cooperative/plans/', { campaign: CAMPAIGN, results: [{ ...PLAN, warnings: [{ ...excluded, severity: 'error' }] }] }],
      ['/cooperative/settlements/', page([])],
      ['/cooperative/members/', page([MEMBER])],
    ])
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={OVERVIEW} />)
    const text = 'Socio n. 3: il conferimento #12 è già valorizzato come acquisto (Approvata).'
    expect(await screen.findByTestId('cooperative-plan-errors')).toHaveTextContent(text)
    fireEvent.click(screen.getByTestId('cooperative-plan-approve'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(await screen.findByTestId('cooperative-plan-approve-error-12')).toHaveTextContent(text)
    expect(screen.getByTestId('cooperative-plan-approve-errors')).toHaveTextContent('Il piano non si approva')
    expect(screen.queryByTestId('cooperative-plan-error')).toBeNull()
  })

  it('puts a refused value of a pool under its field, with the choices the server admits', async () => {
    const { writes } = server([
      [/^PATCH \/cooperative\/plans\/2\/$/, [{ code: 'invalid_value', detail: 'Categoria non ammessa.', field: 'pools.0.category',
        allowed: ['', 'evo', 'virgin', 'lampante'] }, 400]],
      ['/cooperative/plans/', { campaign: CAMPAIGN, results: [PLAN] }],
      ['/cooperative/settlements/', page([])],
      ['/cooperative/members/', page([MEMBER])],
    ])
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={OVERVIEW} />)
    fireEvent.click(await screen.findByTestId('cooperative-plan-prices'))
    fireEvent.change(screen.getByTestId('cooperative-pool-0-price'), { target: { value: '1.1' } })
    fireEvent.click(screen.getByTestId('cooperative-plan-prices-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    const pool = await screen.findByTestId('cooperative-pool-0')
    expect(await within(pool).findByText('Valore non valido. Ammessi: Qualsiasi, Extra vergine, Vergine, Lampante.')).toBeInTheDocument()
    expect(screen.queryByTestId('cooperative-plan-error')).toBeNull()
  })

  it('pays a settlement once while its answer is awaited', async () => {
    let answer
    const { writes } = server([
      [/^POST \/cooperative\/settlements\/15\/pay\/$/, () => new Promise((resolve) => { answer = resolve })],
      ['/cooperative/plans/', { campaign: CAMPAIGN, results: [PLAN] }],
      ['/cooperative/settlements/', page([ADVANCE])],
      ['/cooperative/members/', page([MEMBER])],
    ])
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={OVERVIEW} />)
    fireEvent.click(await screen.findByTestId('cooperative-settlement-pay-15'))
    const modal = await screen.findByTestId('cooperative-pay-modal')
    const save = within(modal).getByTestId('cooperative-pay-save')
    fireEvent.click(save)
    fireEvent.click(save)
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toEqual({ method: 'bank_transfer', paid_on: millToday(), amount: '300.00' })
    answer(response({ ...ADVANCE, result_warnings: [] }, 201))
    await waitFor(() => expect(screen.queryByTestId('cooperative-pay-modal')).toBeNull())
    expect(writes).toHaveLength(1)
  })

  it('says when a statement cannot be downloaded, keeps saying it when the list is read again, and not after a download', async () => {
    let listed = 0
    let downloads = 0
    const pdf = { ok: true, status: 200, headers: new Headers({ 'Content-Type': 'application/pdf' }), blob: async () => new Blob(['%PDF-1.4']) }
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:statement'), revokeObjectURL: vi.fn() }))
    server([
      [/^GET \/cooperative\/members\/9\/statement\//, () => ((downloads += 1) > 1 ? Promise.resolve(pdf) : [{}, 500])],
      ['/cooperative/plans/', { campaign: CAMPAIGN, results: [PLAN] }],
      ['/cooperative/settlements/', () => page((listed += 1) > 1 ? [ADVANCE, { ...ADVANCE, id: 16 }] : [ADVANCE])],
      ['/cooperative/members/', page([MEMBER])],
    ])
    wrap(<SettlementsTab user={admin} campaign={CAMPAIGN} overview={OVERVIEW} />)
    fireEvent.click(await screen.findByTestId('cooperative-settlement-statement-15'))
    expect(await screen.findByTestId('cooperative-settlements-error')).toHaveTextContent('Impossibile scaricare il prospetto.')
    // another change announced: the list read again (its new row drawn) leaves the failure on screen
    act(() => { window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event: 'cooperative.updated' } })) })
    expect(await screen.findByTestId('cooperative-settlement-row-16')).toBeInTheDocument()
    expect(screen.getByTestId('cooperative-settlements-error')).toHaveTextContent('Impossibile scaricare il prospetto.')
    fireEvent.click(screen.getByTestId('cooperative-settlement-statement-15'))
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.queryByTestId('cooperative-settlements-error')).toBeNull())
  })
})

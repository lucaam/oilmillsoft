// The domain review of wave E on the ADM-2 side (docs/specs/amministrazione-revisione-ondata-e.md):
// the qualification of the oil in a tank and the mix that gave it to the whole tank (B5), the SIAN
// term of the stock policy (B3) and the real date of transfers and losses (B4).
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../notifications/NotificationProvider', () => ({ useNotificationContext: () => ({ addToast: () => {} }) }))

import StockOperationFlyout from '../StockOperationFlyout'
import StockPolicyPanel from '../StockPolicyPanel'
import TankQualificationBadge, { originLabel } from '../TankQualificationBadge'

const wrap = (ui) => render(<EuiProvider colorMode="light">{ui}</EuiProvider>)
const t = (key) => ({ 'stock.qualification.organic': 'BIO', 'stock.qualification.conventional': 'Convenzionale' }[key] ?? key)

describe('TankQualificationBadge (B5)', () => {
  it('names each provenance', () => {
    expect(originLabel(t, { is_organic: true, certification: '', certification_name: '' })).toBe('BIO')
    expect(originLabel(t, { is_organic: true, certification: 'dop', certification_name: 'Terra di Bari' })).toBe('BIO · DOP Terra di Bari')
    expect(originLabel(t, { is_organic: false, certification: '', certification_name: '' })).toBe('Convenzionale')
  })

  it('shows the origins of the tank and the mix that changed them', () => {
    const { container, rerender } = wrap(<TankQualificationBadge tank={{ id: 3, origins: [] }} />)
    expect(container.querySelector('[data-test-subj^="stock-qualification-"]')).toBeNull()
    rerender(
      <EuiProvider colorMode="light">
        <TankQualificationBadge tank={{ id: 3, origins: [{ is_organic: false, certification: '', certification_name: '' }], mixed_origin: { movement_id: 41 } }} />
      </EuiProvider>,
    )
    expect(screen.getByTestId('stock-qualification-3')).toBeInTheDocument()
    expect(screen.getAllByTestId('stock-qualification-origin')).toHaveLength(1)
    expect(screen.getByTestId('stock-qualification-mixed')).toBeInTheDocument()
    rerender(
      <EuiProvider colorMode="light">
        <TankQualificationBadge tank={{ id: 3, origins: [{ is_organic: true, certification: '', certification_name: '' }], mixed_origin: null }} />
      </EuiProvider>,
    )
    expect(screen.queryByTestId('stock-qualification-mixed')).toBeNull()
  })
})

describe('the SIAN term and the real date of the deposit operations (B3, B4)', { timeout: 20_000 }, () => {
  const STAFF_S1 = { id: 3, code: 'T001', name: 'Botte Nord', sian_code: 'S1', free_liters: '1158.75', origins: [], capacity_liters: '1200.00',
    current_liters: '41.25', current_kg: '37.79', retired_at: null, owners: [{ customer_id: 7, customer_number: 'C0007', kg: '500.00', liters: '545.85' }], warnings: [] }
  const STAFF_S2 = { id: 4, code: 'T002', name: 'Botte Sud', sian_code: '', free_liters: '900.00', origins: [], capacity_liters: '900.00',
    current_liters: '0.00', current_kg: '0.00', retired_at: null, owners: [], warnings: [] }
  const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
  const daysAgo = (days) => {
    const day = new Date(Date.now() - days * 86_400_000)
    const pad = (value) => String(value).padStart(2, '0')
    return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
  }
  let requests
  const stub = (policy, answer) => {
    requests = []
    vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
      const method = options.method || 'GET'
      requests.push({ url: String(url), method, body: options.body ? JSON.parse(options.body) : undefined })
      if (String(url).includes('/admin-policy/stock/')) return method === 'PATCH' ? json({ ...policy, ...JSON.parse(options.body) }) : json(policy)
      return answer()
    }))
  }
  afterEach(() => vi.unstubAllGlobals())

  it('dates a transfer and flags it late past the term of the policy', async () => {
    stub({ sian_reg_days: 7 }, () => json({ movements: [{ id: 91 }, { id: 92 }], warnings: [] }, 201))
    const onSaved = vi.fn()
    wrap(<StockOperationFlyout kind="transfer" tanks={[STAFF_S1, STAFF_S2]} onClose={vi.fn()} onSaved={onSaved} />)
    const flyout = screen.getByTestId('stock-transfer-flyout')
    await waitFor(() => expect(requests.some((request) => request.url.includes('/admin-policy/stock/'))).toBe(true))
    fireEvent.change(within(flyout).getByTestId('stock-transfer-from'), { target: { value: '3' } })
    fireEvent.change(within(flyout).getByTestId('stock-transfer-owner'), { target: { value: '7' } })
    fireEvent.change(within(flyout).getByTestId('stock-transfer-to'), { target: { value: '4' } })
    fireEvent.change(within(flyout).getByTestId('stock-transfer-kg'), { target: { value: '5' } })
    fireEvent.change(within(flyout).getByTestId('stock-transfer-reason'), { target: { value: 'Pulizia della botte' } })
    fireEvent.change(within(flyout).getByTestId('stock-transfer-date'), { target: { value: daysAgo(7) } })
    await waitFor(() => expect(flyout).toHaveTextContent('La data reale, se la registri dopo.')) // 7 days: in time with 7
    fireEvent.change(within(flyout).getByTestId('stock-transfer-date'), { target: { value: daysAgo(8) } })
    await waitFor(() => expect(flyout).toHaveTextContent(/Oltre 7 giorni/))
    fireEvent.click(within(flyout).getByTestId('stock-transfer-save'))
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(requests.find((request) => request.method === 'POST').body).toMatchObject({ kg: '5', occurred_on: daysAgo(8) })
  })

  it('sends no date for a loss of today', async () => {
    stub({ sian_reg_days: 6 }, () => json({ movement: { id: 93 }, warnings: [] }, 201))
    wrap(<StockOperationFlyout kind="loss" tanks={[STAFF_S1]} onClose={vi.fn()} onSaved={vi.fn()} />)
    const flyout = screen.getByTestId('stock-loss-flyout')
    fireEvent.change(within(flyout).getByTestId('stock-loss-tank'), { target: { value: '3' } })
    fireEvent.change(within(flyout).getByTestId('stock-loss-owner'), { target: { value: '7' } })
    fireEvent.change(within(flyout).getByTestId('stock-loss-kg'), { target: { value: '1' } })
    fireEvent.change(within(flyout).getByTestId('stock-loss-reason'), { target: { value: 'Perdita dal rubinetto' } })
    fireEvent.click(within(flyout).getByTestId('stock-loss-save'))
    await waitFor(() => expect(requests.some((request) => request.method === 'POST')).toBe(true))
    expect(requests.find((request) => request.method === 'POST').body).not.toHaveProperty('occurred_on')
  })

  it('switches the mill to the term of the areas without broadband', async () => {
    const policy = { default_milling_destination: 't0a', multi_owner_tank_policy: 'warn', mixed_origin_tank_policy: 'confirm',
      stock_adjustment_roles: 'admins', molenda_tank_required: true, sian_no_broadband: false, sian_reg_days: 6, updated_at: null, updated_by: null }
    stub(policy, () => json({}))
    wrap(<StockPolicyPanel user={{ role: 'admin' }} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-stock-sian-term')).toHaveTextContent('6 giorni')
    fireEvent.click(screen.getByTestId('policy-stock-no-broadband'))
    fireEvent.click(screen.getByTestId('policy-stock-save'))
    await waitFor(() => expect(requests.some((request) => request.method === 'PATCH')).toBe(true))
    expect(requests.find((request) => request.method === 'PATCH').body).toEqual({ sian_no_broadband: true })
  })
})

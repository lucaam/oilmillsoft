import { render } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, describe, expect, it, vi } from 'vitest'
import StockBottlingAction from '../StockBottlingAction'
import BottlingPolicyPanel from '../BottlingPolicyPanel'

// F0 placeholders (amministrazione-sian-pacchetti.md §2 F0, §8.5): the customer's deposit and
// the administrative rules stay as they are until ADM-3, even for an administrator with a
// deposit to bottle.
const customer = { id: 7, customer_number: 'C0007' }
const balances = [{ tank_id: 3, code: 'T001', sian_code: 'S1', balance_kg: '490.00', balance_liters: '534.93' }]

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('bottling slots (F0)', () => {
  it.each(['superuser', 'admin', 'office'])('render no request button and no policy for the %s, and call no API', (role) => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const onChanged = vi.fn()
    const onSaved = vi.fn()
    const { container } = render(
      <EuiProvider colorMode="light">
        <StockBottlingAction customer={customer} user={{ role }} balances={balances} onChanged={onChanged} />
        <BottlingPolicyPanel user={{ role }} onSaved={onSaved} />
      </EuiProvider>,
    )
    expect(container).toBeEmptyDOMElement()
    expect(onChanged).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

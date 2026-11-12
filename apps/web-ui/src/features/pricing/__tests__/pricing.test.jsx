import { render } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { describe, expect, it, vi } from 'vitest'
import ChargesButton from '../ChargesButton'
import RevenuePartitaLines from '../RevenuePartitaLines'

// WP0 placeholders: the queue card and the revenue rows stay as they are until WP-LIST.
describe('pricing slots (WP0)', () => {
  it('render nothing and call no API, whatever they receive', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const ticket = { id: 3, status: 'completed', customer: { customer_number: 'C0005' } }
    const { container } = render(
      <EuiProvider colorMode="light">
        <ChargesButton ticket={ticket} user={{ role: 'office' }} onChanged={vi.fn()} />
        <RevenuePartitaLines lines={[{ description: 'Latta 5 L', quantity: '2.000', amount: '8.00' }]} />
        <RevenuePartitaLines lines={undefined} />
      </EuiProvider>,
    )
    expect(container).toBeEmptyDOMElement()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

import { render } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { describe, expect, it, vi } from 'vitest'
import DeliveryButton from '../DeliveryButton'

// WP0 placeholder: the queue card stays as it is until WP-MOL.
describe('molenda slot (WP0)', () => {
  it('renders nothing and calls no API', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { container } = render(
      <EuiProvider colorMode="light">
        <DeliveryButton ticket={{ id: 3, status: 'completed' }} user={{ role: 'admin' }} onChanged={vi.fn()} />
      </EuiProvider>,
    )
    expect(container).toBeEmptyDOMElement()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

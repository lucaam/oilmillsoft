import { render } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { describe, expect, it, vi } from 'vitest'
import EInvoicingPolicyPanel from '../EInvoicingPolicyPanel'

// G0 placeholder (parere-ondata-g.md §0 G0-3, §3.5, §3.7): the e-invoicing section of the
// administrative rules stays empty until WG-F, for every role that reaches it.
describe('e-invoicing slots (G0)', () => {
  it.each(['superuser', 'admin', 'office'])('render no policy for the %s, and call no API', (role) => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const onSaved = vi.fn()
    const { container } = render(<EuiProvider colorMode="light"><EInvoicingPolicyPanel user={{ role }} onSaved={onSaved} /></EuiProvider>)
    expect(container).toBeEmptyDOMElement()
    expect(onSaved).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

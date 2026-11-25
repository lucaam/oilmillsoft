import { render } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SianDeadlinesPanel from '../SianDeadlinesPanel'
import SianPolicyPanel from '../SianPolicyPanel'

// F0 placeholders (amministrazione-sian-pacchetti.md §2 F0, §9.5): the dashboard and the
// administrative rules stay as they are until ADM-4.
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('SIAN slots (F0)', () => {
  it.each(['superuser', 'admin', 'office'])('render no deadlines and no policy for the %s, and call no API', (role) => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const onSaved = vi.fn()
    const { container } = render(
      <EuiProvider colorMode="light">
        <SianDeadlinesPanel user={{ role }} />
        <SianPolicyPanel user={{ role, policy_roles: { sian_confirm_roles: 'admins' } }} onSaved={onSaved} />
      </EuiProvider>,
    )
    expect(container).toBeEmptyDOMElement()
    expect(onSaved).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

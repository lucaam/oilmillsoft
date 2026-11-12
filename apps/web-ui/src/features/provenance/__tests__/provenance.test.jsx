import { render, renderHook } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { describe, expect, it, vi } from 'vitest'
import QueueProvenanceBadges from '../QueueProvenanceBadges'
import useProvenanceActions from '../useProvenanceActions'

// WP0 placeholders: weighings and queue stay as they are until WP-PROV.
describe('provenance slots (WP0)', () => {
  it('give the weighings page no action, nothing to render and nothing to do', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { result } = renderHook(() => useProvenanceActions({ user: { role: 'forklift' }, onChanged: vi.fn() }))
    expect(result.current.actions).toEqual([])
    expect(result.current.element).toBeNull()
    expect(result.current.onWeighingCreated({ id: 99 })).toBeUndefined()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('show no badge yet, for a partita or a suggestion group', () => {
    const { container } = render(
      <EuiProvider colorMode="light">
        <QueueProvenanceBadges provenance={{ is_organic: true, certification: 'dop', cultivars: ['Coratina'] }} />
        <QueueProvenanceBadges provenance={undefined} />
      </EuiProvider>,
    )
    expect(container).toBeEmptyDOMElement()
  })
})

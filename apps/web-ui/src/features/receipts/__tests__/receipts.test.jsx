import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import useReceiptActions from '../useReceiptActions'

// WP0 placeholder: the weighings page stays as it is until WP-RIC.
describe('receipt slot (WP0)', () => {
  it('gives the weighings page no action, nothing to render and nothing to do', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { result, rerender } = renderHook(() => useReceiptActions({ user: { role: 'office' }, onChanged: vi.fn() }))
    const first = result.current
    expect(first.actions).toEqual([])
    expect(first.element).toBeNull()
    expect(first.onWeighingCreated({ id: 99 })).toBeUndefined()
    rerender()
    expect(result.current).toBe(first) // stable: the page's table does not re-render for it
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

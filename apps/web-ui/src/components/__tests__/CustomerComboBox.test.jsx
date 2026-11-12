import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { describe, expect, it, vi } from 'vitest'
import CustomerComboBox, { offlineCustomerOptions } from '../CustomerComboBox'
import { objectStore } from '../../offline/db'
import { bindReadCacheUser, saveSnapshot } from '../../offline/readCache'
import { rememberCustomers } from '../../offline/sessionCache'

const answer = (data) => ({ ok: true, status: 200, headers: new Headers(), json: async () => data })
const MARIO = { id: 1, customer_number: 'C0001', full_name: 'Mario Rossi', tax_code: 'RSSMRA80A01H501U' }
const ANNA = { id: 2, customer_number: 'C0002', full_name: 'Anna De Luca' }

describe('CustomerComboBox offline (fase-2-ux-offline.md §3.8)', () => {
  it('finds the customers of this session by name and the others by number only', async () => {
    bindReadCacheUser(5)
    await saveSnapshot('customer_index', [MARIO, ANNA, { id: 12, customer_number: 'C0012' }])
    rememberCustomers([ANNA])
    expect(await offlineCustomerOptions('luca')).toEqual([{ value: 2, label: 'C0002 - Anna De Luca' }])
    expect(await offlineCustomerOptions('1')).toEqual([{ value: 1, label: 'C0001' }, { value: 12, label: 'C0012' }])
    expect(await offlineCustomerOptions('rossi')).toEqual([]) // his name never reached the disk
  })

  it('remembers what it found online: names in memory, ids and numbers in the index', async () => {
    bindReadCacheUser(5)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer({ results: [MARIO] })))
    render(<EuiProvider colorMode="light"><CustomerComboBox value="" onChange={vi.fn()} data-test-subj="picker" /></EuiProvider>)
    fireEvent.focus(screen.getByTestId('comboBoxSearchInput'))
    await waitFor(() => expect(fetch).toHaveBeenCalled(), { timeout: 2000 })
    await waitFor(async () => expect(JSON.stringify(await objectStore('snapshots').getAll())).toContain('C0001'))
    expect(JSON.stringify(await objectStore('snapshots').getAll())).not.toMatch(/Mario|Rossi|RSSMRA/)

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await act(async () => {
      expect(await offlineCustomerOptions('mario')).toEqual([{ value: 1, label: 'C0001 - Mario Rossi' }])
    })
  })
})

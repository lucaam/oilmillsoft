import { fireEvent, screen, waitFor } from '@testing-library/react'
import { notifications } from '@mantine/notifications'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'
import CustomerMergeModal from '../CustomerMergeModal'

const kept = { id: 7, customer_number: 'C0007' }
const duplicate = { id: 99, customer_number: 'C0099', full_name: 'Mario Rossi bis' }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers({ 'Content-Type': 'application/json' }), json: async () => body })
const summary = (extra = {}) => ({
  customer: { ...kept }, merged_customer_id: 99, merged_customer_number: 'C0099',
  moved: { weighings: 3, partite: 1, credits: 1, campaign_profiles: 0, bookings: 0 }, blockers: [], fields_only_on_duplicate: ['email', 'pec'], ...extra,
})

let merges
function server({ preview = summary(), final = [summary({ dry_run: false })] } = {}) {
  merges = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const [path, search = ''] = String(url).replace(/^.*\/api\/v1/, '').split('?')
    const method = init.method || 'GET'
    if (method === 'GET' && path === '/customers/' && new URLSearchParams(search).has('search')) return response({ results: [duplicate], next: null })
    if (method === 'GET' && path === '/customers/99/') return response(duplicate)
    if (method === 'POST' && path === '/customers/7/merge/') {
      const body = JSON.parse(init.body)
      merges.push(body)
      if (body.dry_run) return response(preview)
      return Array.isArray(final) ? response(...final) : response(final)
    }
    throw new Error(`richiesta non prevista: ${method} ${path}`)
  }))
}

async function chooseDuplicate() {
  const picker = screen.getByTestId('customer-merge-duplicate')
  fireEvent.click(picker)
  fireEvent.change(picker, { target: { value: 'C0099' } })
  fireEvent.click(await screen.findByRole('option', { name: /C0099/ }))
}

afterEach(() => {
  vi.unstubAllGlobals()
  notifications.clean()
})

describe('CustomerMergeModal', () => {
  it('says what moves and what only the duplicate has, then merges with the duplicate only', async () => {
    server()
    const onMerged = vi.fn()
    renderUi(<CustomerMergeModal customer={kept} onClose={vi.fn()} onMerged={onMerged} />)
    // every credit of the duplicate moves, the closed ones too: the duplicate is deleted
    expect(screen.getByTestId('customer-merge-modal')).toHaveTextContent('Le pesate, le partite, tutti i crediti, i profili di conformità e le prenotazioni del doppione passano a C0007')
    expect(screen.getByTestId('customer-merge-confirm')).toBeDisabled()
    await chooseDuplicate()
    const preview = await screen.findByTestId('customer-merge-preview')
    expect(preview).toHaveTextContent('Da C0099 passano a C0007:')
    expect(preview).toHaveTextContent('3 pesate')
    expect(preview).toHaveTextContent('1 partita')
    expect(preview).toHaveTextContent('1 credito')
    expect(preview).not.toHaveTextContent('prenotazion')
    expect(screen.getByTestId('customer-merge-fields')).toHaveTextContent('Email, PEC: copiali in questo cliente prima di unire')
    expect(merges).toEqual([{ duplicate_id: 99, dry_run: true }])
    fireEvent.click(screen.getByTestId('customer-merge-confirm'))
    await waitFor(() => expect(onMerged).toHaveBeenCalled())
    expect(merges[1]).toEqual({ duplicate_id: 99 })
    expect(await screen.findByTestId('toast')).toHaveTextContent('C0099 unito a C0007')
  })

  it('names what blocks the merge, and never sends it', async () => {
    server({ preview: summary({ blockers: ['sian_operations', 'payments', 'member'] }) })
    renderUi(<CustomerMergeModal customer={kept} onClose={vi.fn()} onMerged={vi.fn()} />)
    await chooseDuplicate()
    expect(await screen.findByTestId('customer-merge-blockers'))
      .toHaveTextContent('Il doppione non si può unire, perché ha a suo nome: operazioni SIAN, incassi, libro soci.')
    expect(screen.getByTestId('customer-merge-confirm')).toBeDisabled()
    fireEvent.click(screen.getByTestId('customer-merge-confirm'))
    expect(merges).toEqual([{ duplicate_id: 99, dry_run: true }])
  })

  it('shows a block found at the merge itself', async () => {
    server({ final: [{ detail: 'Bloccato', code: 'merge_blocked', blockers: ['fiscal_documents'] }, 409] })
    const onMerged = vi.fn()
    renderUi(<CustomerMergeModal customer={kept} onClose={vi.fn()} onMerged={onMerged} />)
    await chooseDuplicate()
    await screen.findByTestId('customer-merge-preview')
    fireEvent.click(screen.getByTestId('customer-merge-confirm'))
    expect(await screen.findByTestId('customer-merge-error')).toHaveTextContent('documenti fiscali')
    expect(screen.getByTestId('customer-merge-blockers')).toHaveTextContent('documenti fiscali')
    expect(onMerged).not.toHaveBeenCalled()
  })
})

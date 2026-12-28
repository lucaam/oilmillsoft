import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn() }),
}))

import DebugPage from '../DebugPage'

const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers({ 'Content-Type': 'application/json' }), json: async () => body })

let posts
let answer
beforeEach(() => {
  posts = []
  answer = () => json({ deleted: { customers: 12, weighings: 40 } })
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    if (init.method !== 'POST') throw new Error(`richiesta non prevista: ${init.method || 'GET'} ${path}`)
    posts.push(path)
    return answer()
  }))
})

const renderPage = () => render(
  <EuiProvider colorMode="light"><MemoryRouter><DebugPage /></MemoryRouter></EuiProvider>,
)
const confirmButton = () => screen.findByTestId('confirmModalConfirmButton')

describe('DebugPage', { timeout: 20_000 }, () => {
  it('cleans the database only after two confirmations, and shows what the server answered', async () => {
    renderPage()
    fireEvent.click(screen.getByTestId('debug-reset-production'))
    expect(await screen.findByText('Sei sicuro? Questa operazione modifica in modo massivo il database.')).toBeInTheDocument()
    fireEvent.click(await confirmButton())
    expect(await screen.findByText('Confermi?')).toBeInTheDocument()
    expect(posts).toEqual([])
    fireEvent.click(await confirmButton())
    await waitFor(() => expect(posts).toEqual(['/debug/reset-production-clean/']))
    // the answer as JSON, whatever the code block splits it into
    await waitFor(() => expect(document.body).toHaveTextContent('"customers": 12'))
  })

  it('sends nothing when the first confirmation is cancelled', async () => {
    renderPage()
    fireEvent.click(screen.getByTestId('debug-seed-extended'))
    fireEvent.click(await screen.findByTestId('confirmModalCancelButton'))
    await waitFor(() => expect(screen.queryByTestId('confirmModalConfirmButton')).toBeNull())
    expect(posts).toEqual([])
  })

  it('loads the extended test data after the confirmations and shows a refusal', async () => {
    answer = () => json({ detail: 'Endpoint di debug disattivati.' }, 403)
    renderPage()
    fireEvent.click(screen.getByTestId('debug-seed-extended'))
    fireEvent.click(await confirmButton())
    await screen.findByText('Confermi?')
    fireEvent.click(await confirmButton())
    await waitFor(() => expect(posts).toEqual(['/debug/seed-test-data/']))
    expect(await screen.findByText('Endpoint di debug disattivati.')).toBeInTheDocument()
  })
})

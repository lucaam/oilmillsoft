import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PublicUnlockPage from '../PublicUnlockPage'

const answer = (data, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => data })

function renderPage(search = '?t=tok-abc') {
  window.history.replaceState(null, '', `/public/unlock${search}`)
  return render(<EuiProvider colorMode="light"><PublicUnlockPage /></EuiProvider>)
}

afterEach(() => {
  window.history.replaceState(null, '', '/')
})

describe('PublicUnlockPage', () => {
  it('without the code of the QR says the link is not valid and asks nothing', () => {
    vi.stubGlobal('fetch', vi.fn())
    renderPage('')
    expect(screen.getByText('Link non valido')).toBeInTheDocument()
    expect(screen.queryByTestId('public-unlock-birth-date')).not.toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('asks for the date of birth before sending', async () => {
    vi.stubGlobal('fetch', vi.fn())
    renderPage()
    fireEvent.click(screen.getByTestId('public-unlock-submit'))
    expect(await screen.findByText('Inserisci la data di nascita.')).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('sends the date of birth and shows the full name', async () => {
    const fetchMock = vi.fn(async () => answer({ unlocked_name: 'Giovanna Quarti' }))
    vi.stubGlobal('fetch', fetchMock)
    renderPage()
    fireEvent.change(screen.getByTestId('public-unlock-birth-date'), { target: { value: '1950-04-02' } })
    fireEvent.click(screen.getByTestId('public-unlock-submit'))
    expect(await screen.findByText('Giovanna Quarti')).toBeInTheDocument()
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/public/links/tok-abc/unlock/')
    expect(options.method).toBe('POST')
    expect(JSON.parse(options.body)).toEqual({ birth_date: '1950-04-02' })
  })

  it("shows the server's refusal and lets the customer try again", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(answer({ detail: 'La data non corrisponde.' }, 400))
      .mockResolvedValueOnce(answer({ unlocked_name: 'Giovanna Quarti' }))
    vi.stubGlobal('fetch', fetchMock)
    renderPage()
    fireEvent.change(screen.getByTestId('public-unlock-birth-date'), { target: { value: '1950-04-03' } })
    fireEvent.click(screen.getByTestId('public-unlock-submit'))
    expect(await screen.findByText('La data non corrisponde.')).toBeInTheDocument()
    expect(screen.queryByText('Giovanna Quarti')).not.toBeInTheDocument()

    fireEvent.change(screen.getByTestId('public-unlock-birth-date'), { target: { value: '1950-04-02' } })
    fireEvent.click(screen.getByTestId('public-unlock-submit'))
    expect(await screen.findByText('Giovanna Quarti')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('La data non corrisponde.')).not.toBeInTheDocument())
  })
})

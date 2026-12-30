import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { cleanNotifications } from '@mantine/notifications'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../../i18n'
import { renderUi } from '../../../test/renderUi'
import CultivarsModal from '../CultivarsModal'
import ProvenanceFlyout from '../ProvenanceFlyout'

// the server's detail of a refused rename (services.provenance.save_cultivar): the modal shows its own text
const RENAME_REFUSED = 'La cultivar è già usata da pesate o contratti registrati: creane una nuova e disattiva questa.'

const json = (data, status = 200) => Promise.resolve(new Response(status === 204 ? null : JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } }))

let cultivars
let calls
beforeEach(() => {
  // Coratina on weighings (in_use), Leccino on none; Ogliarola listed unused, but given to a weighing meanwhile
  cultivars = [{ id: 1, name: 'Coratina', is_active: true, in_use: true }, { id: 2, name: 'Leccino', is_active: true, in_use: false },
    { id: 4, name: 'Ogliarola', is_active: true, in_use: false }]
  calls = []
  vi.stubGlobal('fetch', vi.fn((url, init = {}) => {
    const path = String(url).replace('/api/v1', '')
    const method = init.method || 'GET'
    calls.push({ method, path, body: init.body ? JSON.parse(init.body) : null })
    if (method === 'GET' && path.startsWith('/cultivars/')) return json(path.includes('active=1') ? cultivars.filter((c) => c.is_active) : cultivars)
    if (method === 'PATCH' && path === '/cultivars/2/') {
      const body = JSON.parse(init.body)
      cultivars = cultivars.map((c) => (c.id === 2 ? { ...c, ...body } : c))
      return json(cultivars[1])
    }
    if (method === 'PATCH' && path === '/cultivars/1/') {
      const body = JSON.parse(init.body)
      if ('name' in body) return json({ detail: RENAME_REFUSED, code: 'cultivar_in_use' }, 409)
      cultivars = cultivars.map((c) => (c.id === 1 ? { ...c, ...body } : c))
      return json(cultivars[0])
    }
    if (method === 'POST' && path === '/cultivars/') {
      const created = { id: 3, name: JSON.parse(init.body).name, is_active: true }
      cultivars = [...cultivars, created]
      return json(created, 201)
    }
    if (method === 'DELETE' && path === '/cultivars/4/') return json({ detail: 'Cultivar già usata: disattivala invece di eliminarla.', code: 'cultivar_in_use' }, 409)
    if (method === 'PATCH' && path === '/cultivars/4/') return json({ detail: RENAME_REFUSED, code: 'cultivar_in_use' }, 409)
    if (method === 'DELETE' && path === '/cultivars/2/') {
      cultivars = cultivars.filter((c) => c.id !== 2)
      return json(null, 204)
    }
    if (path.startsWith('/weighings/7/provenance/')) {
      return json({ weighing_id: 7, version: 3, customer_id: null, can_edit: true, cultivar_id: null, cultivar: null, harvest_date: null, harvest_method: '', is_organic: false, certification: '', certification_name: '', parcels: [] })
    }
    throw new Error(`unexpected request: ${method} ${path}`)
  }))
})

afterEach(() => cleanNotifications())

const writes = () => calls.filter((call) => call.method !== 'GET').map(({ method, path, body }) => ({ method, path, body }))

describe('the cultivars of the mill', () => {
  it('are managed from the provenance by administrators only', async () => {
    const { unmount } = renderUi(<ProvenanceFlyout weighing={{ id: 7 }} user={{ role: 'admin' }} onClose={vi.fn()} />, { router: false })
    fireEvent.click(await screen.findByTestId('prov-cultivars-manage'))
    expect(await screen.findByTestId('cultivar-row-1')).toBeInTheDocument()
    unmount()
    renderUi(<ProvenanceFlyout weighing={{ id: 7 }} user={{ role: 'office' }} onClose={vi.fn()} />, { router: false })
    await screen.findByTestId('prov-organic')
    expect(screen.queryByTestId('prov-cultivars-manage')).not.toBeInTheDocument()
  })

  it('keeps the list in the drawer when reading it again fails after a change', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    renderUi(<ProvenanceFlyout weighing={{ id: 7 }} user={{ role: 'admin' }} onClose={vi.fn()} />, { router: false })
    fireEvent.click(await screen.findByTestId('prov-cultivars-manage'))
    const plain = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn((url, init = {}) => (String(url).includes('/cultivars/?active=1')
      ? Promise.resolve({ ok: false, status: 500, headers: new Headers(), json: async () => ({ detail: 'Errore interno.' }) })
      : plain(url, init))))
    fireEvent.click(await screen.findByTestId('cultivar-active-2'))
    await waitFor(() => expect(warn).toHaveBeenCalledWith('cultivars not read again', expect.anything()))
    // the drawer keeps its form, no load error
    expect(screen.getByTestId('prov-cultivar')).toBeInTheDocument()
    expect(screen.queryByTestId('prov-load-error')).toBeNull()
    warn.mockRestore()
  })

  it('renames and turns off a cultivar, and tells the drawer', async () => {
    const onChanged = vi.fn()
    renderUi(<CultivarsModal onClose={vi.fn()} onChanged={onChanged} />, { router: false })
    fireEvent.change(await screen.findByTestId('cultivar-name-2'), { target: { value: ' Leccino di Puglia ' } })
    fireEvent.click(screen.getByTestId('cultivar-rename-2'))
    fireEvent.click(screen.getByTestId('cultivar-rename-confirm-2'))
    await waitFor(() => expect(screen.getByTestId('cultivar-name-2')).toHaveDisplayValue('Leccino di Puglia'))
    fireEvent.click(screen.getByTestId('cultivar-active-2'))
    await waitFor(() => expect(screen.getByTestId('cultivar-active-2')).not.toBeChecked())
    expect(writes()).toEqual([
      { method: 'PATCH', path: '/cultivars/2/', body: { name: 'Leccino di Puglia' } },
      { method: 'PATCH', path: '/cultivars/2/', body: { is_active: false } },
    ])
    expect(onChanged).toHaveBeenCalledTimes(2)
  })

  it('asks before a rename of an unused cultivar, saying nothing else changes, and sends nothing on cancel', async () => {
    renderUi(<CultivarsModal onClose={vi.fn()} onChanged={vi.fn()} />, { router: false })
    fireEvent.change(await screen.findByTestId('cultivar-name-2'), { target: { value: 'Leccino di Puglia' } })
    fireEvent.click(screen.getByTestId('cultivar-rename-2'))
    expect(screen.getByTestId('cultivar-rename-question-2')).toHaveTextContent(
      /^«Leccino» non è usata da pesate o contratti: rinominarla non cambia nient'altro\.$/)
    expect(screen.getByTestId('cultivar-rename-confirm-2')).toHaveTextContent(/^Rinomina$/)
    expect(writes()).toEqual([])
    fireEvent.click(screen.getByTestId('cultivar-rename-cancel-2'))
    expect(screen.queryByTestId('cultivar-rename-question-2')).not.toBeInTheDocument()
    expect(writes()).toEqual([])
  })

  it('offers a cultivar in use only a new one, turning this off, and never its deletion', async () => {
    const onChanged = vi.fn()
    renderUi(<CultivarsModal onClose={vi.fn()} onChanged={onChanged} />, { router: false })
    fireEvent.change(await screen.findByTestId('cultivar-name-1'), { target: { value: 'Coratina tardiva' } })
    expect(screen.queryByTestId('cultivar-delete-1')).toBeNull()
    fireEvent.click(screen.getByTestId('cultivar-rename-1'))
    expect(screen.getByTestId('cultivar-rename-question-1')).toHaveTextContent(
      '«Coratina» è già usata da pesate o contratti: il nome non si cambia. Crea una cultivar nuova e disattiva questa.')
    expect(screen.queryByTestId('cultivar-rename-confirm-1')).toBeNull()
    fireEvent.click(screen.getByTestId('cultivar-replace-1'))
    await waitFor(() => expect(screen.getByTestId('cultivar-name-3')).toHaveDisplayValue('Coratina tardiva'))
    expect(screen.getByTestId('cultivar-active-1')).not.toBeChecked()
    expect(writes()).toEqual([
      { method: 'POST', path: '/cultivars/', body: { name: 'Coratina tardiva' } },
      { method: 'PATCH', path: '/cultivars/1/', body: { is_active: false } },
    ])
    expect(onChanged).toHaveBeenCalledTimes(1)
  })

  it('says in words that a cultivar given to a weighing meanwhile keeps its name, not with the server\'s detail', async () => {
    renderUi(<CultivarsModal onClose={vi.fn()} onChanged={vi.fn()} />, { router: false })
    fireEvent.change(await screen.findByTestId('cultivar-name-4'), { target: { value: 'Ogliarola salentina' } })
    fireEvent.click(screen.getByTestId('cultivar-rename-4'))
    fireEvent.click(screen.getByTestId('cultivar-rename-confirm-4'))
    const error = await screen.findByTestId('cultivar-error-4')
    expect(error).toHaveTextContent('«Ogliarola» è già usata da pesate o contratti: il nome non si cambia. Crea una cultivar nuova e disattiva questa.')
    expect(error).not.toHaveTextContent(RENAME_REFUSED)
  })

  it('says the new cultivar was created and the old one stays active when turning it off fails', async () => {
    const real = fetch
    vi.stubGlobal('fetch', vi.fn((url, init = {}) => {
      const body = init.body ? JSON.parse(init.body) : {}
      if ((init.method || 'GET') === 'PATCH' && String(url).endsWith('/cultivars/1/') && 'is_active' in body) return Promise.resolve(new Response(null, { status: 502 }))
      return real(url, init)
    }))
    renderUi(<CultivarsModal onClose={vi.fn()} onChanged={vi.fn()} />, { router: false })
    fireEvent.change(await screen.findByTestId('cultivar-name-1'), { target: { value: 'Coratina tardiva' } })
    fireEvent.click(screen.getByTestId('cultivar-rename-1'))
    fireEvent.click(await screen.findByTestId('cultivar-replace-1'))
    expect(await screen.findByTestId('cultivar-error-1')).toHaveTextContent('Creata «Coratina tardiva», ma «Coratina» è ancora attiva: disattivala tu')
  })

  it('translates the refusal of a used cultivar for an English user', async () => {
    await i18n.changeLanguage('en')
    try {
      renderUi(<CultivarsModal onClose={vi.fn()} onChanged={vi.fn()} />, { router: false })
      fireEvent.click(await screen.findByTestId('cultivar-delete-4'))
      fireEvent.click(screen.getByTestId('cultivar-delete-confirm-4'))
      expect(await screen.findByTestId('cultivar-error-4')).toHaveTextContent('"Ogliarola" is already used by weighings or contracts: turn it off instead of deleting it.')
    } finally {
      await i18n.changeLanguage('it')
    }
  })

  it('deletes only after the confirmation, and says why a used one cannot go', async () => {
    renderUi(<CultivarsModal onClose={vi.fn()} onChanged={vi.fn()} />, { router: false })
    fireEvent.click(await screen.findByTestId('cultivar-delete-4'))
    expect(writes()).toEqual([])
    fireEvent.click(screen.getByTestId('cultivar-delete-confirm-4'))
    expect(await screen.findByTestId('cultivar-error-4')).toHaveTextContent('disattivala invece di eliminarla')

    fireEvent.click(screen.getByTestId('cultivar-delete-2'))
    fireEvent.click(screen.getByTestId('cultivar-delete-confirm-2'))
    await waitFor(() => expect(screen.queryByTestId('cultivar-row-2')).not.toBeInTheDocument())
    expect(writes().map(({ method, path }) => `${method} ${path}`)).toEqual(['DELETE /cultivars/4/', 'DELETE /cultivars/2/'])
    expect(within(screen.getByTestId('cultivars-modal')).getByTestId('cultivar-row-4')).toBeInTheDocument()
  })
})

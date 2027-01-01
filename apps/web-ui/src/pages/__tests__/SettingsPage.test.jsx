import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { renderUi } from '../../test/renderUi'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import undoStore from '../../lib/undoStore'
import { earlierUndoIsBack, heldAnswer, registerEarlierUndo } from '../../test/undo'
import { can } from '../../capabilities'

// the panels of the bottling and e-invoicing packages: markers that record who mounts them
vi.mock('../../features/bottling/MillLegalDataPanel', () => ({ default: () => <div data-test-subj="legal-panel-marker" /> }))
vi.mock('../../features/einvoicing/MillEInvoiceDataPanel', () => ({ default: () => <div data-test-subj="einvoice-panel-marker" /> }))

import SettingsPage from '../SettingsPage'

const APP_SETTINGS = {
  mill_name: 'Frantoio',
  milling_due_days: 4,
  milling_capacity: 2,
  expected_weighing_to_queue_minutes: '15.0',
  expected_queue_to_milling_minutes: '25.0',
  expected_milling_minutes: '50.0',
  expected_kg_per_hour: '800.00',
  expected_kg_per_day: '9000.00',
  member_price_per_kg: '0.30',
  non_member_price_per_kg: '0.35',
  audit_history_days: 30,
  archived_view_mode: 'days',
  archived_view_limit: 30,
  auto_enqueue_validated_weighings: false,
  public_queue_carousel_enabled: true,
  public_queue_max_cards_per_page: 12,
  public_queue_carousel_seconds: 15,
  oil_density_kg_per_l: '0.9160',
  expected_yield_percent: null,
  yield_warning_min_percent: '8.00',
  yield_warning_max_percent: '30.00',
  partita_join_mode: 'same_day',
}
const WEIGHING_SETTINGS = { id: 1, box_tare_kg: '5.500', single_box_weight_limit_kg: '150.000' }

const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers({ 'Content-Type': 'application/json' }), json: async () => body })

// The server by method and path; any other request fails the test.
let calls
let answers
beforeEach(() => {
  calls = []
  answers = {
    'GET /app-settings/': () => json(APP_SETTINGS),
    'GET /weighing-settings/': () => json(WEIGHING_SETTINGS),
    'PATCH /app-settings/': (body) => json({ ...APP_SETTINGS, ...body }),
    'PATCH /weighing-settings/': (body) => json({ ...WEIGHING_SETTINGS, ...body }),
    'PATCH /me/': (body) => json(body),
  }
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined
    calls.push({ method, path, body })
    const answer = answers[`${method} ${path}`]
    if (!answer) throw new Error(`richiesta non prevista: ${method} ${path}`)
    return answer(body)
  }))
  undoStore.setLastAction(null)
})

afterEach(() => {
  undoStore.setLastAction(null)
})

const ADMIN = { role: 'admin', username: 'e2e.admin', notification_preferences: ['customer.created', 'credit.overdue'], auto_close_fullscreen_views: false }
const OFFICE = { role: 'office', username: 'e2e.office', notification_preferences: ['customer.created'], auto_close_fullscreen_views: true }
const TABLET = { role: 'tablet', username: 'e2e.tablet', notification_preferences: [] }

const renderPage = (user = ADMIN, refreshUser = vi.fn()) => {
  renderUi(<SettingsPage user={user} refreshUser={refreshUser} />, { route: '/settings' })
  return refreshUser
}
const writes = (method, path) => calls.filter((call) => call.method === method && call.path === path)

describe('SettingsPage, the mill settings', () => {
  it('saves the operational settings with decimals as text and integers as numbers, then registers the undo', async () => {
    renderPage()
    const save = screen.getByTestId('settings-operational-save')
    // nothing to save until the stored values are in (the placeholders would reset the prices)
    expect(save).toBeDisabled()
    await waitFor(() => expect(save).toBeEnabled())
    // the value as the API sent it
    expect(screen.getByTestId('settings-member_price_per_kg').value).toBe('0,30')
    expect(screen.getByTestId('settings-oil-density').value).toBe('0,9160')
    expect(screen.getByTestId('settings-expected-yield').value).toBe('')
    expect(screen.getByText('Prezzo predefinito delle pesate secondo il tipo di cliente.')).toBeInTheDocument()

    fireEvent.change(screen.getByTestId('settings-member_price_per_kg'), { target: { value: '0.42' } })
    fireEvent.change(screen.getByTestId('settings-milling_capacity'), { target: { value: '3' } })
    fireEvent.click(save)

    await waitFor(() => expect(writes('PATCH', '/app-settings/')).toHaveLength(1))
    expect(writes('PATCH', '/app-settings/')[0].body).toEqual({
      milling_due_days: 4,
      milling_capacity: 3,
      expected_weighing_to_queue_minutes: '15.0',
      expected_queue_to_milling_minutes: '25.0',
      expected_milling_minutes: '50.0',
      expected_kg_per_hour: '800.00',
      expected_kg_per_day: '9000.00',
      member_price_per_kg: '0.42',
      non_member_price_per_kg: '0.35',
      audit_history_days: 30,
      archived_view_mode: 'days',
      archived_view_limit: 30,
      auto_enqueue_validated_weighings: false,
      public_queue_carousel_enabled: true,
      public_queue_max_cards_per_page: 12,
      public_queue_carousel_seconds: 15,
      oil_density_kg_per_l: '0.9160',
      expected_yield_percent: null,
      yield_warning_min_percent: '8.00',
      yield_warning_max_percent: '30.00',
      partita_join_mode: 'same_day',
    })
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({
      type: 'appsettings_patch',
      page: 'settings',
      undo: { endpoint: '/app-settings/', method: 'PATCH', body: { milling_capacity: 2, member_price_per_kg: '0.30' } },
    }))
  })

  it('saves how later weighings join a partita and the yield bounds, a blank bound as none', async () => {
    renderPage()
    const save = screen.getByTestId('settings-operational-save')
    await waitFor(() => expect(save).toBeEnabled())
    const mode = screen.getByTestId('settings-partita-join-mode')
    expect(mode).toHaveValue('same_day')
    expect([...mode.options].map((option) => option.value)).toEqual(['same_day', 'ask', 'never'])
    expect(screen.getByTestId('settings-yield-warning-min')).toHaveValue('8,00')
    expect(screen.getByTestId('settings-yield-warning-max')).toHaveValue('30,00')

    fireEvent.change(mode, { target: { value: 'ask' } })
    fireEvent.change(screen.getByTestId('settings-yield-warning-min'), { target: { value: '9,5' } })
    fireEvent.change(screen.getByTestId('settings-yield-warning-max'), { target: { value: '' } })
    fireEvent.click(save)
    await waitFor(() => expect(writes('PATCH', '/app-settings/')).toHaveLength(1))
    expect(writes('PATCH', '/app-settings/')[0].body).toMatchObject({
      partita_join_mode: 'ask', yield_warning_min_percent: '9.5', yield_warning_max_percent: null,
    })
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({
      undo: { body: { partita_join_mode: 'same_day', yield_warning_min_percent: '8.00', yield_warning_max_percent: '30.00' } },
    }))
  })

  it('shows the refusal of a yield bound under it', async () => {
    answers['PATCH /app-settings/'] = () => json({ yield_warning_max_percent: ['Assicurati che questo valore sia minore o uguale a 100.'] }, 400)
    renderPage()
    const save = screen.getByTestId('settings-operational-save')
    await waitFor(() => expect(save).toBeEnabled())
    const highest = screen.getByTestId('settings-yield-warning-max')
    fireEvent.change(highest, { target: { value: '130' } })
    fireEvent.click(save)
    await waitFor(() => expect(highest).toHaveAttribute('aria-invalid', 'true'))
    expect(screen.getByText(/minore o uguale a 100/)).toBeInTheDocument()
    expect(screen.getByTestId('settings-yield-warning-min')).not.toHaveAttribute('aria-invalid', 'true')
  })

  it('sends a blank price blank, so the server refuses it, and shows the refusal', async () => {
    answers['PATCH /app-settings/'] = () => json({ member_price_per_kg: ['Questo campo non può essere vuoto.'] }, 400)
    renderPage()
    const save = screen.getByTestId('settings-operational-save')
    await waitFor(() => expect(save).toBeEnabled())
    fireEvent.change(screen.getByTestId('settings-member_price_per_kg'), { target: { value: '' } })
    fireEvent.click(save)
    await waitFor(() => expect(writes('PATCH', '/app-settings/')).toHaveLength(1))
    expect(writes('PATCH', '/app-settings/')[0].body.member_price_per_kg).toBe('')
    expect(await screen.findByText(/Questo campo non può essere vuoto/)).toBeInTheDocument()
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('shows a refused field under it, and above the form that some fields are wrong', async () => {
    answers['PATCH /app-settings/'] = () => json({ member_price_per_kg: ['Questo campo non può essere vuoto.'] }, 400)
    renderPage()
    const save = screen.getByTestId('settings-operational-save')
    await waitFor(() => expect(save).toBeEnabled())
    const price = screen.getByTestId('settings-member_price_per_kg')
    fireEvent.change(price, { target: { value: '' } })
    fireEvent.click(save)
    await waitFor(() => expect(price).toHaveAttribute('aria-invalid', 'true'))
    expect(screen.getByTestId('settings-operational-error')).toHaveTextContent('Alcuni valori non sono validi')
    expect(screen.getByTestId('settings-operational-error')).not.toHaveTextContent('member_price_per_kg')
    // typing again clears the field's error
    fireEvent.change(price, { target: { value: '0.30' } })
    expect(price).not.toHaveAttribute('aria-invalid', 'true')
  })

  it('saves the tare of the weighings as text and registers the undo with the previous values', async () => {
    renderPage()
    const save = screen.getByTestId('settings-weighing-save')
    await waitFor(() => expect(save).toBeEnabled())
    expect(screen.getByTestId('settings-box-tare').value).toBe('5,500')
    fireEvent.change(screen.getByTestId('settings-box-tare'), { target: { value: '6.000' } })
    fireEvent.click(save)
    await waitFor(() => expect(writes('PATCH', '/weighing-settings/')).toHaveLength(1))
    expect(writes('PATCH', '/weighing-settings/')[0].body).toEqual({ box_tare_kg: '6.000', single_box_weight_limit_kg: '150.000' })
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({
      type: 'settings_patch',
      undo: { endpoint: '/weighing-settings/', method: 'PATCH', body: { box_tare_kg: '5.500', single_box_weight_limit_kg: '150.000' } },
    }))
  })

  it('retries a failed read of the weighings settings, and offers no retry for a failed save', async () => {
    let failing = true
    answers['GET /weighing-settings/'] = () => (failing ? json({ detail: 'Servizio non disponibile.' }, 503) : json(WEIGHING_SETTINGS))
    renderPage()
    expect(await screen.findByTestId('settings-weighing-error')).toHaveTextContent('Servizio non disponibile.')
    expect(screen.getByTestId('settings-weighing-save')).toBeDisabled()
    failing = false
    const retry = screen.getByTestId('settings-weighing-error-retry')
    expect(retry).toHaveAccessibleName('Riprova')
    fireEvent.click(retry)
    await waitFor(() => expect(screen.getByTestId('settings-box-tare').value).toBe('5,500'))
    expect(screen.queryByTestId('settings-weighing-error')).toBeNull()
    expect(writes('GET', '/weighing-settings/')).toHaveLength(2)

    // once read, a refused save is answered by saving again, not by reading again
    answers['PATCH /weighing-settings/'] = () => json({ detail: 'Servizio non disponibile.' }, 503)
    fireEvent.change(screen.getByTestId('settings-box-tare'), { target: { value: '6.000' } })
    fireEvent.click(screen.getByTestId('settings-weighing-save'))
    expect(await screen.findByTestId('settings-weighing-error')).toHaveTextContent('Servizio non disponibile.')
    expect(screen.queryByTestId('settings-weighing-error-retry')).toBeNull()
  })

  it("fills a form's save only while the form has unsaved changes, and empties it again once saved", async () => {
    renderPage()
    const save = screen.getByTestId('settings-weighing-save')
    const operational = screen.getByTestId('settings-operational-save')
    await waitFor(() => expect(save).toBeEnabled())
    await waitFor(() => expect(operational).toBeEnabled())
    expect(save).toHaveAttribute('data-variant', 'default')
    expect(operational).toHaveAttribute('data-variant', 'default')

    fireEvent.change(screen.getByTestId('settings-box-tare'), { target: { value: '6.000' } })
    expect(save).toHaveAttribute('data-variant', 'filled')
    // the other forms of the page have nothing to save
    expect(operational).toHaveAttribute('data-variant', 'default')
    expect(screen.getByTestId('settings-prefs-save')).toHaveAttribute('data-variant', 'default')

    // back to the stored value: nothing to save
    fireEvent.change(screen.getByTestId('settings-box-tare'), { target: { value: '5.500' } })
    expect(save).toHaveAttribute('data-variant', 'default')

    fireEvent.change(screen.getByTestId('settings-box-tare'), { target: { value: '6.000' } })
    fireEvent.click(save)
    await waitFor(() => expect(writes('PATCH', '/weighing-settings/')).toHaveLength(1))
    await waitFor(() => expect(save).toHaveAttribute('data-variant', 'default'))
    expect(screen.getByTestId('settings-box-tare').value).toBe('6,000')
  })

  it('hides the undo before while the settings are on their way, and gives it back when they are refused', async () => {
    for (const [path, saveSubj] of [['/weighing-settings/', 'settings-weighing-save'], ['/app-settings/', 'settings-operational-save']]) {
      const answer = heldAnswer()
      answers[`PATCH ${path}`] = () => answer.promise
      registerEarlierUndo()
      renderPage()
      const save = screen.getByTestId(saveSubj)
      await waitFor(() => expect(save).toBeEnabled())
      fireEvent.click(save)
      await waitFor(() => expect(writes('PATCH', path)).toHaveLength(1))
      expect(undoStore.getLastAction(), path).toBeNull()
      answer.send(json({ detail: 'Impostazioni non valide.' }, 400))
      await waitFor(() => expect(earlierUndoIsBack(), path).toBe(true))
      cleanup()
    }
  })

  it('shows a failed load of the mill settings and keeps their save closed', async () => {
    answers['GET /app-settings/'] = () => json({ detail: 'Servizio non disponibile.' }, 503)
    renderPage()
    expect(await screen.findByText(/Servizio non disponibile/)).toBeInTheDocument()
    expect(screen.getByTestId('settings-operational-save')).toBeDisabled()
  })

  it("lets an administrator rename the mill and tells the shell to reload its branding", async () => {
    const refreshed = vi.fn()
    window.addEventListener('oilmill:refresh-branding', refreshed)
    try {
      renderPage()
      const name = await screen.findByTestId('admin-mill-name')
      expect(name).toHaveValue('Frantoio')
      fireEvent.change(name, { target: { value: 'Frantoio del Colle' } })
      fireEvent.click(screen.getByTestId('admin-branding-save'))
      await waitFor(() => expect(refreshed).toHaveBeenCalledTimes(1))
      expect(writes('PATCH', '/app-settings/')).toEqual([{ method: 'PATCH', path: '/app-settings/', body: { mill_name: 'Frantoio del Colle' } }])
    } finally {
      window.removeEventListener('oilmill:refresh-branding', refreshed)
    }
  })

  it('offers no save of the branding without the read, and the form comes back with the retry', async () => {
    let failing = true
    answers['GET /app-settings/'] = () => (failing ? json({ detail: 'Servizio non disponibile.' }, 503) : json(APP_SETTINGS))
    renderPage()
    expect(await screen.findByTestId('settings-operational-error')).toHaveTextContent('Servizio non disponibile.')
    expect(screen.queryByTestId('admin-mill-name')).toBeNull()
    expect(screen.queryByTestId('admin-mill-logo')).toBeNull()
    expect(screen.queryByTestId('admin-branding-save')).toBeNull()
    failing = false
    const retry = screen.getByTestId('settings-operational-error-retry')
    expect(retry).toHaveAccessibleName('Riprova')
    fireEvent.click(retry)
    expect(await screen.findByTestId('admin-mill-name')).toHaveValue('Frantoio')
    expect(screen.queryByTestId('settings-operational-error')).toBeNull()
    await waitFor(() => expect(screen.getByTestId('settings-operational-save')).not.toBeDisabled())
    expect(writes('GET', '/app-settings/')).toHaveLength(2)
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([])
  })

  it('offers no save of the branding while the settings are on their way', async () => {
    let answer = null
    answers['GET /app-settings/'] = () => new Promise((resolve) => { answer = resolve })
    renderPage()
    await waitFor(() => expect(answer).not.toBeNull())
    expect(screen.getByTestId('branding-loading')).toBeInTheDocument()
    expect(screen.queryByTestId('admin-branding-save')).toBeNull()
    answer(json(APP_SETTINGS))
    expect(await screen.findByTestId('admin-mill-name')).toHaveValue('Frantoio')
    expect(screen.queryByTestId('branding-loading')).toBeNull()
  })

  it('mounts the legal and e-invoicing data of the mill for the administrators', async () => {
    renderPage()
    expect(await screen.findByTestId('legal-panel-marker')).toBeInTheDocument()
    expect(screen.getByTestId('einvoice-panel-marker')).toBeInTheDocument()
  })
})

describe('SettingsPage, the width of the numbers', () => {
  it('keeps a kilo, a minute or a day as wide as its value, not as the form', async () => {
    renderPage()
    const width = (input) => input.closest('.mantine-InputWrapper-root').style.maxWidth
    await waitFor(() => expect(screen.getByTestId('settings-box-tare')).toHaveValue('5,500'))
    expect(width(screen.getByTestId('settings-box-tare'))).toContain('20rem')
    expect(width(screen.getByTestId('settings-oil-density'))).toContain('20rem')
    expect(width(screen.getByLabelText(/^Conservazione degli eventi tecnici/))).toContain('20rem')
  })
})

describe('SettingsPage, the personal preferences', () => {
  it('shows the office no mill settings and reads none of them', async () => {
    renderPage(OFFICE)
    expect(await screen.findByTestId('settings-prefs-save')).toBeInTheDocument()
    expect(screen.queryByTestId('settings-operational-save')).toBeNull()
    expect(screen.queryByTestId('settings-weighing-save')).toBeNull()
    expect(screen.queryByTestId('legal-panel-marker')).toBeNull()
    expect(screen.queryByTestId('admin-mill-name')).toBeNull()
    expect(calls).toEqual([])
  })

  it('saves the chosen notifications and the full screen choice of the user, then reloads the user', async () => {
    const refreshUser = renderPage(OFFICE)
    expect(screen.getByLabelText('Nuovo cliente')).toBeChecked()
    expect(screen.getByLabelText('Crediti scaduti')).not.toBeChecked()
    expect(screen.getByLabelText('Schermo intero automatico sulle viste tablet e pubblica')).toBeChecked()
    fireEvent.click(screen.getByLabelText('Crediti scaduti'))
    fireEvent.click(screen.getByLabelText('Schermo intero automatico sulle viste tablet e pubblica'))
    fireEvent.click(screen.getByTestId('settings-prefs-save'))
    await waitFor(() => expect(writes('PATCH', '/me/')).toHaveLength(1))
    expect(writes('PATCH', '/me/')[0].body).toEqual({ notification_preferences: ['customer.created', 'credit.overdue'], auto_close_fullscreen_views: false })
    await waitFor(() => expect(refreshUser).toHaveBeenCalledTimes(1))
  })

  it('empties the save of the preferences once they are saved, even before the user is reloaded', async () => {
    const refreshUser = renderPage(OFFICE)
    const save = screen.getByTestId('settings-prefs-save')
    expect(save).toHaveAttribute('data-variant', 'default')
    fireEvent.click(screen.getByLabelText('Crediti scaduti'))
    expect(save).toHaveAttribute('data-variant', 'filled')
    fireEvent.click(save)
    await waitFor(() => expect(refreshUser).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(save).toHaveAttribute('data-variant', 'default'))
    expect(screen.getByLabelText('Crediti scaduti')).toBeChecked()
  })

  it('follows the user reloaded with other preferences, dropping the unsaved choices', async () => {
    const fullScreen = 'Schermo intero automatico sulle viste tablet e pubblica'
    const { rerender } = renderUi(<SettingsPage user={OFFICE} refreshUser={vi.fn()} />, { route: '/settings' })
    fireEvent.click(screen.getByLabelText(fullScreen))
    expect(screen.getByLabelText(fullScreen)).not.toBeChecked()
    expect(screen.getByTestId('settings-prefs-save')).toHaveAttribute('data-variant', 'filled')
    rerender(<SettingsPage user={{ ...OFFICE, notification_preferences: ['credit.overdue'] }} refreshUser={vi.fn()} />)
    expect(screen.getByLabelText('Nuovo cliente')).not.toBeChecked()
    expect(screen.getByLabelText('Crediti scaduti')).toBeChecked()
    expect(screen.getByLabelText(fullScreen)).toBeChecked()
    expect(screen.getByTestId('settings-prefs-save')).toHaveAttribute('data-variant', 'default')
  })

  it.each([['superuser', true], ['admin', true], ['office', false], ['viewer', false]])('shows the mill settings to the %s: %s, as can(settings.operational) says', async (role, shown) => {
    renderPage({ role, username: `e2e.${role}`, notification_preferences: [] })
    await screen.findByTestId('settings-prefs-save')
    expect(Boolean(screen.queryByTestId('settings-operational-save'))).toBe(shown)
    expect(can({ role }, 'settings.operational')).toBe(shown)
  })

  it('calls the new partita in the queue a partita, never a ticket', () => {
    renderPage(OFFICE)
    expect(screen.getByLabelText('Nuova partita in coda')).toBeInTheDocument()
    expect(screen.queryByText(/ticket/i)).toBeNull()
  })

  it('offers the tablet only the types of its role', () => {
    renderPage(TABLET)
    expect(screen.getByTestId('settings-notify-weighing.created')).toBeInTheDocument()
    expect(screen.queryByTestId('settings-notify-credit.overdue')).toBeNull()
  })
})

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import UiProvider from '../../ui/UiProvider'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DATA_CHANGED_EVENT } from '../../lib/api'
import NotificationPanel from '../NotificationPanel'

// The notification centre (WP-NOT, amministrazione-sian-pacchetti.md §7.5): the office's counts
// on top (`staff-alert-summary`), the office's types among the preferences of the STAFF only.
const json = (data, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => data })
const SUMMARY = { overdue_credits: 3, pending_corrections: 1, open_items: 2, sian_due: 0, locked_links: 1 }

function renderPanel({ role = 'office', notifications = [], types = { 'queue.updated': 'queue.updated', 'credit.overdue': 'credit.overdue' }, ...props } = {}) {
  return render(
    <UiProvider env="test">
      <NotificationPanel
        open
        user={role ? { id: 3, role } : null}
        notifications={notifications}
        notificationTypes={types}
        preferences={['credit.overdue']}
        onTogglePreference={vi.fn()}
        onMarkAllRead={vi.fn()}
        onClearAll={vi.fn()}
        onRemoveNotification={vi.fn()}
        onToggleRead={vi.fn()}
        onClose={vi.fn()}
        {...props}
      />
    </UiProvider>,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('NotificationPanel', () => {
  it('opens with the office counts, each above zero a link to its page', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(SUMMARY))
    vi.stubGlobal('fetch', fetchMock)
    const onOpenLink = vi.fn()
    renderPanel({ onOpenLink })
    const summary = await screen.findByTestId('staff-alert-summary')
    await waitFor(() => expect(summary).toHaveAttribute('data-state', 'ok'))
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/api\/v1\/staff-alerts\/summary\/$/)
    expect(screen.getByTestId('staff-alert-count-overdue_credits')).toHaveTextContent('Crediti scaduti: 3')
    expect(screen.getByTestId('staff-alert-count-pending_corrections')).toHaveTextContent('Correzioni da confermare: 1')
    expect(screen.getByTestId('staff-alert-count-open_items')).toHaveAttribute('data-count', '2')
    expect(screen.getByTestId('staff-alert-count-sian_due')).toHaveAttribute('data-count', '0')

    fireEvent.click(screen.getByRole('button', { name: /Crediti scaduti: 3/ }))
    expect(onOpenLink).toHaveBeenCalledWith({ path: '/credits?status=overdue' })
    fireEvent.click(screen.getByRole('button', { name: /Punti aperti: 2/ }))
    expect(onOpenLink).toHaveBeenLastCalledWith({ path: '/reconciliation?tab=items' })
    // F5: the receipt links locked by wrong attempts, reissued from the weighings
    expect(screen.getByTestId('staff-alert-count-locked_links')).toHaveTextContent('Link bloccati: 1')
    fireEvent.click(screen.getByRole('button', { name: /Link bloccati: 1/ }))
    expect(onOpenLink).toHaveBeenLastCalledWith({ path: '/weighings' })
    // nothing to open at zero
    expect(screen.queryByRole('button', { name: /Scadenze SIAN/ })).toBeNull()
  })

  it('reads the counts again on an office event', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(SUMMARY))
    vi.stubGlobal('fetch', fetchMock)
    renderPanel()
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    fetchMock.mockResolvedValue(json({ ...SUMMARY, open_items: 3 }))
    act(() => { window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event: 'reconciliation.updated', item_ids: [4] } })) })
    await waitFor(() => expect(screen.getByTestId('staff-alert-count-open_items')).toHaveAttribute('data-count', '3'))
    act(() => { window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event: 'weighing.created', id: 1 } })) })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it.each(['tablet', 'forklift', 'viewer', null])('shows no office counts to %s and asks for none', (role) => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    renderPanel({ role })
    expect(screen.queryByTestId('staff-alert-summary')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('says when the counts cannot be read, and still lists the notifications', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ detail: 'boom' }, 500)))
    renderPanel({ notifications: [{ id: 'n1', title: 'Correzione olio da confermare', message: 'x', createdAt: new Date().toISOString(), read: false, eventType: 'oil_correction.requested' }] })
    await waitFor(() => expect(screen.getByTestId('staff-alert-summary')).toHaveAttribute('data-state', 'error'))
    expect(screen.getByTestId('staff-alert-summary')).toHaveTextContent('Conteggi non disponibili')
    expect(screen.getByTestId('notification-item')).toHaveAttribute('data-event', 'oil_correction.requested')
  })

  it('has one title, the label of the dialog', () => {
    renderPanel()
    const title = screen.getByRole('heading', { name: 'Centro notifiche' })
    expect(screen.getAllByRole('heading', { name: 'Centro notifiche' })).toHaveLength(1)
    expect(title).toHaveAttribute('id', 'notifications-panel-title')
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-labelledby', 'notifications-panel-title')
  })

  it.each(['superuser', 'admin', 'office', 'tablet', 'forklift'])('has the push card of this device among the preferences for %s', (role) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(SUMMARY)))
    renderPanel({ role })
    expect(screen.getByTestId('pwa-push-card')).toHaveTextContent('Notifiche su questo dispositivo')
  })

  it('has no push card for the viewer, who never receives pushes', () => {
    vi.stubGlobal('fetch', vi.fn())
    renderPanel({ role: 'viewer' })
    expect(screen.queryByTestId('pwa-push-card')).toBeNull()
  })

  it('marks a notification read or unread and deletes it from its own buttons, without opening it', () => {
    const onToggleRead = vi.fn()
    const onRemoveNotification = vi.fn()
    const onActivateNotification = vi.fn()
    const createdAt = new Date().toISOString()
    renderPanel({
      role: 'viewer',
      notifications: [
        { id: 'n1', title: 'Nuova pesata', message: '', createdAt, read: false, eventType: 'weighing.created' },
        { id: 'n2', title: 'Aggiornamento coda', message: '', createdAt, read: true, eventType: 'queue.updated' },
      ],
      onToggleRead,
      onRemoveNotification,
      onActivateNotification,
    })
    fireEvent.click(screen.getByRole('button', { name: 'Segna come letta' }))
    fireEvent.click(screen.getByRole('button', { name: 'Segna come non letta' }))
    expect(onToggleRead.mock.calls).toEqual([['n1'], ['n2']])
    fireEvent.click(screen.getAllByRole('button', { name: 'Elimina' })[1])
    expect(onRemoveNotification).toHaveBeenCalledWith('n2')
    expect(onActivateNotification).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Nuova pesata'))
    expect(onActivateNotification).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1' }))
  })

  it('gives the read and delete buttons of each notification their subjects', () => {
    const createdAt = new Date().toISOString()
    renderPanel({ role: 'viewer', notifications: [{ id: 'n1', title: 'Nuova pesata', message: '', createdAt, read: false, eventType: 'weighing.created' }] })
    const item = screen.getByTestId('notification-item')
    expect(within(item).getByTestId('notification-toggle-read')).toBe(within(item).getByRole('button', { name: 'Segna come letta' }))
    expect(within(item).getByTestId('notification-delete')).toBe(within(item).getByRole('button', { name: 'Elimina' }))
  })

  it('labels the office types among the preferences', () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(SUMMARY)))
    renderPanel()
    expect(screen.getByTestId('notifications-pref-credit.overdue')).toBeInTheDocument()
    expect(screen.getByText('Crediti scaduti')).toBeInTheDocument()
  })
})

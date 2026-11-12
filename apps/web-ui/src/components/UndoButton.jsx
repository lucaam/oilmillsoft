import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiButton, EuiButtonEmpty, EuiPopover, EuiPopoverTitle, EuiSpacer, EuiText, EuiToolTip } from '@elastic/eui'
import undoStore from '../lib/undoStore'
import { apiFetch, describeError } from '../lib/api'
import { useNotificationContext } from '../notifications/NotificationProvider'
import { useConnectivity } from '../offline/ConnectivityProvider'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'

// The single "Annulla ultima azione" of the app (docs/specs/fase-2-ux-offline.md §2.4, UX-4),
// in the header of AppShell and FullscreenLayout, on every page and in every layout.
//
// Pages register what it undoes only after the server accepted their action:
//   undoStore.setLastAction({ type, page, description, undo: { endpoint, method, body } })
// `description` says what the undo does ("Elimina il cliente C0012") and is always shown
// before the undo runs: in the button on desktop and tablet (one tap undoes), in a popover
// with a confirmation on the phone (no room in the header). `page` is the route id of the
// page that registered it: after the undo only that page reloads its data.
//
// Disabled when there is nothing to undo and offline (useConnectivity): an operation still
// waiting is discarded from the outbox panel, not undone on the server.
export default function UndoButton({ currentPage }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { online } = useConnectivity()
  const { layout, touch } = useLayoutMode()
  const [lastAction, setLastAction] = useState(() => undoStore.getLastAction())
  const [busy, setBusy] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  useEffect(() => {
    const unsubscribe = undoStore.subscribe(setLastAction)
    setLastAction(undoStore.getLastAction()) // registered between the first render and now
    return unsubscribe
  }, [])

  const phone = layout === 'phone'
  const available = Boolean(lastAction?.undo?.endpoint)
  const offline = online === false
  const disabled = !available || offline || busy
  const description = lastAction?.description || t('undo.generic')
  // nothing to undo or offline: the popover would have nothing to confirm
  const showConfirm = confirmOpen && !disabled

  // Refused (4xx: the record changed or is gone): dropped and explained. Network error: kept
  // for a retry. Only the action undone is cleared: one registered meanwhile stays.
  const undoLastAction = async () => {
    const action = lastAction
    const undo = action?.undo
    if (!undo?.endpoint || busy || offline) return
    setBusy(true)
    const clearThis = () => { if (undoStore.getLastAction() === action) undoStore.clearLastAction() }
    try {
      await apiFetch(undo.endpoint, { method: undo.method || 'POST', body: undo.body })
      clearThis()
      setConfirmOpen(false)
      addToast({ title: t('undo.done'), text: action.description, color: 'success' })
      // the page showing the undone data reloads it; any other page has nothing stale, and
      // reloading it would throw away what is being typed there
      if (!action.page || action.page === currentPage) {
        window.dispatchEvent(new CustomEvent('oilmill:refresh-current-page', {
          detail: { page: currentPage, source: 'undo' },
        }))
      }
    } catch (err) {
      if (err?.status >= 400 && err.status < 500) clearThis()
      addToast({ title: describeError(err, t('undo.failed')), color: 'danger' })
    } finally {
      setBusy(false)
    }
  }

  let label = t('undo.label_action', { description })
  if (busy) label = t('undo.undoing')
  else if (phone || !available) label = t('undo.label')
  else if (offline) label = t('undo.label_offline')
  let hint = t('undo.label_action', { description })
  if (!available) hint = t('undo.nothing')
  else if (offline) hint = t('undo.offline')

  const button = (
    <EuiButtonEmpty
      size="m"
      iconType="undo"
      color={disabled ? 'text' : 'primary'}
      data-test-subj="undo-button"
      isDisabled={disabled}
      isLoading={busy}
      aria-expanded={phone ? showConfirm : undefined}
      onClick={phone ? () => setConfirmOpen((open) => !open) : undoLastAction}
      // the description is truncated, never hidden: the tooltip (mouse) has all of it
      css={[touch && TOUCH_TARGET, { maxWidth: phone ? undefined : layout === 'desktop' ? '28rem' : '16rem' }]}
    >
      {label}
    </EuiButtonEmpty>
  )

  if (phone) {
    return (
      <EuiPopover
        button={button}
        isOpen={showConfirm}
        closePopover={() => setConfirmOpen(false)}
        anchorPosition="downRight"
        panelPaddingSize="m"
        aria-label={t('undo.title')}
        panelProps={{ 'data-test-subj': 'undo-popover' }}
      >
        <EuiPopoverTitle>{t('undo.title')}</EuiPopoverTitle>
        <EuiText size="s"><p data-test-subj="undo-description">{description}</p></EuiText>
        <EuiSpacer size="m" />
        <EuiButton
          fill
          fullWidth
          iconType="undo"
          data-test-subj="undo-confirm"
          isLoading={busy}
          onClick={undoLastAction}
          css={touch ? TOUCH_TARGET : undefined}
        >
          {t('undo.confirm')}
        </EuiButton>
      </EuiPopover>
    )
  }
  // on touch there is no hover: everything the tooltip says is already in the label
  return touch ? button : <EuiToolTip position="bottom" content={hint}>{button}</EuiToolTip>
}

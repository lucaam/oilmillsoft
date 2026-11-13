import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiFlexGroup,
  EuiFlexItem,
  EuiPopover,
  EuiPopoverTitle,
  EuiSpacer,
  EuiText,
  EuiToolTip,
} from '@elastic/eui'
import undoStore from '../lib/undoStore'
import { apiFetch, describeError } from '../lib/api'
import { useNotificationContext } from '../notifications/NotificationProvider'
import { useConnectivity } from '../offline/ConnectivityProvider'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'

// The single "Annulla ultima azione" of the app (docs/specs/fase-2-ux-offline.md §2.4, UX-4),
// in the header of AppShell and FullscreenLayout, on every page and in every layout.
//
// Pages register what it undoes only after the server accepted their action:
//   undoStore.setLastAction({ type, page, description, undo: { endpoint, method, body, ifMatch } })
// `ifMatch` (the version the action left) makes the undo conditional: a 412 means the record
// changed since, and the undo is dropped with its own message (nothing is overwritten).
// `description` says what the undo does ("Elimina il cliente C0012") and the operator always
// reads all of it before the undo runs:
//   - mouse: in the button, all of it in the tooltip; one click undoes;
//   - touch: in the button; one tap undoes when it fits, otherwise the tap opens a popover with
//     the whole description and the confirmation;
//   - phone: no room in the header, always the popover.
// `page` is the route id of the page that registered it: after the undo only that page reloads.
//
// Disabled when there is nothing to undo and offline (useConnectivity), with the reason written
// in the button (no hover on touch): an operation still waiting is discarded from the outbox
// panel, not undone on the server.

// The request that undoes `action`, then the toast and the reload of the page that shows the
// undone data. Refused (4xx: the record changed or is gone): dropped and explained. Network
// error: kept for a retry. Only the action undone is cleared: one registered meanwhile stays.
// -> 'done' | 'failed' | 'skipped' (nothing to undo, or offline: nothing is sent)
export async function undoAction(action, { online = true, currentPage, addToast, t }) {
  const undo = action?.undo
  if (!undo?.endpoint || online === false) return 'skipped'
  const clearThis = () => { if (undoStore.getLastAction() === action) undoStore.clearLastAction() }
  try {
    const ifMatch = undo.ifMatch ?? null
    await apiFetch(undo.endpoint, { method: undo.method || 'POST', body: undo.body, ...(ifMatch !== null ? { ifMatch } : {}) })
    clearThis()
    addToast({ title: t('undo.done'), text: action.description, color: 'success' })
    // any other page has nothing stale, and reloading it would throw away what is being typed
    if (!action.page || action.page === currentPage) {
      window.dispatchEvent(new CustomEvent('oilmill:refresh-current-page', {
        detail: { page: currentPage, source: 'undo' },
      }))
    }
    return 'done'
  } catch (err) {
    if (err?.status >= 400 && err.status < 500) clearThis()
    if (err?.status === 412) {
      // changed by someone else after this action: undoing would overwrite their edit
      addToast({ title: t('undo.stale'), text: action.description, color: 'warning' })
      return 'failed'
    }
    addToast({ title: describeError(err, t('undo.failed')), color: 'danger' })
    return 'failed'
  }
}

// the button's text cut with an ellipsis (measured when tapped: fonts, width and text change)
const isTruncated = (element) => Boolean(element) && element.scrollWidth - element.clientWidth > 1

export default function UndoButton({ currentPage }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { online } = useConnectivity()
  const { layout, touch } = useLayoutMode()
  const [lastAction, setLastAction] = useState(() => undoStore.getLastAction())
  const [busy, setBusy] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const labelRef = useRef(null)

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
  // offline on touch: the reason is written under the label (there is no tooltip to read)
  const offlineReason = offline && available && (touch || phone)

  const runUndo = async () => {
    if (busy) return
    setBusy(true)
    try {
      if ((await undoAction(lastAction, { online, currentPage, addToast, t })) === 'done') setConfirmOpen(false)
    } finally {
      setBusy(false)
    }
  }

  const onClick = () => {
    if (phone || (touch && isTruncated(labelRef.current))) setConfirmOpen((open) => !open)
    else runUndo()
  }

  let label = t('undo.label_action', { description })
  if (busy) label = t('undo.undoing')
  else if (!available) label = t('undo.label')
  else if (offline) label = phone ? t('undo.label_offline_short') : t('undo.label_offline')
  else if (phone) label = t('undo.label')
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
      aria-expanded={phone || touch ? showConfirm : undefined}
      onClick={onClick}
      textProps={offlineReason ? false : { ref: labelRef }}
      // the description is truncated, never hidden: tooltip (mouse) or popover (touch)
      css={[touch && TOUCH_TARGET, { maxWidth: phone ? undefined : layout === 'desktop' ? '28rem' : '16rem' }]}
    >
      {offlineReason ? (
        <EuiFlexGroup component="span" direction="column" gutterSize="none" alignItems="flexStart" responsive={false}>
          <EuiFlexItem component="span" className="eui-textTruncate">{label}</EuiFlexItem>
          <EuiFlexItem component="span" className="eui-textTruncate">
            <EuiText component="span" size="xs" color="subdued" data-test-subj="undo-offline-reason">{t('undo.offline_short')}</EuiText>
          </EuiFlexItem>
        </EuiFlexGroup>
      ) : label}
    </EuiButtonEmpty>
  )

  if (phone || touch) {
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
          onClick={runUndo}
          css={touch ? TOUCH_TARGET : undefined}
        >
          {t('undo.confirm')}
        </EuiButton>
      </EuiPopover>
    )
  }
  return <EuiToolTip position="bottom" content={hint}>{button}</EuiToolTip>
}

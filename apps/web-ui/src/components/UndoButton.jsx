import React, { useEffect, useState } from 'react'
import undoStore from '../lib/undoStore'
import { apiFetch, describeError } from '../lib/api'
import { useNotificationContext } from '../notifications/NotificationProvider'
import { EuiButton, EuiButtonIcon, EuiToolTip } from '@elastic/eui'
import { useTranslation } from 'react-i18next'

export default function UndoButton({ user, currentPage, compact = false }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [lastAction, setLastAction] = useState(undoStore.getLastAction())
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const unsub = undoStore.subscribe((a) => setLastAction(a))
    return unsub
  }, [])

  const canUndoHere = () => {
    if (!lastAction) return false
    if (!lastAction.page) return true // global
    return lastAction.page === currentPage
  }

  // Every page registers the undo as the request that reverses its action ({ endpoint,
  // method, body }), only after the server accepted the action. A refused undo (4xx: the
  // record changed or is gone) is dropped and explained; a network error keeps it for a retry.
  const handleClick = async () => {
    const action = lastAction
    const undo = action?.undo
    if (!undo?.endpoint || busy) return
    setBusy(true)
    // only the action undone: one registered meanwhile (another click) stays
    const clearThis = () => { if (undoStore.getLastAction() === action) undoStore.clearLastAction() }
    try {
      await apiFetch(undo.endpoint, { method: undo.method || 'POST', body: undo.body })
      clearThis()
      window.dispatchEvent(new CustomEvent('oilmill:refresh-current-page', {
        detail: { page: currentPage, source: 'undo' },
      }))
    } catch (err) {
      if (err?.status >= 400 && err.status < 500) clearThis()
      addToast({ title: describeError(err, t('undo.failed')), color: 'danger' })
    } finally {
      setBusy(false)
    }
  }

  const title = lastAction?.description || ''
  const buttonLabel = busy ? t('queue.undoing') : t('queue.undo')
  const disabled = !lastAction?.undo?.endpoint || !canUndoHere() || busy
  const tooltipContent = canUndoHere() && lastAction ? title : t('queue.undo_last_action')

  return (
    <EuiToolTip position="bottom" content={tooltipContent}>
      {compact ? (
        <EuiButtonIcon
          iconType="undo"
          aria-label={buttonLabel}
          data-test-subj="undo-button"
          onClick={handleClick}
          isDisabled={disabled}
          isLoading={busy}
          display="fill"
          color={lastAction && canUndoHere() ? 'warning' : 'text'}
        />
      ) : (
        <EuiButton
          iconType="undo"
          size="s"
          data-test-subj="undo-button"
          onClick={handleClick}
          isDisabled={disabled}
          isLoading={busy}
          fill={Boolean(lastAction && canUndoHere())}
        >
          {buttonLabel}
        </EuiButton>
      )}
    </EuiToolTip>
  )
}

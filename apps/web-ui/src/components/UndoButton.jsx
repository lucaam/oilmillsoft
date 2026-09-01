import React, { useEffect, useState } from 'react'
import undoStore from '../lib/undoStore'
import { getApiConfig, getJsonHeaders } from '../config'
import { EuiButton, EuiButtonIcon, EuiToolTip } from '@elastic/eui'
import { useTranslation } from 'react-i18next'

function getCurrentPage() {
  const hashValue = window.location.hash.replace(/^#\/?/, '').trim()
  if (hashValue) return hashValue
  const pathValue = window.location.pathname.replace(/^\/+|\/+$/g, '')
  if (pathValue) return pathValue
  return 'dashboard'
}

export default function UndoButton({ user, currentPage, compact = false }) {
  const { t } = useTranslation()
  const [lastAction, setLastAction] = useState(undoStore.getLastAction())
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const unsub = undoStore.subscribe((a) => setLastAction(a))
    return unsub
  }, [])

  const canUndoHere = () => {
    if (!lastAction) return false
    if (!lastAction.page) return true // global
    const page = currentPage || getCurrentPage()
    return lastAction.page === page
  }

  const handleClick = async () => {
    if (!lastAction || busy) return
    setBusy(true)
    try {
      const config = getApiConfig()
      let succeeded = false
      // If action contains explicit undo info, use it
      if (lastAction.undo && lastAction.undo.endpoint) {
        const { endpoint, method = 'POST', body } = lastAction.undo
        const response = await fetch(`${config.api.base}${endpoint}`, {
          method,
          credentials: 'include',
          headers: getJsonHeaders({ includeCsrf: true }),
          body: body ? JSON.stringify(body) : undefined,
        })
        if (!response.ok) {
          console.error('Undo failed', await response.text())
          return
        }
        succeeded = true
      } else if (lastAction.type === 'enqueue' && lastAction.ticketId) {
        const response = await fetch(`${config.api.base}/queue-tickets/undo/`, {
          method: 'POST',
          credentials: 'include',
          headers: getJsonHeaders({ includeCsrf: true }),
          body: JSON.stringify({ ticket_id: lastAction.ticketId }),
        })
        succeeded = response.ok
      } else if (lastAction.type === 'batch_patch' && lastAction.batchId) {
        const response = await fetch(`${config.api.base}/milling-batches/${lastAction.batchId}/`, {
          method: 'PATCH',
          credentials: 'include',
          headers: getJsonHeaders({ includeCsrf: true }),
          body: JSON.stringify({ oil_liters: lastAction.prevLiters }),
        })
        succeeded = response.ok
      } else if (lastAction.type === 'weighing_validate' && lastAction.weighingId) {
        const response = await fetch(`${config.api.base}/weighings/${lastAction.weighingId}/invalidate/`, {
          method: 'POST',
          credentials: 'include',
          headers: getJsonHeaders({ includeCsrf: true }),
        })
        succeeded = response.ok
      } else {
        console.warn('Unknown undo action', lastAction)
      }

      if (succeeded) {
        undoStore.clearLastAction()
        window.dispatchEvent(new CustomEvent('oilmill:refresh-current-page', {
          detail: { page: currentPage || getCurrentPage(), source: 'undo' },
        }))
      }
    } catch (err) {
      console.error(err)
    } finally {
      setBusy(false)
    }
  }

  const title = lastAction?.description || ''
  const buttonLabel = busy ? t('queue.undoing') : t('queue.undo')
  const disabled = !lastAction || !canUndoHere() || busy
  const tooltipContent = canUndoHere() && lastAction ? title : t('queue.undo_last_action')

  return (
    <EuiToolTip position="bottom" content={tooltipContent}>
      {compact ? (
        <EuiButtonIcon
          iconType="undo"
          aria-label={buttonLabel}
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

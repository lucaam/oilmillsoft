import React, { useEffect, useState } from 'react'
import undoStore from '../lib/undoStore'
import { getApiConfig, getJsonHeaders } from '../config'
import { RotateCcw } from 'lucide-react'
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
  const [hover, setHover] = useState(false)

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

  return (
    <div style={{ position: 'relative', display: 'inline-block' }}>
      <button
        type='button'
        onClick={handleClick}
        disabled={disabled}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        aria-label={buttonLabel}
        title={canUndoHere() && lastAction ? title : t('queue.undo_last_action')}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: compact ? 0 : '0.4rem',
          width: compact ? '40px' : 'auto',
          minWidth: compact ? '40px' : 'auto',
          height: '40px',
          border: '1px solid var(--border-soft)',
          borderRadius: '999px',
          backgroundColor: lastAction && canUndoHere() ? 'var(--color-terracotta)' : 'var(--surface-panel)',
          padding: compact ? '0' : '0 0.8rem',
          cursor: disabled ? 'not-allowed' : 'pointer',
          color: lastAction && canUndoHere() ? '#fff' : 'var(--text-secondary)',
          opacity: disabled ? 0.75 : 1,
          flexShrink: 0,
        }}
      >
        <RotateCcw size={18} />
        {!compact && <span>{buttonLabel}</span>}
      </button>
      {hover && lastAction && (
        <div style={{
          position: 'absolute',
          top: 'calc(100% + 8px)',
          right: 0,
          zIndex: 60,
          minWidth: '220px',
          maxWidth: '320px',
          background: 'var(--surface-panel)',
          border: '1px solid var(--border-soft)',
          borderRadius: '12px',
          padding: '0.75rem',
          boxShadow: 'var(--shadow)',
          color: 'var(--text-primary)',
          fontSize: '0.88rem',
        }}>
          <div style={{ fontWeight: 700, marginBottom: '0.3rem' }}>{lastAction.description || t('queue.undo_last_action')}</div>
          <div style={{ color: 'var(--text-secondary)', fontSize: '0.82rem' }}>{t('audit.subtitle')}</div>
        </div>
      )}
    </div>
  )
}

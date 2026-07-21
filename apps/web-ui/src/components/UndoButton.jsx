import React, { useEffect, useState } from 'react'
import undoStore from '../lib/undoStore'
import { getApiConfig, getJsonHeaders } from '../config'

function getCurrentPage() {
  const hashValue = window.location.hash.replace(/^#\/?/, '').trim()
  if (hashValue) return hashValue
  const pathValue = window.location.pathname.replace(/^\/+|\/+$/g, '')
  if (pathValue) return pathValue
  return 'dashboard'
}

export default function UndoButton({ user, currentPage }) {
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
        undoStore.clearLastAction()
        window.location.reload()
        return
      }

      // Fallback: try common types
      if (lastAction.type === 'enqueue' && lastAction.ticketId) {
        const response = await fetch(`${config.api.base}/queue-tickets/undo/`, {
          method: 'POST',
          credentials: 'include',
          headers: getJsonHeaders({ includeCsrf: true }),
          body: JSON.stringify({ ticket_id: lastAction.ticketId }),
        })
        if (response.ok) {
          undoStore.clearLastAction()
          window.location.reload()
        }
      } else if (lastAction.type === 'batch_patch' && lastAction.batchId) {
        const response = await fetch(`${config.api.base}/milling-batches/${lastAction.batchId}/`, {
          method: 'PATCH',
          credentials: 'include',
          headers: getJsonHeaders({ includeCsrf: true }),
          body: JSON.stringify({ oil_liters: lastAction.prevLiters }),
        })
        if (response.ok) {
          undoStore.clearLastAction()
          window.location.reload()
        }
      } else if (lastAction.type === 'weighing_validate' && lastAction.weighingId) {
        const response = await fetch(`${config.api.base}/weighings/${lastAction.weighingId}/invalidate/`, {
          method: 'POST',
          credentials: 'include',
          headers: getJsonHeaders({ includeCsrf: true }),
        })
        if (response.ok) {
          undoStore.clearLastAction()
          window.location.reload()
        }
      } else {
        console.warn('Unknown undo action', lastAction)
      }
    } catch (err) {
      console.error(err)
    } finally {
      setBusy(false)
    }
  }

  const title = lastAction?.description || (lastAction ? JSON.stringify(lastAction) : '')

  return (
    <div style={{ position: 'relative', display: 'inline-block' }}>
      <button
      type='button'
      onClick={handleClick}
      disabled={!lastAction || !canUndoHere() || busy}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      title={canUndoHere() && lastAction ? `Ripristina: ${title}` : 'Nessuna azione annullabile qui'}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.35rem',
        border: '1px solid var(--border-soft)',
        borderRadius: '999px',
        backgroundColor: lastAction && canUndoHere() ? 'var(--color-terracotta)' : 'var(--surface-bg)',
        padding: '0.45rem 0.75rem',
        cursor: lastAction && canUndoHere() && !busy ? 'pointer' : 'not-allowed',
        color: lastAction && canUndoHere() ? '#fff' : 'var(--text-secondary)'
      }}
    >
      {busy ? 'Annullando...' : 'Annulla'}
    </button>
      {hover && lastAction && (
        <div style={{
          position: 'absolute',
          top: 'calc(100% + 8px)',
          right: 0,
          zIndex: 60,
          minWidth: '200px',
          maxWidth: '420px',
          background: 'white',
          border: '1px solid var(--border-soft)',
          borderRadius: '8px',
          padding: '0.6rem',
          boxShadow: '0 8px 24px rgba(15,23,42,0.12)',
          color: 'var(--text-primary)',
          fontSize: '0.9rem',
        }}>
          <div style={{ fontWeight: 700, marginBottom: '0.4rem' }}>{lastAction.description || 'Azione annullabile'}</div>
          {lastAction.undo && lastAction.undo.body && (
            <pre style={{ whiteSpace: 'pre-wrap', margin: 0, fontSize: '0.8rem', color: '#374151' }}>{JSON.stringify(lastAction.undo.body, null, 2)}</pre>
          )}
          {!lastAction.undo && (
            <div style={{ color: '#6b7280', fontSize: '0.85rem' }}>{JSON.stringify(lastAction)}</div>
          )}
        </div>
      )}
    </div>
  )
}

import React, { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { getApiConfig, getJsonHeaders } from '../config'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiPageTemplate,
  EuiSkeletonText,
  EuiSpacer,
} from '@elastic/eui'

/**
 * Shown at /confirm-oidc-link after the SSO provider redirects back.
 * The server stored the pending link in the session; this page lets the
 * user decide whether to link their SSO identity to the existing local
 * account or to continue as a separate SSO account.
 */
export default function SSOLinkConfirmPage({ onAuthSuccess }) {
  const config = getApiConfig()
  const navigate = useNavigate()
  const [info, setInfo] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const finish = async (user) => {
    await onAuthSuccess?.(user)
    navigate('/', { replace: true })
  }

  useEffect(() => {
    fetch(`${config.api.base}/auth/oidc/pending-link/`, { credentials: 'include' })
      .then((r) => r.json())
      .then((data) => {
        setInfo(data)
        if (!data.pending) {
          // No pending link: already completed or session expired.
          finish()
        }
      })
      .catch(() => setError('Impossibile caricare le informazioni sul collegamento SSO.'))
      .finally(() => setLoading(false))
  }, [])

  const handleConfirm = async () => {
    setSubmitting(true)
    setError('')
    try {
      const r = await fetch(`${config.api.base}/auth/oidc/confirm-link/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) {
        setError(data.detail || 'Errore durante il collegamento.')
        return
      }
      await finish(data.user || null)
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  const handleReject = async () => {
    setSubmitting(true)
    setError('')
    try {
      const r = await fetch(`${config.api.base}/auth/oidc/reject-link/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) {
        setError(data.detail || 'Accesso negato.')
        return
      }
      await finish(data.user || null)
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  if (!loading && !info?.pending) {
    return null
  }

  return (
    <EuiPageTemplate panelled={false} minHeight="100vh">
      <EuiPageTemplate.EmptyPrompt
        color="plain"
        hasBorder
        iconType="link"
        title={<h1>Collega account SSO</h1>}
        body={(
          <EuiSkeletonText lines={4} isLoading={loading} contentAriaLabel="account SSO">
            <p>
              L'identità SSO con email <strong>{info?.sso_email}</strong>
              {info?.sso_name && <> ({info.sso_name})</>} corrisponde all'account locale esistente{' '}
              <strong>{info?.existing_username}</strong>.
            </p>
            <p>
              Vuoi collegare questi due account? Dopo il collegamento, il login SSO utilizzerà
              automaticamente l'account locale esistente.
            </p>
            {error && (
              <>
                <EuiSpacer size="m" />
                <EuiCallOut color="danger" iconType="error" size="s" title={error} />
              </>
            )}
          </EuiSkeletonText>
        )}
        actions={[
          <EuiButton key="link" fill isLoading={submitting} isDisabled={loading} onClick={handleConfirm}>
            Sì, collega gli account
          </EuiButton>,
          <EuiButtonEmpty key="separate" isDisabled={submitting || loading} onClick={handleReject}>
            No, usa un account SSO separato
          </EuiButtonEmpty>,
        ]}
      />
    </EuiPageTemplate>
  )
}

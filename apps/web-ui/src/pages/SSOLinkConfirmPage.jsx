import React, { useState, useEffect } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import {
  EuiPage,
  EuiPageBody,
  EuiPageSection,
  EuiPanel,
  EuiTitle,
  EuiText,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiSpacer,
} from '@elastic/eui'

/**
 * Shown at #/confirm-oidc-link after the SSO provider redirects back.
 * The server stored the pending link in the session; this page lets the
 * user decide whether to link their SSO identity to the existing local
 * account or to continue as a separate SSO account.
 */
export default function SSOLinkConfirmPage({ onAuthSuccess }) {
  const config = getApiConfig()
  const [info, setInfo] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    fetch(`${config.api.base}/auth/oidc/pending-link/`, { credentials: 'include' })
      .then((r) => r.json())
      .then((data) => {
        setInfo(data)
        if (!data.pending) {
          // No pending link – maybe already completed or session expired.
          // Redirect to the main app; refreshUser will pick up the session.
          onAuthSuccess?.()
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
      onAuthSuccess?.(data.user || null)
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
      onAuthSuccess?.(data.user || null)
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <EuiPage paddingSize="none" css={{ minHeight: '100vh', alignItems: 'center', justifyContent: 'center' }}>
        <EuiPageBody component="main" css={{ maxWidth: '32rem', width: '100%' }}>
          <EuiPageSection>
            <EuiPanel paddingSize="l" hasShadow hasBorder>
              <EuiText textAlign="center" color="subdued"><p>Caricamento…</p></EuiText>
            </EuiPanel>
          </EuiPageSection>
        </EuiPageBody>
      </EuiPage>
    )
  }

  if (!info?.pending) {
    return null
  }

  return (
    <EuiPage paddingSize="none" css={{ minHeight: '100vh', alignItems: 'center', justifyContent: 'center' }}>
      <EuiPageBody component="main" css={{ maxWidth: '32rem', width: '100%' }}>
        <EuiPageSection>
          <EuiPanel paddingSize="l" hasShadow hasBorder>
            <EuiTitle size="m"><h1>Collega account SSO</h1></EuiTitle>
            <EuiSpacer size="m" />

            <EuiText color="subdued">
              <p>
                L'identità SSO con email <strong>{info.sso_email}</strong>
                {info.sso_name && <> ({info.sso_name})</>} corrisponde all'account locale esistente{' '}
                <strong>{info.existing_username}</strong>.
              </p>
              <p>
                Vuoi collegare questi due account? Dopo il collegamento, il login SSO utilizzerà
                automaticamente l'account locale esistente.
              </p>
            </EuiText>

            {error && (
              <>
                <EuiSpacer size="m" />
                <EuiCallOut color="danger" size="s" title={error} />
              </>
            )}

            <EuiSpacer size="l" />

            <EuiButton fill fullWidth isLoading={submitting} onClick={handleConfirm}>
              Sì, collega gli account
            </EuiButton>
            <EuiSpacer size="s" />
            <EuiButtonEmpty fullWidth isDisabled={submitting} onClick={handleReject}>
              No, usa un account SSO separato
            </EuiButtonEmpty>
          </EuiPanel>
        </EuiPageSection>
      </EuiPageBody>
    </EuiPage>
  )
}

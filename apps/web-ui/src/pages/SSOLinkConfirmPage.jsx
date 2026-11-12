import React, { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Trans, useTranslation } from 'react-i18next'
import { apiFetch, describeError } from '../lib/api'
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
  const { t } = useTranslation()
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
    apiFetch('/auth/oidc/pending-link/')
      .then((data) => {
        setInfo(data)
        if (!data?.pending) {
          // No pending link: already completed or session expired.
          finish()
        }
      })
      .catch((err) => {
        // 404: SSO switched off (OILMILL_OIDC_ENABLED) — nothing to confirm here
        if (err?.status === 404) finish()
        else setError(describeError(err, t('sso_link.load_failed')))
      })
      .finally(() => setLoading(false))
  }, [])

  const handleConfirm = async () => {
    setSubmitting(true)
    setError('')
    try {
      const data = await apiFetch('/auth/oidc/confirm-link/', { method: 'POST' })
      await finish(data?.user || null)
    } catch (err) {
      setError(describeError(err, t('sso_link.link_failed')))
    } finally {
      setSubmitting(false)
    }
  }

  const handleReject = async () => {
    setSubmitting(true)
    setError('')
    try {
      const data = await apiFetch('/auth/oidc/reject-link/', { method: 'POST' })
      await finish(data?.user || null)
    } catch (err) {
      setError(describeError(err, t('sso_link.reject_failed')))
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
        title={<h1>{t('sso_link.title')}</h1>}
        body={(
          <EuiSkeletonText lines={4} isLoading={loading} contentAriaLabel={t('sso_link.title')}>
            <p>
              <Trans
                i18nKey="sso_link.match"
                values={{ email: info?.sso_email || '', name: info?.sso_name ? ` (${info.sso_name})` : '', username: info?.existing_username || '' }}
                components={{ strong: <strong /> }}
              />
            </p>
            <p>{t('sso_link.question')}</p>
            {error && (
              <>
                <EuiSpacer size="m" />
                <EuiCallOut color="danger" iconType="error" size="s" title={error} />
              </>
            )}
          </EuiSkeletonText>
        )}
        actions={[
          <EuiButton key="link" fill isLoading={submitting} isDisabled={loading} data-test-subj="sso-link-confirm" onClick={handleConfirm}>
            {t('sso_link.confirm')}
          </EuiButton>,
          <EuiButtonEmpty key="separate" isDisabled={submitting || loading} data-test-subj="sso-link-separate" onClick={handleReject}>
            {t('sso_link.separate')}
          </EuiButtonEmpty>,
        ]}
      />
    </EuiPageTemplate>
  )
}

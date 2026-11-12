import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { apiFetch, describeError } from '../lib/api'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldPassword,
  EuiForm,
  EuiFormRow,
  EuiPageTemplate,
  EuiSkeletonText,
  EuiSpacer,
} from '@elastic/eui'

// Refusals after which the pending link is gone: only "back to sign-in" is left.
// (account_disabled comes only after the right password: the backend never tells it before)
const FINAL_CODES = new Set(['link_expired', 'too_many_attempts', 'email_in_use', 'no_role', 'account_disabled'])

/**
 * /confirm-oidc-link: the SSO identity has the (verified) email of an existing account. It is
 * linked only with that account's password; the page never learns which account it is
 * (the backend returns neither its username nor its email).
 */
export default function SSOLinkConfirmPage({ onAuthSuccess }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [finished, setFinished] = useState(false)

  const goHome = () => navigate('/', { replace: true })

  useEffect(() => {
    apiFetch('/auth/oidc/pending-link/')
      .then((data) => {
        if (!data?.pending) navigate('/', { replace: true }) // completed, cancelled or expired
        else setLoading(false)
      })
      .catch((err) => {
        // 404: SSO switched off (OILMILL_OIDC_ENABLED) — nothing to confirm here
        if (err?.status === 404) navigate('/', { replace: true })
        else {
          setError(describeError(err, t('sso_link.load_failed')))
          setLoading(false)
        }
      })
  }, [navigate, t])

  const messageFor = (err) => {
    const code = err?.data?.code
    return code ? t(`login.sso_errors.${code}`, { defaultValue: describeError(err, t('sso_link.link_failed')) }) : describeError(err, t('sso_link.link_failed'))
  }

  const handleConfirm = async (event) => {
    event.preventDefault()
    if (submitting) return
    setSubmitting(true)
    setError('')
    try {
      const data = await apiFetch('/auth/oidc/confirm-link/', { method: 'POST', body: { password } })
      await onAuthSuccess?.(data?.user || null)
      goHome()
    } catch (err) {
      setError(messageFor(err))
      setPassword('')
      if (FINAL_CODES.has(err?.data?.code)) setFinished(true)
    } finally {
      setSubmitting(false)
    }
  }

  const handleCancel = async () => {
    setSubmitting(true)
    try {
      await apiFetch('/auth/oidc/reject-link/', { method: 'POST' })
    } catch (err) {
      console.error(err) // the link expires on its own; the login page is shown anyway
    } finally {
      setSubmitting(false)
      goHome()
    }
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
            <p>{t('sso_link.body')}</p>
            {error && (
              <>
                <EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="sso-link-error" />
                <EuiSpacer size="m" />
              </>
            )}
            {finished ? (
              <EuiButton fill data-test-subj="sso-link-back" onClick={goHome}>{t('sso_link.back_to_login')}</EuiButton>
            ) : (
              <EuiForm component="form" onSubmit={handleConfirm}>
                <EuiFormRow label={t('sso_link.password')} fullWidth>
                  <EuiFieldPassword
                    fullWidth
                    type="dual"
                    name="password"
                    autoComplete="current-password"
                    required
                    data-test-subj="sso-link-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </EuiFormRow>
                <EuiSpacer size="m" />
                <EuiButton type="submit" fill fullWidth isLoading={submitting} isDisabled={!password} data-test-subj="sso-link-confirm">
                  {t('sso_link.confirm')}
                </EuiButton>
                <EuiSpacer size="s" />
                <EuiButtonEmpty size="s" isDisabled={submitting} data-test-subj="sso-link-cancel" onClick={handleCancel}>
                  {t('sso_link.cancel')}
                </EuiButtonEmpty>
              </EuiForm>
            )}
          </EuiSkeletonText>
        )}
      />
    </EuiPageTemplate>
  )
}

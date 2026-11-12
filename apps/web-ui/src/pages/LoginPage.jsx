import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { apiUrl, apiFetch, describeError } from '../lib/api'
import {
  EuiPageTemplate,
  EuiForm,
  EuiFormRow,
  EuiFieldText,
  EuiFieldPassword,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiSpacer,
} from '@elastic/eui'

export default function LoginPage({ hasUsers, onAuthSuccess, oidcEnabled = false, oidcAllowLocalLogin = true }) {
  const { t } = useTranslation()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [setupCode, setSetupCode] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  // When SSO is active and local login is disabled, allow users to reveal the form manually.
  const [showLocalForm, setShowLocalForm] = useState(!oidcEnabled || oidcAllowLocalLogin)

  // During first-user bootstrap always show the local form
  const localFormVisible = !hasUsers || showLocalForm

  const handleSubmit = async (event) => {
    event.preventDefault()
    setSubmitting(true)
    setError('')

    const endpoint = hasUsers ? '/auth/login/' : '/auth/bootstrap-first-user/'
    const payload = hasUsers
      ? { username, password }
      : { username, password, first_name: firstName, last_name: lastName, setup_code: setupCode }

    try {
      const data = await apiFetch(endpoint, { method: 'POST', body: payload })
      onAuthSuccess?.(data?.user || null)
    } catch (err) {
      setError(describeError(err, t('login.failed')))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <EuiPageTemplate panelled={false} minHeight="100vh">
      <EuiPageTemplate.EmptyPrompt
        color="plain"
        hasBorder
        iconType="logoElastic"
        title={<h1>{t('login.title')}</h1>}
        body={(
          <>
            <p>
              {!hasUsers ? t('login.first_run') : t('login.prompt')}
            </p>

            {oidcEnabled && (
              <>
                <EuiButton
                  fill
                  fullWidth
                  iconType="user"
                  data-test-subj="login-sso"
                  onClick={() => { window.location.href = apiUrl('/auth/oidc/login/') }}
                >
                  {t('login.sso')}
                </EuiButton>
                <EuiSpacer size="m" />
              </>
            )}

            {localFormVisible ? (
              <EuiForm component="form" onSubmit={handleSubmit}>
                {!hasUsers && (
                  <>
                    {/* printed by the backend at startup: only whoever runs the server can create
                        the first superuser, not the first person reaching the page */}
                    <EuiFormRow label={t('login.setup_code')} helpText={t('login.setup_code_help')} fullWidth>
                      <EuiFieldText
                        fullWidth
                        required
                        name="setup_code"
                        autoComplete="off"
                        data-test-subj="login-setup-code"
                        value={setupCode}
                        onChange={(e) => setSetupCode(e.target.value)}
                        placeholder="XXXX-XXXX-XXXX"
                      />
                    </EuiFormRow>
                    <EuiFormRow label={t('users.first_name')} fullWidth>
                      <EuiFieldText fullWidth data-test-subj="login-first-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                    </EuiFormRow>
                    <EuiFormRow label={t('users.last_name')} fullWidth>
                      <EuiFieldText fullWidth data-test-subj="login-last-name" value={lastName} onChange={(e) => setLastName(e.target.value)} />
                    </EuiFormRow>
                  </>
                )}

                <EuiFormRow label={t('users.username')} fullWidth>
                  <EuiFieldText
                    fullWidth
                    data-test-subj="login-username"
                    name="username"
                    autoComplete="username"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                  />
                </EuiFormRow>

                <EuiFormRow label={hasUsers ? t('users.password') : t('login.password_new')} fullWidth>
                  <EuiFieldPassword
                    fullWidth
                    data-test-subj="login-password"
                    name="password"
                    type="dual"
                    autoComplete={hasUsers ? 'current-password' : 'new-password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </EuiFormRow>

                {error && (
                  <>
                    <EuiSpacer size="s" />
                    <EuiCallOut color="danger" size="s" title={error} />
                  </>
                )}

                <EuiSpacer size="m" />

                <EuiButton type="submit" fill fullWidth isLoading={submitting} data-test-subj="login-submit">
                  {submitting ? t('login.wait') : hasUsers ? t('login.submit') : t('login.create_first')}
                </EuiButton>

                {oidcEnabled && !oidcAllowLocalLogin && (
                  <>
                    <EuiSpacer size="s" />
                    <EuiButtonEmpty size="xs" data-test-subj="login-back-to-sso" onClick={() => setShowLocalForm(false)}>
                      {t('login.back_to_sso')}
                    </EuiButtonEmpty>
                  </>
                )}
              </EuiForm>
            ) : (
              oidcEnabled && !oidcAllowLocalLogin && (
                <EuiButtonEmpty size="xs" data-test-subj="login-local" onClick={() => setShowLocalForm(true)}>
                  {t('login.local')}
                </EuiButtonEmpty>
              )
            )}
          </>
        )}
      />
    </EuiPageTemplate>
  )
}


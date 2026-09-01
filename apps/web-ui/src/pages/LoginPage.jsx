import React, { useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import {
  EuiPage,
  EuiPageBody,
  EuiPageSection,
  EuiPanel,
  EuiTitle,
  EuiText,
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
  const config = getApiConfig()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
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

    const endpoint = hasUsers ? 'auth/login/' : 'auth/bootstrap-first-user/'
    const payload = hasUsers
      ? { username, password }
      : { username, password, first_name: firstName, last_name: lastName }

    try {
      const response = await fetch(`${config.api.base}/${endpoint}`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify(payload),
      })

      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setError(data.detail || 'Operazione non riuscita')
        return
      }

      onAuthSuccess?.(data.user || null)
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <EuiPage paddingSize="none" css={{ minHeight: '100vh', alignItems: 'center', justifyContent: 'center' }}>
      <EuiPageBody component="main" css={{ maxWidth: '30rem', width: '100%' }}>
        <EuiPageSection>
          <EuiPanel paddingSize="l" hasShadow hasBorder>
            <EuiTitle size="m" css={{ textAlign: 'center' }}>
              <h1>OilMill Admin Panel</h1>
            </EuiTitle>

            <EuiSpacer size="m" />

            <EuiText textAlign="center" color="subdued">
              <p>
                {!hasUsers
                  ? 'Primo avvio: crea il primo utente. Diventerà superuser/amministratore.'
                  : 'Accedi con le tue credenziali'}
              </p>
            </EuiText>

            <EuiSpacer size="l" />

            {oidcEnabled && (
              <>
                <EuiButton
                  fill
                  fullWidth
                  onClick={() => { window.location.href = `${config.api.base}/auth/oidc/login/` }}
                >
                  Accedi con SSO / provider esterno
                </EuiButton>
                <EuiSpacer size="m" />
              </>
            )}

            {localFormVisible ? (
              <EuiForm component="form" onSubmit={handleSubmit}>
                {!hasUsers && (
                  <>
                    <EuiFormRow label="Nome">
                      <EuiFieldText value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                    </EuiFormRow>
                    <EuiFormRow label="Cognome">
                      <EuiFieldText value={lastName} onChange={(e) => setLastName(e.target.value)} />
                    </EuiFormRow>
                  </>
                )}

                <EuiFormRow label="Username">
                  <EuiFieldText
                    name="username"
                    autoComplete="username"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                  />
                </EuiFormRow>

                <EuiFormRow label={hasUsers ? 'Password' : 'Password (min 8 caratteri)'}>
                  <EuiFieldPassword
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

                <EuiButton type="submit" fill fullWidth isLoading={submitting}>
                  {submitting ? 'Attendere...' : hasUsers ? 'Accedi' : 'Crea primo utente'}
                </EuiButton>

                {oidcEnabled && !oidcAllowLocalLogin && (
                  <>
                    <EuiSpacer size="s" />
                    <EuiButtonEmpty size="xs" onClick={() => setShowLocalForm(false)}>
                      Torna al login SSO
                    </EuiButtonEmpty>
                  </>
                )}
              </EuiForm>
            ) : (
              oidcEnabled && !oidcAllowLocalLogin && (
                <EuiText textAlign="center">
                  <EuiButtonEmpty size="xs" onClick={() => setShowLocalForm(true)}>
                    Accedi con credenziali locali
                  </EuiButtonEmpty>
                </EuiText>
              )
            )}
          </EuiPanel>
        </EuiPageSection>
      </EuiPageBody>
    </EuiPage>
  )
}


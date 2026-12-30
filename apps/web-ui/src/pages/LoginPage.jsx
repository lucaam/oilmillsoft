import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Anchor, Box, Button, Center, Divider, Paper, PasswordInput, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconKey } from '@tabler/icons-react'
import { apiUrl, apiFetch } from '../lib/api'
import BrandMark from '../components/BrandMark'
import ErrorAlert from '../ui/ErrorAlert'
import patternUrl from '../ui/assets/olive-pattern.svg'

// The backend's SSO callback sends the browser back with ?sso_error=<code> (services/sso.py):
// only the code travels, the text is ours (login.sso_errors.*).
const SSO_ERROR_CODE = /^[a-z_]{1,40}$/

export default function LoginPage({ branding, hasUsers, onAuthSuccess, oidcEnabled = false, oidcAllowLocalLogin = true }) {
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const [ssoError] = useState(() => {
    const code = searchParams.get('sso_error') || ''
    return SSO_ERROR_CODE.test(code) ? code : ''
  })
  // shown once: a reload of the login page must not show it again
  useEffect(() => {
    if (!searchParams.has('sso_error')) return
    const next = new URLSearchParams(searchParams)
    next.delete('sso_error')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [setupCode, setSetupCode] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)
  // with SSO and no local login, the form is still one click away
  const [showLocalForm, setShowLocalForm] = useState(!oidcEnabled || oidcAllowLocalLogin)

  // the first user is always created with the form
  const localFormVisible = !hasUsers || showLocalForm

  const handleSubmit = async (event) => {
    event.preventDefault()
    setSubmitting(true)
    setError(null)

    const endpoint = hasUsers ? '/auth/login/' : '/auth/bootstrap-first-user/'
    const payload = hasUsers
      ? { username, password }
      : { username, password, first_name: firstName, last_name: lastName, setup_code: setupCode }

    try {
      const data = await apiFetch(endpoint, { method: 'POST', body: payload })
      onAuthSuccess?.(data?.user || null)
    } catch (err) {
      setError(err)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Box mih="100vh" style={{ display: 'flex', background: 'var(--app-page)' }}>
      <Box
        visibleFrom="md"
        w="42%"
        p="xl"
        style={{
          background: `var(--app-brand-surface) url("${patternUrl}") center bottom / 120% auto no-repeat`,
          borderRight: '1px solid var(--app-chrome-border)',
        }}
      >
        <BrandMark branding={branding ?? {}} label={branding?.mill_name} />
      </Box>
      <Center style={{ flex: 1 }} p="md">
        <Paper withBorder shadow="sm" radius="lg" p="xl" w="100%" maw={420}>
          <Stack gap="md">
            <Box hiddenFrom="md"><BrandMark branding={branding ?? {}} label={branding?.mill_name} /></Box>
            <div>
              <Title order={1} size="h2">{hasUsers ? t('login.title') : t('login.create_first')}</Title>
              <Text size="sm" c="dimmed" mt={4}>{!hasUsers ? t('login.first_run') : t('login.prompt')}</Text>
            </div>

            {ssoError && (
              <ErrorAlert title={t('login.sso_error_title')} error={t(`login.sso_errors.${ssoError}`, { defaultValue: t('login.sso_errors.unknown') })} data-test-subj="login-sso-error" />
            )}

            {oidcEnabled && (
              <Button fullWidth size="md" variant={localFormVisible ? 'default' : 'filled'} leftSection={<IconKey size={18} />} data-test-subj="login-sso" onClick={() => { window.location.href = apiUrl('/auth/oidc/login/') }}>
                {t('login.sso')}
              </Button>
            )}
            {oidcEnabled && localFormVisible && <Divider />}

            {localFormVisible ? (
              <form onSubmit={handleSubmit}>
                <Stack gap="sm">
                  {!hasUsers && (
                    <>
                      {/* printed by the backend at startup: only whoever runs the server can create the first superuser */}
                      <TextInput
                        label={t('login.setup_code')}
                        description={t('login.setup_code_help')}
                        required
                        name="setup_code"
                        autoComplete="off"
                        data-test-subj="login-setup-code"
                        value={setupCode}
                        onChange={(event) => setSetupCode(event.currentTarget.value)}
                        placeholder="XXXX-XXXX-XXXX"
                      />
                      <TextInput label={t('users.first_name')} data-test-subj="login-first-name" value={firstName} onChange={(event) => setFirstName(event.currentTarget.value)} />
                      <TextInput label={t('users.last_name')} data-test-subj="login-last-name" value={lastName} onChange={(event) => setLastName(event.currentTarget.value)} />
                    </>
                  )}
                  <TextInput
                    label={t('users.username')}
                    data-test-subj="login-username"
                    name="username"
                    autoComplete="username"
                    required
                    value={username}
                    onChange={(event) => setUsername(event.currentTarget.value)}
                  />
                  <PasswordInput
                    label={hasUsers ? t('users.password') : t('login.password_new')}
                    data-test-subj="login-password"
                    name="password"
                    autoComplete={hasUsers ? 'current-password' : 'new-password'}
                    required
                    value={password}
                    onChange={(event) => setPassword(event.currentTarget.value)}
                  />
                  <ErrorAlert error={error} fallback={t('login.failed')} data-test-subj="login-error" />
                  <Button variant="filled" type="submit" fullWidth size="md" mt="xs" loading={submitting} data-test-subj="login-submit">
                    {hasUsers ? t('login.submit') : t('login.create_first')}
                  </Button>
                  {oidcEnabled && !oidcAllowLocalLogin && (
                    <Anchor component="button" type="button" size="sm" data-test-subj="login-back-to-sso" onClick={() => setShowLocalForm(false)}>
                      {t('login.back_to_sso')}
                    </Anchor>
                  )}
                </Stack>
              </form>
            ) : (
              oidcEnabled && !oidcAllowLocalLogin && (
                <Anchor component="button" type="button" size="sm" data-test-subj="login-local" onClick={() => setShowLocalForm(true)}>
                  {t('login.local')}
                </Anchor>
              )
            )}
          </Stack>
        </Paper>
      </Center>
    </Box>
  )
}

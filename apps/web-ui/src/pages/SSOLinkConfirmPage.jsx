import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Box, Button, Center, Paper, PasswordInput, Skeleton, Stack, Text, Title } from '@mantine/core'
import { IconLink } from '@tabler/icons-react'
import { apiFetch, describeError } from '../lib/api'
import { ErrorAlert } from '../ui'

// Refusals after which the pending link is gone: only "back to sign-in" is left.
// (account_disabled comes only after the right password: the backend never tells it before)
const FINAL_CODES = new Set(['link_expired', 'too_many_attempts', 'email_in_use', 'no_role', 'account_disabled'])

// /confirm-oidc-link: the SSO identity has the (verified) email of an existing account. It is
// linked only with that account's password; the page never learns which account it is (the
// backend returns neither its username nor its email).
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
        // 404: SSO switched off (OILMILL_OIDC_ENABLED), nothing to confirm here
        if (err?.status === 404) navigate('/', { replace: true })
        else {
          setError(describeError(err, t('sso_link.load_failed')))
          setLoading(false)
        }
      })
  }, [navigate, t])

  const messageFor = (err) => {
    const code = err?.data?.code
    const fallback = describeError(err, t('sso_link.link_failed'))
    return code ? t(`login.sso_errors.${code}`, { defaultValue: fallback }) : fallback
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
    <Center mih="100vh" p="md" bg="var(--app-page)">
      <Paper withBorder shadow="sm" radius="lg" p="xl" w="100%" maw={460}>
        <Stack gap="md">
          <Box c="brand"><IconLink size={32} aria-hidden /></Box>
          <Title order={1} size="h2">{t('sso_link.title')}</Title>
          {loading ? (
            <Stack gap="xs" aria-label={t('sso_link.title')} aria-busy>
              <Skeleton h={12} />
              <Skeleton h={12} />
              <Skeleton h={12} w="70%" />
            </Stack>
          ) : (
            <>
              <Text size="sm">{t('sso_link.body')}</Text>
              <ErrorAlert error={error} data-test-subj="sso-link-error" />
              {finished ? (
                <Button variant="filled" onClick={goHome} data-test-subj="sso-link-back">{t('sso_link.back_to_login')}</Button>
              ) : (
                <form onSubmit={handleConfirm}>
                  <Stack gap="sm">
                    <PasswordInput
                      label={t('sso_link.password')}
                      name="password"
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(event) => setPassword(event.currentTarget.value)}
                      data-test-subj="sso-link-password"
                    />
                    <Button variant="filled" type="submit" fullWidth loading={submitting} disabled={!password} data-test-subj="sso-link-confirm">
                      {t('sso_link.confirm')}
                    </Button>
                    <Button variant="subtle" disabled={submitting} onClick={handleCancel} data-test-subj="sso-link-cancel">
                      {t('sso_link.cancel')}
                    </Button>
                  </Stack>
                </form>
              )}
            </>
          )}
        </Stack>
      </Paper>
    </Center>
  )
}

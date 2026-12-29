import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Container, Group, Paper, Stack, Text, Title } from '@mantine/core'
import { IconExternalLink, IconLockOpen } from '@tabler/icons-react'
import { ApiError, apiFetch } from '../lib/api'
import { DateField, ErrorAlert } from '../ui'

// The QR is on the public TV, seen by everybody: the full date of birth (not the year alone)
// keeps the full name private.
export default function PublicUnlockPage() {
  const { t } = useTranslation()
  const token = new URLSearchParams(window.location.search).get('t')
  const [birthDate, setBirthDate] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)

  const submit = async (event) => {
    event?.preventDefault()
    setError(null)
    setResult(null)
    if (!token) {
      setError(t('public_unlock.missing_token'))
      return
    }
    if (!birthDate) {
      setError(t('public_unlock.missing_date'))
      return
    }
    setLoading(true)
    try {
      const data = await apiFetch(`/public/links/${encodeURIComponent(token)}/unlock/`, { method: 'POST', body: { birth_date: birthDate } })
      setResult(data?.unlocked_name || t('public_unlock.unlocked'))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('public_unlock.request_error'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Container size={600} py="xl">
      <Paper withBorder p="lg">
        <Stack gap="md">
          <Title order={1} size="h3">{t('public_unlock.title')}</Title>
          <Text c="dimmed">{t('public_unlock.intro')}</Text>
          {!token && (
            <ErrorAlert error={t('public_unlock.invalid_link_title')} data-test-subj="public-unlock-invalid-link">
              {t('public_unlock.invalid_link_body')}
            </ErrorAlert>
          )}
          {token && (
            <form onSubmit={submit} noValidate>
              <Stack gap="md">
                <DateField
                  label={t('public_unlock.birth_date_label')}
                  value={birthDate}
                  onChange={setBirthDate}
                  data-test-subj="public-unlock-birth-date"
                />
                <Group gap="sm">
                  <Button variant="filled" type="submit" leftSection={<IconLockOpen size={16} />} loading={loading} data-test-subj="public-unlock-submit">
                    {t('public_unlock.submit')}
                  </Button>
                  <Button component="a" href="/public_queue" target="_blank" variant="subtle" leftSection={<IconExternalLink size={16} />} data-test-subj="public-unlock-open-queue">
                    {t('public_unlock.open_queue')}
                  </Button>
                </Group>
                <ErrorAlert error={error} data-test-subj="public-unlock-error" />
                {result && (
                  <Paper withBorder p="md" data-test-subj="public-unlock-result">
                    <Text size="xs" c="dimmed">{t('public_unlock.name_label')}</Text>
                    <Text size="xl" fw={700}>{result}</Text>
                  </Paper>
                )}
              </Stack>
            </form>
          )}
        </Stack>
      </Paper>
    </Container>
  )
}

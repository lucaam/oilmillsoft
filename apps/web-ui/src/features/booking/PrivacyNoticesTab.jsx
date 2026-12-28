import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Accordion, Alert, Button, Group, Stack, Text, TextInput, Textarea, Title } from '@mantine/core'
import { IconInfoCircle } from '@tabler/icons-react'
import { formatDateTime } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { ErrorAlert, notify } from '../../ui'
import { errorText, loadNotices, publishNotice } from './bookingApi'

// The privacy information of the booking: the versions published, newest first, and the form of
// a new version. A version is never edited: a booking keeps the one its contact read. The online
// booking opens only once one is published.
export default function PrivacyNoticesTab({ onChanged }) {
  const { t } = useTranslation()
  const [notices, setNotices] = useState([])
  const [title, setTitle] = useState('')
  const [bodyIt, setBodyIt] = useState('')
  const [bodyEn, setBodyEn] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(true)

  const load = useCallback(async () => {
    try {
      const data = await loadNotices()
      if (mounted.current) setNotices(data || [])
    } catch (failure) {
      if (mounted.current) setError(errorText(failure, 'booking.privacy.load_failed'))
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  const publish = async (event) => {
    event?.preventDefault?.()
    if (busy || !title.trim() || !bodyIt.trim()) return
    setBusy(true)
    setError('')
    try {
      const notice = await publishNotice({ title: title.trim(), body_it: bodyIt, body_en: bodyEn })
      notify.success(t('booking.privacy.published', { version: notice.version }), null, { 'data-test-subj': 'bookings-privacy-published' })
      setTitle('')
      setBodyIt('')
      setBodyEn('')
      await load()
      onChanged?.()
    } catch (failure) {
      setError(errorText(failure, 'booking.privacy.publish_failed'))
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  return (
    <Stack gap="lg" data-test-subj="bookings-privacy">
      <Alert color="blue" icon={<IconInfoCircle size={18} />} title={t('booking.privacy.consultant')} data-test-subj="bookings-privacy-consultant" />
      <Stack gap="xs">
        <Title order={3} size="h5">{t('booking.privacy.versions')}</Title>
        {notices.length === 0 && <Text size="sm" c="dimmed" data-test-subj="bookings-privacy-none">{t('booking.privacy.none')}</Text>}
        {notices.length > 0 && (
          <Accordion variant="separated" defaultValue={String(notices[0].id)}>
            {notices.map((notice) => (
              <Accordion.Item key={notice.id} value={String(notice.id)} data-test-subj={`bookings-privacy-version-${notice.version}`}>
                <Accordion.Control>{t('booking.privacy.version', { version: notice.version, title: notice.title, when: formatDateTime(notice.published_at) })}</Accordion.Control>
                <Accordion.Panel>
                  <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{notice.body_it}</Text>
                  {notice.body_en && <Text size="sm" c="dimmed" mt="sm" style={{ whiteSpace: 'pre-wrap' }}>{notice.body_en}</Text>}
                </Accordion.Panel>
              </Accordion.Item>
            ))}
          </Accordion>
        )}
      </Stack>
      <form onSubmit={publish} noValidate>
        <Stack gap="sm">
          <Title order={3} size="h5">{t('booking.privacy.new')}</Title>
          <TextInput label={t('booking.privacy.title')} maxLength={150} value={title} onChange={(event) => setTitle(event.currentTarget.value)} data-test-subj="bookings-privacy-title" />
          <Textarea label={t('booking.privacy.body_it')} rows={8} value={bodyIt} onChange={(event) => setBodyIt(event.currentTarget.value)} data-test-subj="bookings-privacy-body-it" />
          <Textarea label={t('booking.privacy.body_en')} description={t('booking.privacy.body_en_help')} rows={6} value={bodyEn} onChange={(event) => setBodyEn(event.currentTarget.value)} data-test-subj="bookings-privacy-body-en" />
          <ErrorAlert error={error} data-test-subj="bookings-privacy-error" />
          <Group>
            <OnlineOnly>
              <Button type="submit" loading={busy} disabled={!title.trim() || !bodyIt.trim()} data-test-subj="bookings-privacy-publish">
                {t('booking.privacy.publish')}
              </Button>
            </OnlineOnly>
          </Group>
        </Stack>
      </form>
    </Stack>
  )
}

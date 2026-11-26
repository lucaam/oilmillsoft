import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiAccordion,
  EuiButton,
  EuiCallOut,
  EuiFieldText,
  EuiForm,
  EuiFormRow,
  EuiPanel,
  EuiSpacer,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { formatDateTime } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { errorText, loadNotices, publishNotice } from './bookingApi'

// The privacy information of the booking (WH-B §3.2 point 2; booking.manage, the office): the
// versions published, newest first, and the form of a new version (title, Italian text, English
// text). A version is never edited: a booking keeps the one its contact read. The texts are the
// owner's, with the privacy consultant (none is seeded); the online booking opens only once one is
// published. Subjects `bookings-privacy-*`.
export default function PrivacyNoticesTab({ onChanged }) {
  const { t } = useTranslation()
  const [notices, setNotices] = useState([])
  const [title, setTitle] = useState('')
  const [bodyIt, setBodyIt] = useState('')
  const [bodyEn, setBodyEn] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [published, setPublished] = useState(null)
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
    setPublished(null)
    try {
      const notice = await publishNotice({ title: title.trim(), body_it: bodyIt, body_en: bodyEn })
      setPublished(notice)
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
    <div data-test-subj="bookings-privacy">
      <EuiCallOut size="s" iconType="iInCircle" title={t('booking.privacy.consultant')} data-test-subj="bookings-privacy-consultant" />
      <EuiSpacer size="m" />
      <EuiTitle size="xs"><h3>{t('booking.privacy.versions')}</h3></EuiTitle>
      <EuiSpacer size="s" />
      {notices.length === 0 && <EuiText size="s" color="subdued" data-test-subj="bookings-privacy-none"><p>{t('booking.privacy.none')}</p></EuiText>}
      {notices.map((notice, index) => (
        <div key={notice.id}>
          <EuiAccordion id={`bookings-privacy-${notice.id}`} initialIsOpen={index === 0} data-test-subj={`bookings-privacy-version-${notice.version}`}
            buttonContent={t('booking.privacy.version', { version: notice.version, title: notice.title, when: formatDateTime(notice.published_at) })}>
            <EuiPanel paddingSize="s" color="subdued">
              <EuiText size="s"><p style={{ whiteSpace: 'pre-wrap' }}>{notice.body_it}</p></EuiText>
              {notice.body_en && <><EuiSpacer size="s" /><EuiText size="s" color="subdued"><p style={{ whiteSpace: 'pre-wrap' }}>{notice.body_en}</p></EuiText></>}
            </EuiPanel>
          </EuiAccordion>
          <EuiSpacer size="s" />
        </div>
      ))}
      <EuiSpacer size="l" />
      <EuiTitle size="xs"><h3>{t('booking.privacy.new')}</h3></EuiTitle>
      <EuiSpacer size="s" />
      <EuiForm component="form" onSubmit={publish}>
        <EuiFormRow label={t('booking.privacy.title')} fullWidth>
          <EuiFieldText fullWidth maxLength={150} value={title} onChange={(event) => setTitle(event.target.value)} data-test-subj="bookings-privacy-title" />
        </EuiFormRow>
        <EuiFormRow label={t('booking.privacy.body_it')} fullWidth>
          <EuiTextArea fullWidth rows={8} value={bodyIt} onChange={(event) => setBodyIt(event.target.value)} data-test-subj="bookings-privacy-body-it" />
        </EuiFormRow>
        <EuiFormRow label={t('booking.privacy.body_en')} helpText={t('booking.privacy.body_en_help')} fullWidth>
          <EuiTextArea fullWidth rows={6} value={bodyEn} onChange={(event) => setBodyEn(event.target.value)} data-test-subj="bookings-privacy-body-en" />
        </EuiFormRow>
        {published && <><EuiCallOut size="s" color="success" iconType="check" title={t('booking.privacy.published', { version: published.version })} data-test-subj="bookings-privacy-published" /><EuiSpacer size="s" /></>}
        {error && <><EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="bookings-privacy-error" /><EuiSpacer size="s" /></>}
        <OnlineOnly>
          <EuiButton type="submit" fill isLoading={busy} isDisabled={!title.trim() || !bodyIt.trim()} data-test-subj="bookings-privacy-publish">
            {t('booking.privacy.publish')}
          </EuiButton>
        </OnlineOnly>
      </EuiForm>
    </div>
  )
}

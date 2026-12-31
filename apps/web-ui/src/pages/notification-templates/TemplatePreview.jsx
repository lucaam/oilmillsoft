import { Paper, Skeleton, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { ErrorAlert, Notice } from '../../ui'
import { SMS_WARNING_LENGTH } from '../../features/notifications/noticeText'
import classes from './TemplatePreview.module.css'

// The sample link of a preview: its host is the server's fallback base (no API names the public address), which
// may be a development one, so the preview shows a placeholder that cannot pass for a real address.
const SAMPLE_LINK = /\bhttps?:\/\/[^\s/]+(\/public\/weighing\?t=esempio)/g
const sampleLinkShown = (text, host) => String(text ?? '').replace(SAMPLE_LINK, (_link, path) => `https://${host}${path}`)
const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const escapeHtml = (text) => text.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char])

// A template as the customer gets it: an email's subject and its HTML in a frame without scripts,
// forms or windows of its own (sandbox=""), an SMS's text in a bubble with its length.
// `state`: { status: 'loading' }, { status: 'error', error } (an ApiError or a text) or
// { status: 'ok', data: { subject, body, html } }; `sample` says the values are made up.
// The root is notice-preview, with data-state.
export default function TemplatePreview({ state, channel, sample, onRetry }) {
  const { t } = useTranslation()
  if (!state) return null
  if (state.status === 'loading') {
    return (
      <Stack gap="xs" data-test-subj="notice-preview" data-state="loading" aria-busy="true">
        <Skeleton height={20} width="60%" />
        <Skeleton height={channel === 'email' ? 320 : 96} />
      </Stack>
    )
  }
  if (state.status === 'error') {
    return <ErrorAlert title={t('notices.preview_error')} error={state.error} fallback={t('notices.preview_failed')} onRetry={onRetry} data-test-subj="notice-preview" data-state="error" />
  }
  const { data } = state
  const host = t('notices.preview_public_host')
  return (
    <Stack gap="xs" data-test-subj="notice-preview" data-state="ok">
      {sample && <Text size="xs" c="dimmed" data-test-subj="notice-preview-sample">{t('notices.preview_sample_note')}</Text>}
      {channel === 'email' ? (
        <>
          <Text size="sm" fw={600} data-test-subj="notice-preview-subject">{t('notices.preview_subject', { subject: data.subject })}</Text>
          <iframe
            sandbox=""
            srcDoc={sampleLinkShown(data.html, escapeHtml(host))}
            title={t('notices.preview_email_title')}
            className={classes.frame}
            data-test-subj="notice-preview-html"
          />
        </>
      ) : (
        <>
          <Paper radius="lg" p="sm" maw="85%" bg="var(--mantine-color-gray-light)" data-test-subj="notice-preview-bubble">
            <Text size="sm" className={classes.message} data-test-subj="notice-preview-body">{sampleLinkShown(data.body, host)}</Text>
          </Paper>
          <Text size="xs" c="dimmed" data-test-subj="notice-preview-length">
            {t('notices.sms_length', { count: data.body.length, max: SMS_WARNING_LENGTH })}
          </Text>
        </>
      )}
    </Stack>
  )
}

// What a template's preview warns about: a portal link without the public address, an SMS that
// leaves as several messages.
export function PreviewNotices({ warnings, smsLong }) {
  const { t } = useTranslation()
  return (
    <>
      {warnings.some((item) => item.code === 'public_base_url_missing') && (
        <Notice tone="warning" title={t('notices.public_base_url_missing')} data-test-subj="notice-base-url-missing" />
      )}
      {smsLong && <Notice tone="warning" title={t('notices.sms_too_long', { max: SMS_WARNING_LENGTH })} data-test-subj="notice-sms-long" />}
    </>
  )
}

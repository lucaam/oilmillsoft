import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiFormRow,
  EuiPageTemplate,
  EuiSelect,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { apiFetch, describeError } from '../lib/api'
import { formatDateTime } from '../lib/format'
import { useNotificationContext } from '../notifications/NotificationProvider'
import { SMS_WARNING_LENGTH, insertPlaceholder, placeholdersFor } from '../features/notifications/noticeText'

// The "oil ready" message templates (docs/specs/fase-2-funzioni-competitor.md F8), ADMINS only
// (route notification_templates): one row per event, channel and language; the flyout edits the
// subject (email), the text with the placeholder badges and the "active" switch, and previews
// the draft on a real completed partita (or on sample values). The server refuses a
// placeholder that is not allowed (400 invalid_placeholder) and warns about a long SMS or a
// channel not configured in Administration.
export default function NotificationTemplatesPage() {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [templates, setTemplates] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setTemplates(await apiFetch('/notification-templates/'))
      setError('')
    } catch (err) {
      setError(describeError(err, t('notices.templates_load_failed')))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => { load() }, [load])

  const columns = [
    { field: 'event', name: t('notices.column_event'), render: (event) => t(`notices.event.${event}`, { defaultValue: event }) },
    { field: 'channel', name: t('notices.column_channel'), render: (channel) => t(`notices.channel.${channel}`) },
    { field: 'language', name: t('notices.column_language'), render: (language) => t(`notices.language_${language}`, { defaultValue: language }) },
    {
      field: 'body',
      name: t('notices.column_text'),
      truncateText: true,
      render: (body, item) => <EuiText size="s"><span>{item.subject ? `${item.subject} · ` : ''}{body}</span></EuiText>,
    },
    {
      field: 'is_active',
      name: t('notices.column_active'),
      width: '110px',
      render: (active) => <EuiBadge color={active ? 'success' : 'default'}>{active ? t('notices.active') : t('notices.inactive')}</EuiBadge>,
    },
    { field: 'updated_at', name: t('notices.column_updated'), width: '160px', render: (value) => (value ? formatDateTime(value) : '') },
    {
      name: '',
      width: '110px',
      render: (item) => (
        <EuiButtonEmpty size="s" iconType="pencil" onClick={() => setEditing(item)} data-test-subj={`notice-template-edit-${item.event}-${item.channel}-${item.language}`}>
          {t('notices.edit')}
        </EuiButtonEmpty>
      ),
    },
  ]

  return (
    <>
      <EuiPageTemplate.Header pageTitle={t('nav.notification_templates')} description={t('notices.templates_description')} />
      <EuiPageTemplate.Section>
        {error && (
          <>
            <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="notice-templates-error" />
            <EuiSpacer />
          </>
        )}
        <EuiBasicTable
          items={templates}
          columns={columns}
          loading={loading}
          tableCaption={t('nav.notification_templates')}
          rowProps={(item) => ({ 'data-test-subj': `notice-template-row-${item.event}-${item.channel}-${item.language}` })}
          noItemsMessage={loading ? t('notices.loading') : t('notices.no_templates')}
          data-test-subj="notice-templates-table"
        />
      </EuiPageTemplate.Section>
      {editing && (
        <TemplateFlyout
          template={editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setTemplates((items) => items.map((item) => (item.id === saved.id ? saved : item)))
            setEditing(null)
            addToast({ title: t('notices.template_saved'), color: 'success' })
          }}
        />
      )}
    </>
  )
}

function TemplateFlyout({ template, onClose, onSaved }) {
  const { t } = useTranslation()
  const [subject, setSubject] = useState(template.subject || '')
  const [body, setBody] = useState(template.body || '')
  const [active, setActive] = useState(Boolean(template.is_active))
  const [tickets, setTickets] = useState([])
  const [ticketId, setTicketId] = useState('')
  const [preview, setPreview] = useState(null) // { subject, body, warnings } | { error }
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const bodyRef = useRef(null)
  const selection = useRef({ start: (template.body || '').length, end: (template.body || '').length })
  const isEmail = template.channel === 'email'

  useEffect(() => {
    let cancelled = false
    apiFetch('/queue-tickets/?status=completed&page_size=50')
      .then((data) => { if (!cancelled) setTickets(data?.results ?? data ?? []) })
      .catch(() => { if (!cancelled) setTickets([]) })
    return () => { cancelled = true }
  }, [])

  const rememberSelection = (event) => {
    selection.current = { start: event.target.selectionStart, end: event.target.selectionEnd }
  }

  const insert = (name) => {
    const { text, cursor } = insertPlaceholder(body, name, selection.current.start, selection.current.end)
    setBody(text)
    selection.current = { start: cursor, end: cursor }
    requestAnimationFrame(() => {
      const element = bodyRef.current
      if (element) {
        element.focus()
        element.setSelectionRange(cursor, cursor)
      }
    })
  }

  const runPreview = async () => {
    try {
      const data = await apiFetch(`/notification-templates/${template.id}/preview/`, {
        method: 'POST',
        body: { subject, body, ...(ticketId ? { ticket_id: Number(ticketId) } : {}) },
      })
      setPreview(data)
    } catch (err) {
      setPreview({ error: describeError(err, t('notices.preview_failed')) })
    }
  }

  const save = async () => {
    setSaving(true)
    setSaveError('')
    try {
      const saved = await apiFetch(`/notification-templates/${template.id}/`, {
        method: 'PATCH',
        body: { subject, body, is_active: active },
      })
      onSaved(saved)
    } catch (err) {
      setSaveError(describeError(err, t('notices.template_save_failed')))
    } finally {
      setSaving(false)
    }
  }

  const warnings = preview?.warnings ?? template.warnings ?? []
  const channelDisabled = warnings.some((item) => item.code === 'channel_disabled')
  const smsLong = template.channel === 'sms' && (preview?.body ?? body).length > SMS_WARNING_LENGTH
  const ticketOptions = [
    { value: '', text: t('notices.preview_sample') },
    ...tickets.map((ticket) => ({
      value: String(ticket.id),
      text: t('notices.preview_ticket', { number: ticket.queue_number, customer: ticket.customer?.customer_number ?? '' }),
    })),
  ]

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="notice-template-title" data-test-subj="notice-template-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s">
          <h2 id="notice-template-title">
            {t(`notices.event.${template.event}`, { defaultValue: template.event })} · {t(`notices.channel.${template.channel}`)} · {t(`notices.language_${template.language}`, { defaultValue: template.language })}
          </h2>
        </EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {channelDisabled && (
          <>
            <EuiCallOut size="s" color="warning" iconType="warning" title={t('notices.channel_not_configured')} data-test-subj="notice-channel-disabled" />
            <EuiSpacer size="m" />
          </>
        )}
        {isEmail && (
          <EuiFormRow label={t('notices.subject')} fullWidth>
            <EuiFieldText value={subject} onChange={(event) => setSubject(event.target.value)} fullWidth data-test-subj="notice-template-subject" />
          </EuiFormRow>
        )}
        <EuiFormRow
          label={t('notices.body')}
          fullWidth
          helpText={template.channel === 'sms' ? t('notices.sms_length', { count: body.length, max: SMS_WARNING_LENGTH }) : undefined}
        >
          <EuiTextArea
            inputRef={bodyRef}
            value={body}
            onChange={(event) => { setBody(event.target.value); rememberSelection(event) }}
            onSelect={rememberSelection}
            onKeyUp={rememberSelection}
            onClick={rememberSelection}
            rows={8}
            fullWidth
            data-test-subj="notice-template-body"
          />
        </EuiFormRow>
        <EuiFormRow label={t('notices.placeholders')} fullWidth helpText={t('notices.placeholders_help')}>
          <EuiFlexGroup gutterSize="xs" wrap responsive={false}>
            {placeholdersFor(template.event).map((name) => (
              <EuiFlexItem grow={false} key={name}>
                <EuiBadge
                  color="hollow"
                  onClick={() => insert(name)}
                  onClickAriaLabel={t('notices.insert_placeholder', { name })}
                  data-test-subj={`notice-placeholder-${name}`}
                >
                  {`{${name}}`}
                </EuiBadge>
              </EuiFlexItem>
            ))}
          </EuiFlexGroup>
        </EuiFormRow>
        <EuiFormRow fullWidth>
          <EuiSwitch label={t('notices.active')} checked={active} onChange={(event) => setActive(event.target.checked)} data-test-subj="notice-template-active" />
        </EuiFormRow>
        <EuiSpacer size="m" />
        <EuiFlexGroup gutterSize="s" alignItems="flexEnd" responsive={false} wrap>
          <EuiFlexItem>
            <EuiFormRow label={t('notices.preview_on')} fullWidth>
              <EuiSelect options={ticketOptions} value={ticketId} onChange={(event) => setTicketId(event.target.value)} fullWidth data-test-subj="notice-preview-ticket" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiButton iconType="eye" onClick={runPreview} data-test-subj="notice-preview-run">{t('notices.preview')}</EuiButton>
          </EuiFlexItem>
        </EuiFlexGroup>
        {preview && (
          <>
            <EuiSpacer size="m" />
            {preview.error ? (
              <EuiCallOut color="danger" iconType="error" title={t('notices.preview_error')} data-test-subj="notice-preview" data-state="error">
                <p>{preview.error}</p>
              </EuiCallOut>
            ) : (
              <EuiCallOut color="primary" iconType="eye" title={preview.subject || t('notices.preview')} data-test-subj="notice-preview" data-state="ok">
                <EuiText size="s"><p style={{ whiteSpace: 'pre-wrap' }} data-test-subj="notice-preview-body">{preview.body}</p></EuiText>
              </EuiCallOut>
            )}
          </>
        )}
        {warnings.some((item) => item.code === 'public_base_url_missing') && (
          <>
            <EuiSpacer size="s" />
            <EuiCallOut size="s" color="warning" iconType="link" title={t('notices.public_base_url_missing')} data-test-subj="notice-base-url-missing" />
          </>
        )}
        {smsLong && (
          <>
            <EuiSpacer size="s" />
            <EuiCallOut size="s" color="warning" iconType="warning" title={t('notices.sms_too_long', { max: SMS_WARNING_LENGTH })} data-test-subj="notice-sms-long" />
          </>
        )}
        {saveError && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut color="danger" iconType="error" title={saveError} data-test-subj="notice-template-error" />
          </>
        )}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} data-test-subj="notice-template-cancel">{t('notices.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiButton fill onClick={save} isLoading={saving} data-test-subj="notice-template-save">{t('notices.save')}</EuiButton>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge, Box, Button, Checkbox, Group, Input, NativeSelect, Text, TextInput, Textarea } from '@mantine/core'
import { IconEye, IconPencil, IconPlus } from '@tabler/icons-react'
import { can } from '../capabilities'
import { apiFetch, describeError } from '../lib/api'
import { formatDateTime } from '../lib/format'
import { DataTable, ErrorAlert, FormDrawer, Notice, Page, StatusBadge, notify } from '../ui'
import { CHANNELS, LANGUAGES, PLACEHOLDERS_BY_EVENT, SMS_WARNING_LENGTH, insertPlaceholder, placeholdersFor } from '../features/notifications/noticeText'
import PreviewDrawer from './notification-templates/PreviewDrawer'
import TemplatePreview, { PreviewNotices } from './notification-templates/TemplatePreview'

const keyOf = (template) => `${template.event}-${template.channel}-${template.language}`
const EVENTS = Object.keys(PLACEHOLDERS_BY_EVENT)

// The templates in the order of the events (oil ready first), then channel and language: the
// table pages them, and the ones used every day come first.
const rank = (template) => [EVENTS.indexOf(template.event), CHANNELS.indexOf(template.channel), LANGUAGES.indexOf(template.language)]
  .map((index) => (index < 0 ? 99 : index))
function byKind(a, b) {
  const [x, y] = [rank(a), rank(b)]
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

// The event, channel and language combinations without a template yet, in the lists' order.
function missingTemplates(templates) {
  const existing = new Set(templates.map(keyOf))
  return EVENTS.flatMap((event) => CHANNELS.flatMap((channel) => LANGUAGES.map((language) => ({ event, channel, language }))))
    .filter((template) => !existing.has(keyOf(template)))
}

// The message templates of the customer notices, ADMINS only: one row per event, channel and
// language (a card on the phone titled by all three), and a new one for a combination that has
// none, with why not when every combination has one. A row's preview shows the saved
// template on sample values, an email as the HTML that leaves. The drawer edits the subject
// (email), the text with the placeholder badges and the "active" choice, and previews a saved
// template's draft on a real completed partita (or on sample values). The server refuses a
// placeholder that is not allowed (400 invalid_placeholder) and warns about a long SMS or a
// channel not configured in Administration.
export default function NotificationTemplatesPage({ user }) {
  const { t } = useTranslation()
  const [templates, setTemplates] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null)
  const [previewing, setPreviewing] = useState(null)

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

  const missing = missingTemplates(templates)
  const ordered = useMemo(() => [...templates].sort(byKind), [templates])
  const canCreate = can(user, 'notice_templates.write')
  const allExist = !loading && !error && missing.length === 0
  const reasonId = useId()
  const titleOf = (template) => [
    t(`notices.event.${template.event}`, { defaultValue: template.event }),
    t(`notices.channel.${template.channel}`),
    t(`notices.language_${template.language}`, { defaultValue: template.language }),
  ].join(' · ')

  const rowActions = useMemo(() => [{
    name: t('notices.edit'),
    icon: IconPencil,
    isPrimary: true,
    onClick: (item) => setEditing(item),
    'data-test-subj': (item) => `notice-template-edit-${keyOf(item)}`,
  }], [t])

  const columns = [
    { id: 'template', name: t('notices.column_template'), hideable: false, mobileOptions: { only: true, enlarge: true }, render: titleOf },
    { field: 'event', name: t('notices.column_event'), mobileOptions: { show: false }, render: (event) => t(`notices.event.${event}`, { defaultValue: event }) },
    { field: 'channel', name: t('notices.column_channel'), mobileOptions: { show: false }, render: (channel) => t(`notices.channel.${channel}`) },
    { field: 'language', name: t('notices.column_language'), mobileOptions: { show: false }, render: (language) => t(`notices.language_${language}`, { defaultValue: language }) },
    {
      field: 'body',
      name: t('notices.column_text'),
      render: (body, item) => <Text size="sm" lineClamp={2}>{item.subject ? `${item.subject} · ` : ''}{body}</Text>,
    },
    {
      field: 'is_active',
      name: t('notices.column_active'),
      render: (active) => <StatusBadge tone={active ? 'success' : 'neutral'}>{active ? t('notices.active') : t('notices.inactive')}</StatusBadge>,
    },
    { field: 'updated_at', name: t('notices.column_updated'), render: (value) => (value ? formatDateTime(value) : '') },
  ]

  return (
    <Page
      title={t('nav.notification_templates')}
      description={t('notices.templates_description')}
      help="notification_templates"
      actions={canCreate && (
        <>
          {allExist && <Text size="sm" c="dimmed" id={reasonId} data-test-subj="notice-template-new-reason">{t('notices.template_new_all_exist')}</Text>}
          <Button
            variant="filled"
            leftSection={<IconPlus size={16} />}
            disabled={loading || Boolean(error) || missing.length === 0}
            aria-describedby={allExist ? reasonId : undefined}
            onClick={() => setEditing({ ...missing[0], subject: '', body: '', is_active: true, warnings: [] })}
            data-test-subj="notice-template-new"
          >
            {t('notices.template_new')}
          </Button>
        </>
      )}
    >
      <ErrorAlert error={error} onRetry={load} data-test-subj="notice-templates-error" />
      {/* a failed first read is that error, never "no templates" */}
      {!(error && templates.length === 0) && (
        <Box data-test-subj="notice-templates-table">
          <DataTable
            items={ordered}
            columns={columns}
            loading={loading}
            searchable={false}
            caption={t('nav.notification_templates')}
            rowProps={(item) => ({ 'data-test-subj': `notice-template-row-${keyOf(item)}` })}
            primaryAction={(item) => ({
              name: t('notices.preview'),
              icon: IconEye,
              onClick: () => setPreviewing(item),
              'data-test-subj': `notice-template-preview-${keyOf(item)}`,
            })}
            actions={rowActions}
            noItemsMessage={t('notices.no_templates')}
          />
        </Box>
      )}
      {previewing && (
        <PreviewDrawer
          template={previewing}
          title={titleOf(previewing)}
          onClose={() => setPreviewing(null)}
          onEdit={(item) => {
            setPreviewing(null)
            setEditing(item)
          }}
        />
      )}
      {editing && (
        <TemplateDrawer
          template={editing}
          missing={missing}
          titleOf={titleOf}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setTemplates((items) => (items.some((item) => item.id === saved.id)
              ? items.map((item) => (item.id === saved.id ? saved : item))
              : [...items, saved]))
            setEditing(null)
            notify.success(t('notices.template_saved'))
          }}
        />
      )}
    </Page>
  )
}

function TemplateDrawer({ template: given, missing, titleOf, onClose, onSaved }) {
  const { t } = useTranslation()
  const creating = !given.id
  // a new template's event, channel and language, among those without one
  const [key, setKey] = useState(keyOf(given))
  const template = creating ? { ...given, ...missing.find((item) => keyOf(item) === key) } : given
  const [subject, setSubject] = useState(given.subject || '')
  const [body, setBody] = useState(given.body || '')
  const [active, setActive] = useState(Boolean(given.is_active))
  const [tickets, setTickets] = useState([])
  const [ticketsError, setTicketsError] = useState(null)
  const [ticketsAttempt, setTicketsAttempt] = useState(0)
  const [ticketId, setTicketId] = useState('')
  const [preview, setPreview] = useState(null) // TemplatePreview's state, and whether it ran on the sample values
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const bodyRef = useRef(null)
  const selection = useRef({ start: (given.body || '').length, end: (given.body || '').length })
  const isEmail = template.channel === 'email'

  useEffect(() => {
    if (creating) return undefined
    let cancelled = false
    setTicketsError(null)
    apiFetch('/queue-tickets/?status=completed&page_size=50')
      .then((data) => { if (!cancelled) setTickets(data?.results ?? data ?? []) })
      // without the partite the preview still runs on the sample values, and says why
      .catch((err) => {
        if (cancelled) return
        setTickets([])
        setTicketsError(describeError(err, t('notices.preview_tickets_failed')))
      })
    return () => { cancelled = true }
  }, [creating, ticketsAttempt, t])

  const rememberSelection = (event) => {
    selection.current = { start: event.currentTarget.selectionStart, end: event.currentTarget.selectionEnd }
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
    // a booking's message has no partita: the server previews it on the sample values
    const sample = !ticketId || template.event.startsWith('booking_')
    setPreview({ status: 'loading', sample })
    try {
      const data = await apiFetch(`/notification-templates/${template.id}/preview/`, {
        method: 'POST',
        body: { subject, body, ...(ticketId ? { ticket_id: Number(ticketId) } : {}) },
      })
      setPreview({ status: 'ok', data, sample })
    } catch (err) {
      setPreview({ status: 'error', error: err, sample })
    }
  }

  const save = async () => {
    setSaving(true)
    setSaveError('')
    try {
      const saved = creating
        ? await apiFetch('/notification-templates/', {
          method: 'POST',
          body: { event: template.event, channel: template.channel, language: template.language, subject: isEmail ? subject : '', body, is_active: active },
        })
        : await apiFetch(`/notification-templates/${template.id}/`, {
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

  const previewed = preview?.status === 'ok' ? preview.data : null
  const warnings = previewed?.warnings ?? template.warnings ?? []
  const channelDisabled = warnings.some((item) => item.code === 'channel_disabled')
  const smsLong = template.channel === 'sms' && (previewed?.body ?? body).length > SMS_WARNING_LENGTH
  const ticketOptions = [
    { value: '', label: t('notices.preview_sample') },
    ...tickets.map((ticket) => ({
      value: String(ticket.id),
      label: t('notices.preview_ticket', { number: ticket.queue_number, customer: ticket.customer?.customer_number ?? '' }),
    })),
  ]
  return (
    <FormDrawer
      title={creating ? t('notices.template_new') : titleOf(template)}
      onClose={onClose}
      busy={saving}
      data-test-subj="notice-template-flyout"
      footer={(
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} disabled={saving} data-test-subj="notice-template-cancel">{t('notices.cancel')}</Button>
          <Button variant="filled" onClick={save} loading={saving} data-test-subj="notice-template-save">{t('notices.save')}</Button>
        </Group>
      )}
    >
      {channelDisabled && <Notice tone="warning" title={t('notices.channel_not_configured')} data-test-subj="notice-channel-disabled" />}
      {creating && (
        <NativeSelect
          label={t('notices.template_kind')}
          required
          data={missing.map((item) => ({ value: keyOf(item), label: titleOf(item) }))}
          value={key}
          onChange={(event) => setKey(event.currentTarget.value)}
          data-test-subj="notice-template-new-key"
        />
      )}
      {isEmail && (
        <TextInput label={t('notices.subject')} value={subject} onChange={(event) => setSubject(event.currentTarget.value)} data-test-subj="notice-template-subject" />
      )}
      <Textarea
        ref={bodyRef}
        label={t('notices.body')}
        description={template.channel === 'sms' ? t('notices.sms_length', { count: body.length, max: SMS_WARNING_LENGTH }) : undefined}
        inputWrapperOrder={['label', 'input', 'description']}
        value={body}
        onChange={(event) => { setBody(event.currentTarget.value); rememberSelection(event) }}
        onSelect={rememberSelection}
        onKeyUp={rememberSelection}
        onClick={rememberSelection}
        autosize
        minRows={6}
        data-test-subj="notice-template-body"
      />
      <Input.Wrapper label={t('notices.placeholders')} description={t('notices.placeholders_help')} inputWrapperOrder={['label', 'input', 'description']}>
        <Group gap={6} my={4}>
          {placeholdersFor(template.event).map((name) => (
            <Badge
              key={name}
              component="button"
              type="button"
              variant="outline"
              color="gray"
              tt="none"
              onClick={() => insert(name)}
              aria-label={t('notices.insert_placeholder', { name })}
              data-test-subj={`notice-placeholder-${name}`}
            >
              {`{${name}}`}
            </Badge>
          ))}
        </Group>
      </Input.Wrapper>
      <Checkbox label={t('notices.active')} checked={active} onChange={(event) => setActive(event.currentTarget.checked)} data-test-subj="notice-template-active" />
      {!creating && (
        <Group gap="sm" align="flex-end" wrap="nowrap">
          <NativeSelect
            label={t('notices.preview_on')}
            data={ticketOptions}
            value={ticketId}
            onChange={(event) => setTicketId(event.currentTarget.value)}
            flex={1}
            data-test-subj="notice-preview-ticket"
          />
          <Button variant="default" leftSection={<IconEye size={16} />} onClick={runPreview} loading={preview?.status === 'loading'} data-test-subj="notice-preview-run">
            {t('notices.preview')}
          </Button>
        </Group>
      )}
      {!creating && (
        <ErrorAlert
          error={ticketsError}
          onRetry={() => setTicketsAttempt((attempt) => attempt + 1)}
          data-test-subj="notice-preview-tickets-error"
        />
      )}
      <TemplatePreview state={preview} channel={template.channel} sample={preview?.sample} onRetry={runPreview} />
      <PreviewNotices warnings={warnings} smsLong={smsLong} />
      <ErrorAlert error={saveError} data-test-subj="notice-template-error" />
    </FormDrawer>
  )
}

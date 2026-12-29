import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Checkbox, Group, NativeSelect, Paper, Stack, Text, Title } from '@mantine/core'
import { apiFetch } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import undoStore, { withUndo } from '../../lib/undoStore'
import { can } from '../../capabilities'
import { notify } from '../../ui'
import { LANGUAGES } from './noticeText'
import RemindersOptOutPanel from './RemindersOptOutPanel'

const FIELDS = ['consent_email', 'consent_sms', 'preferred_language']
const fromCustomer = (customer) => ({
  consent_email: Boolean(customer?.consent_email),
  consent_sms: Boolean(customer?.consent_sms),
  preferred_language: customer?.preferred_language || 'it',
})

// The customer's consent to the notices and their language, in the edit drawer of an existing
// customer, after the form; then the objection to the payment reminders. Consent starts off for
// every customer. Its own save (a plain button: it must not submit the customer form) goes to
// PUT /customers/{id}/notification-consent/, which audits it; the undo (the previous values) is
// registered after the ok. Contract: { customer, user, onChanged }.
export default function ConsentPanel({ customer, user, onChanged }) {
  if (!customer?.id) return null
  return (
    <>
      {can(user, 'customers.manage') && <Consent customer={customer} onChanged={onChanged} />}
      <RemindersOptOutPanel customer={customer} user={user} onChanged={onChanged} />
    </>
  )
}

function Consent({ customer, onChanged }) {
  const { t } = useTranslation()
  const [saved, setSaved] = useState(() => ({ ...fromCustomer(customer), consent_updated_at: customer.consent_updated_at ?? null }))
  const [form, setForm] = useState(() => fromCustomer(customer))
  const [saving, setSaving] = useState(false)

  // the list reloaded with newer values (another office, an undo): follow them, keeping what
  // is being edited
  const savedRef = useRef(saved)
  savedRef.current = saved
  const incomingKey = `${customer.id}:${customer.consent_email}:${customer.consent_sms}:${customer.preferred_language}:${customer.consent_updated_at ?? ''}`
  useEffect(() => {
    const next = fromCustomer(customer)
    setForm((current) => (FIELDS.some((field) => current[field] !== savedRef.current[field]) ? current : next))
    setSaved({ ...next, consent_updated_at: customer.consent_updated_at ?? null })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingKey])

  const dirty = FIELDS.some((field) => form[field] !== saved[field])
  const set = (field, value) => setForm((previous) => ({ ...previous, [field]: value }))

  const save = async () => {
    const previous = fromCustomer(saved)
    setSaving(true)
    try {
      await withUndo(async () => {
        const data = await apiFetch(`/customers/${customer.id}/notification-consent/`, { method: 'PUT', body: form })
        setSaved({ ...fromCustomer(data), consent_updated_at: data?.consent_updated_at ?? null })
        setForm(fromCustomer(data))
        notify.success(t('notices.consent_saved'))
        undoStore.setLastAction({
          type: 'notice_consent',
          page: 'customers',
          description: t('notices.consent_undo', { number: customer.customer_number }),
          undo: { endpoint: `/customers/${customer.id}/notification-consent/`, method: 'PUT', body: previous },
        })
      })
      onChanged?.()
    } catch (err) {
      notify.error(err, t('notices.consent_failed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Paper withBorder p="md" mt="lg" data-test-subj="notice-consent-panel">
      <Stack gap="xs">
        <Title order={3} size="h5">{t('notices.consent_title')}</Title>
        <Text size="xs" c="dimmed">{t('notices.consent_help')}</Text>
        <Checkbox
          label={t('notices.consent_email')}
          checked={form.consent_email}
          onChange={(event) => set('consent_email', event.currentTarget.checked)}
          data-test-subj="notice-consent-email"
        />
        <Checkbox
          label={t('notices.consent_sms')}
          checked={form.consent_sms}
          onChange={(event) => set('consent_sms', event.currentTarget.checked)}
          data-test-subj="notice-consent-sms"
        />
        <NativeSelect
          label={t('notices.language')}
          data={LANGUAGES.map((value) => ({ value, label: t(`notices.language_${value}`) }))}
          value={form.preferred_language}
          onChange={(event) => set('preferred_language', event.currentTarget.value)}
          data-test-subj="notice-consent-language"
        />
        <Group justify="space-between" align="center" wrap="wrap">
          <Text size="xs" c="dimmed" data-test-subj="notice-consent-updated">
            {saved.consent_updated_at ? t('notices.consent_updated', { when: formatDateTime(saved.consent_updated_at) }) : t('notices.consent_never')}
          </Text>
          <Button type="button" variant="light" onClick={save} loading={saving} disabled={!dirty} data-test-subj="notice-consent-save">
            {t('notices.consent_save')}
          </Button>
        </Group>
      </Stack>
    </Paper>
  )
}

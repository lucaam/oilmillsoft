import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Checkbox, Paper, Stack, Text, Title } from '@mantine/core'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import undoStore, { withUndo } from '../../lib/undoStore'
import { notify } from '../../ui'

// The customer's objection to the payment reminders: while it is on, the server refuses every
// reminder (`reminders_opt_out`). Saved at once through PUT /customers/{id}/reminders-opt-out/
// (STAFF), audited by the server; the undo (the previous value) is registered after the ok.
// Mounted by ConsentPanel in the edit drawer of an existing customer.
// Contract: { customer: { id, customer_number, reminders_opt_out, reminders_opt_out_at }, user, onChanged }
export default function RemindersOptOutPanel({ customer, user, onChanged }) {
  if (!can(user, 'reminders.opt_out') || !customer?.id) return null
  return <OptOut customer={customer} onChanged={onChanged} />
}

function OptOut({ customer, onChanged }) {
  const { t } = useTranslation()
  const [value, setValue] = useState(Boolean(customer.reminders_opt_out))
  const [updatedAt, setUpdatedAt] = useState(customer.reminders_opt_out_at ?? null)
  const [saving, setSaving] = useState(false)

  // the customer reloaded with a newer value (another office, an undo)
  useEffect(() => {
    setValue(Boolean(customer.reminders_opt_out))
    setUpdatedAt(customer.reminders_opt_out_at ?? null)
  }, [customer.id, customer.reminders_opt_out, customer.reminders_opt_out_at])

  const change = async (next) => {
    const previous = value
    setSaving(true)
    try {
      await withUndo(async () => {
        const data = await apiFetch(`/customers/${customer.id}/reminders-opt-out/`, { method: 'PUT', body: { reminders_opt_out: next } })
        setValue(Boolean(data.reminders_opt_out))
        setUpdatedAt(data.reminders_opt_out_at ?? null)
        notify.success(next ? t('notices.opt_out_on') : t('notices.opt_out_off'))
        undoStore.setLastAction({
          type: 'reminders_opt_out',
          page: 'customers',
          description: t('notices.opt_out_undo', { number: customer.customer_number }),
          undo: { endpoint: `/customers/${customer.id}/reminders-opt-out/`, method: 'PUT', body: { reminders_opt_out: previous } },
        })
      })
      onChanged?.()
    } catch (err) {
      notify.error(err, t('notices.opt_out_failed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Paper withBorder p="md" mt="md" data-test-subj="reminders-opt-out-panel">
      <Stack gap="xs">
        <Title order={3} size="h5">{t('notices.opt_out_title')}</Title>
        <Text size="xs" c="dimmed">{t('notices.opt_out_help')}</Text>
        <Checkbox
          label={t('notices.opt_out_label')}
          checked={value}
          disabled={saving}
          onChange={(event) => change(event.currentTarget.checked)}
          data-test-subj="reminders-opt-out-switch"
        />
        <Text size="xs" c="dimmed" data-test-subj="reminders-opt-out-updated">
          {updatedAt ? t('notices.opt_out_updated', { when: formatDateTime(updatedAt) }) : t('notices.opt_out_never')}
        </Text>
      </Stack>
    </Paper>
  )
}

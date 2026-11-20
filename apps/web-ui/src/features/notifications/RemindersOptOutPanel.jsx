import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiFormRow, EuiPanel, EuiSpacer, EuiSwitch, EuiText, EuiTitle } from '@elastic/eui'
import { can } from '../../capabilities'
import { apiFetch, describeError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import undoStore from '../../lib/undoStore'
import { useNotificationContext } from '../../notifications/NotificationProvider'

// The customer's objection to the payment reminders (review D1, docs/specs/
// amministrazione-revisione-ondata-e.md): while it is on, no reminder leaves (the server refuses
// it with `reminders_opt_out`). PUT /customers/{id}/reminders-opt-out/ (STAFF:
// can(user, 'reminders.opt_out')), audited by the server; the undo (the previous value) is
// registered after the ok. Mounted by ConsentPanel in the edit flyout of an existing customer.
// Contract: { customer: { id, customer_number, reminders_opt_out, reminders_opt_out_at }, user, onChanged }
export default function RemindersOptOutPanel({ customer, user, onChanged }) {
  if (!can(user, 'reminders.opt_out') || !customer?.id) return null
  return <OptOut customer={customer} onChanged={onChanged} />
}

function OptOut({ customer, onChanged }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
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
      const data = await apiFetch(`/customers/${customer.id}/reminders-opt-out/`, { method: 'PUT', body: { reminders_opt_out: next } })
      setValue(Boolean(data.reminders_opt_out))
      setUpdatedAt(data.reminders_opt_out_at ?? null)
      addToast({ title: next ? t('notices.opt_out_on') : t('notices.opt_out_off'), color: 'success' })
      undoStore.setLastAction({
        type: 'reminders_opt_out',
        page: 'customers',
        description: t('notices.opt_out_undo', { number: customer.customer_number }),
        undo: { endpoint: `/customers/${customer.id}/reminders-opt-out/`, method: 'PUT', body: { reminders_opt_out: previous } },
      })
      onChanged?.()
    } catch (err) {
      addToast({ title: describeError(err, t('notices.opt_out_failed')), color: 'danger' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <EuiSpacer size="m" />
      <EuiPanel hasBorder paddingSize="m" data-test-subj="reminders-opt-out-panel">
        <EuiTitle size="xs"><h3>{t('notices.opt_out_title')}</h3></EuiTitle>
        <EuiText size="xs" color="subdued"><p>{t('notices.opt_out_help')}</p></EuiText>
        <EuiSpacer size="s" />
        <EuiFormRow display="rowCompressed">
          <EuiSwitch
            label={t('notices.opt_out_label')}
            checked={value}
            disabled={saving}
            onChange={(event) => change(event.target.checked)}
            data-test-subj="reminders-opt-out-switch"
          />
        </EuiFormRow>
        <EuiText size="xs" color="subdued" data-test-subj="reminders-opt-out-updated">
          {updatedAt ? t('notices.opt_out_updated', { when: formatDateTime(updatedAt) }) : t('notices.opt_out_never')}
        </EuiText>
      </EuiPanel>
    </>
  )
}

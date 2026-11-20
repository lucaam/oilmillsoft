import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiPanel,
  EuiSelect,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { apiFetch, describeError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import undoStore from '../../lib/undoStore'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import { can } from '../../capabilities'
import { LANGUAGES } from './noticeText'
import RemindersOptOutPanel from './RemindersOptOutPanel'

const FIELDS = ['consent_email', 'consent_sms', 'preferred_language']
const fromCustomer = (customer) => ({
  consent_email: Boolean(customer?.consent_email),
  consent_sms: Boolean(customer?.consent_sms),
  preferred_language: customer?.preferred_language || 'it',
})

// Consent to the notices and the customer's language (docs/specs/fase-2-funzioni-competitor.md
// F8 and §5.5), in the edit flyout of an existing customer, after the form. Owner: WP-AVV.
// Contract: { customer, user, onChanged }; it decides its own visibility (customers.manage).
// Its own save (`notice-consent-save`, a plain button: it must not submit the customer form)
// goes to PUT /customers/{id}/notification-consent/, which audits it; the undo (the previous
// values) is registered after the ok. Consent starts off for every customer (decision C-4).
// After it, the objection to the payment reminders (RemindersOptOutPanel, review D1).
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
  const { addToast } = useNotificationContext()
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
      const data = await apiFetch(`/customers/${customer.id}/notification-consent/`, { method: 'PUT', body: form })
      const next = { ...fromCustomer(data), consent_updated_at: data?.consent_updated_at ?? null }
      setSaved(next)
      setForm(fromCustomer(data))
      addToast({ title: t('notices.consent_saved'), color: 'success' })
      undoStore.setLastAction({
        type: 'notice_consent',
        page: 'customers',
        description: t('notices.consent_undo', { number: customer.customer_number }),
        undo: { endpoint: `/customers/${customer.id}/notification-consent/`, method: 'PUT', body: previous },
      })
      onChanged?.()
    } catch (err) {
      addToast({ title: describeError(err, t('notices.consent_failed')), color: 'danger' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <EuiSpacer size="l" />
      <EuiPanel hasBorder paddingSize="m" data-test-subj="notice-consent-panel">
        <EuiTitle size="xs"><h3>{t('notices.consent_title')}</h3></EuiTitle>
        <EuiText size="xs" color="subdued"><p>{t('notices.consent_help')}</p></EuiText>
        <EuiSpacer size="s" />
        <EuiFormRow display="rowCompressed">
          <EuiSwitch
            label={t('notices.consent_email')}
            checked={form.consent_email}
            onChange={(event) => set('consent_email', event.target.checked)}
            data-test-subj="notice-consent-email"
          />
        </EuiFormRow>
        <EuiFormRow display="rowCompressed">
          <EuiSwitch
            label={t('notices.consent_sms')}
            checked={form.consent_sms}
            onChange={(event) => set('consent_sms', event.target.checked)}
            data-test-subj="notice-consent-sms"
          />
        </EuiFormRow>
        <EuiFormRow label={t('notices.language')} display="rowCompressed">
          <EuiSelect
            compressed
            options={LANGUAGES.map((value) => ({ value, text: t(`notices.language_${value}`) }))}
            value={form.preferred_language}
            onChange={(event) => set('preferred_language', event.target.value)}
            data-test-subj="notice-consent-language"
          />
        </EuiFormRow>
        <EuiSpacer size="s" />
        <EuiFlexGroup gutterSize="s" alignItems="center" justifyContent="spaceBetween" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiText size="xs" color="subdued" data-test-subj="notice-consent-updated">
              {saved.consent_updated_at ? t('notices.consent_updated', { when: formatDateTime(saved.consent_updated_at) }) : t('notices.consent_never')}
            </EuiText>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiButton type="button" size="s" onClick={save} isLoading={saving} isDisabled={!dirty} data-test-subj="notice-consent-save">
              {t('notices.consent_save')}
            </EuiButton>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiPanel>
    </>
  )
}

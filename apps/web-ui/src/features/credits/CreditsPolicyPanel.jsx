import { useCallback, useEffect, useState } from 'react'
import { Button, Fieldset, Group, NativeSelect, Skeleton, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import OnlineOnly from '../../offline/OnlineOnly'
import { DecimalInput, ErrorAlert, notify } from '../../ui'
import { errorText } from './creditsApi'
import { formatDate, formatNumber } from '../../lib/format'

// The `credits` section of the administrative rules: payment terms and due rules, the pickup with
// an open balance, the cash split window, the fiscal document policy, whether the price list's
// prices include VAT, the roles that close a reconciliation item, the policy of each item code and
// the reminder and grace days. GET for the STAFF, PATCH for can(user, 'credits.policy').
//   onSaved()  after a PATCH the server accepted: the page reloads the user, whose
//              `policy_roles` (reconciliation_close_roles) may have changed
// No value ever ties the SIAN to the fiscal documents: the only block an item may set is the delivery's.
const NUMBER_FIELDS = [
  ['payment_terms_b2b_days', 'policy-credits-b2b-days'],
  ['payment_terms_private_days', 'policy-credits-private-days'],
  ['cash_split_window_days', 'policy-credits-split-window'],
  ['reconciliation_reminder_days', 'policy-recon-reminder-days'],
  ['document_unmatched_grace_days', 'policy-recon-grace-days'],
  ['milling_certification_grace_days', 'policy-recon-certification-grace'],
]
const CHANGEABLE = ['payment_terms_b2b_days', 'payment_terms_private_days', 'member_due_rule', 'member_payment_terms_days',
  'pickup_open_balance_policy', 'cash_split_window_days', 'payment_document_policy', 'reconciliation_close_roles',
  'reconciliation_reminder_days', 'document_unmatched_grace_days', 'price_list_vat_mode', 'milling_certification_grace_days']

const text = (value) => (value === null || value === undefined ? '' : String(value))

export default function CreditsPolicyPanel({ user, onSaved }) {
  const { t } = useTranslation()
  const editable = can(user, 'credits.policy')
  const [policy, setPolicy] = useState(null)
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [errors, setErrors] = useState({})
  const [saveError, setSaveError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const data = await apiFetch('/admin-policy/credits/')
      setPolicy(data)
      setForm(data)
      setLoadError('')
    } catch (err) {
      setLoadError(errorText(err, 'credits.policy.load_failed'))
    }
  }, [])

  useEffect(() => { load() }, [load])

  if (loadError) return <ErrorAlert error={loadError} data-test-subj="policy-credits-load-error" />
  if (!form) return <Stack gap="xs">{[0, 1, 2, 3, 4, 5, 6, 7].map((line) => <Skeleton key={line} height={14} radius="sm" />)}</Stack>

  const set = (field, value) => setForm((previous) => ({ ...previous, [field]: value }))
  const setItem = (code, value) => setForm((previous) => ({
    ...previous, reconciliation_item_policies: { ...previous.reconciliation_item_policies, [code]: value },
  }))

  const changes = () => {
    const body = {}
    for (const field of CHANGEABLE) {
      if (!(field in policy)) continue // a field this server does not have
      const value = form[field]
      const normalized = value === '' || value === null || value === undefined ? null : (typeof policy[field] === 'number' || field === 'member_payment_terms_days' ? Number(value) : value)
      if (normalized !== policy[field]) body[field] = normalized
    }
    const items = form.reconciliation_item_policies || {}
    if (JSON.stringify(items) !== JSON.stringify(policy.reconciliation_item_policies)) body.reconciliation_item_policies = items
    return body
  }

  const save = async () => {
    const body = changes()
    if (!Object.keys(body).length || busy) return
    setBusy(true)
    setErrors({})
    setSaveError('')
    try {
      const data = await apiFetch('/admin-policy/credits/', { method: 'PATCH', body })
      setPolicy(data)
      setForm(data)
      notify.success(t('credits.policy.saved'))
      onSaved?.()
    } catch (err) {
      setErrors(err?.data?.errors || {})
      setSaveError(errorText(err, 'credits.policy.save_failed'))
    } finally {
      setBusy(false)
    }
  }

  const choice = (field, values, testSubj) => (
    <NativeSelect
      label={t(`credits.policy.fields.${field}`)}
      disabled={!editable}
      data={values.map((value) => ({ value, label: t(`credits.policy.values.${field}.${value}`) }))}
      value={form[field]}
      error={errors[field]}
      onChange={(event) => set(field, event.currentTarget.value)}
      data-test-subj={testSubj}
    />
  )
  const days = ([field, testSubj]) => (
    <DecimalInput key={field} label={t(`credits.policy.fields.${field}`)} maw={320} disabled={!editable} value={text(form[field])} error={errors[field]}
      onChange={(value) => set(field, value)} data-test-subj={testSubj} />
  )

  return (
    <Stack gap="md" data-test-subj="policy-credits">
      <Fieldset legend={t('credits.policy.terms_title')}>
        <Stack gap="sm">
          <Text size="sm" c="dimmed">{t('credits.policy.terms_help')}</Text>
          {NUMBER_FIELDS.slice(0, 2).map(days)}
          {choice('member_due_rule', ['same', 'days', 'campaign_end'], 'policy-credits-member-rule')}
          {form.member_due_rule === 'days' && days(['member_payment_terms_days', 'policy-credits-member-days'])}
        </Stack>
      </Fieldset>
      <Fieldset legend={t('credits.policy.payments_title')}>
        <Stack gap="sm">
          <Text size="sm" c="dimmed">{t('credits.policy.payments_help')}</Text>
          {choice('pickup_open_balance_policy', ['warn', 'block_tablet'], 'policy-credits-pickup')}
          {days(NUMBER_FIELDS[2])}
          {choice('payment_document_policy', ['require', 'warn'], 'policy-credits-document')}
        </Stack>
      </Fieldset>
      <Fieldset legend={t('credits.policy.vat_title')}>
        <Stack gap="sm">
          <Text size="sm" c="dimmed">{t('credits.policy.vat_help')}</Text>
          {choice('price_list_vat_mode', ['included', 'excluded'], 'policy-credits-vat-mode')}
          <Text size="xs" c={form.default_vat_rate ? 'dimmed' : 'red'} data-test-subj="policy-credits-default-vat-rate">
            {form.default_vat_rate
              ? t('credits.policy.default_vat_rate', {
                rate: formatNumber(form.default_vat_rate.value), date: formatDate(form.default_vat_rate.valid_from), source: form.default_vat_rate.source_title,
              })
              : t('credits.policy.no_default_vat_rate')}
          </Text>
        </Stack>
      </Fieldset>
      <Fieldset legend={t('credits.policy.recon_title')}>
        <Stack gap="sm">
          <Text size="sm" c="dimmed">{t('credits.policy.recon_help')}</Text>
          {choice('reconciliation_close_roles', ['admins', 'staff'], 'policy-recon-close-roles')}
          {(form.item_codes || []).map((code) => (
            <NativeSelect
              key={code}
              label={t(`reconciliation.codes.${code}`)}
              disabled={!editable}
              data={['warn', 'block_delivery'].map((value) => ({ value, label: t(`credits.policy.values.item.${value}`) }))}
              value={form.reconciliation_item_policies?.[code] ?? 'warn'}
              error={Boolean(errors.reconciliation_item_policies)}
              onChange={(event) => setItem(code, event.currentTarget.value)}
              data-test-subj={`policy-recon-item-${code}`}
            />
          ))}
          {errors.reconciliation_item_policies && <Text size="xs" c="red">{errors.reconciliation_item_policies}</Text>}
          {NUMBER_FIELDS.slice(3).map(days)}
        </Stack>
      </Fieldset>
      <ErrorAlert error={saveError} data-test-subj="policy-credits-error" />
      {editable ? (
        <Group>
          <OnlineOnly>
            <Button variant="filled" loading={busy} onClick={save} data-test-subj="policy-credits-save">{t('credits.policy.save')}</Button>
          </OnlineOnly>
        </Group>
      ) : (
        <Text size="sm" c="dimmed">{t('credits.policy.read_only')}</Text>
      )}
    </Stack>
  )
}

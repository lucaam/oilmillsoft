import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiCallOut,
  EuiDescribedFormGroup,
  EuiFieldNumber,
  EuiFormRow,
  EuiSelect,
  EuiSkeletonText,
  EuiSpacer,
  EuiText,
} from '@elastic/eui'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { errorText } from './creditsApi'

// The `credits` section of the administrative rules (docs/specs/amministrazione-sian-pacchetti.md
// §1.3, §5.2, §5.5): payment terms and due rules, the pickup with an open balance, the cash
// split window, the fiscal document policy, the roles that close a reconciliation item, the
// policy of each item code and the reminder and grace days (`policy-credits-*`,
// `policy-credits-document`, `policy-recon-close-roles`, `policy-recon-item-<CODE>`,
// `policy-recon-reminder-days`, `policy-recon-grace-days`, `policy-credits-save`).
// Owner: WP-PAG+ADM-5.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/credits/ (STAFF) and saves with PATCH (ADMINS: can(user,
//   'credits.policy')), through lib/api.js, with its own loading, error and saved states;
//   onSaved()  after a PATCH the server accepted: the page reloads the user, whose
//              `policy_roles` (reconciliation_close_roles) may have changed.
// The content of the tab `admin-policies-tab-credits` of AdminPoliciesPage. No value ever ties
// the SIAN to the fiscal documents: the only block an item may set is the delivery's.
// Review of wave E (amministrazione-revisione-ondata-e.md): whether the price list's prices
// include VAT (`policy-credits-vat-mode`, C2, with the default rate in force) and the days after a
// delivery before a milling not certified is flagged (`policy-recon-certification-grace`, C1).
const NUMBER_FIELDS = [
  ['payment_terms_b2b_days', 'policy-credits-b2b-days'],
  ['payment_terms_private_days', 'policy-credits-private-days'],
  ['cash_split_window_days', 'policy-credits-split-window'],
  ['reconciliation_reminder_days', 'policy-recon-reminder-days'],
  ['document_unmatched_grace_days', 'policy-recon-grace-days'],
  ['milling_certification_grace_days', 'policy-recon-certification-grace'],
]

export default function CreditsPolicyPanel({ user, onSaved }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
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

  if (loadError) return <EuiCallOut color="danger" title={loadError} data-test-subj="policy-credits-load-error" />
  if (!form) return <EuiSkeletonText lines={8} />

  const set = (field, value) => setForm((previous) => ({ ...previous, [field]: value }))
  const setItem = (code, value) => setForm((previous) => ({
    ...previous, reconciliation_item_policies: { ...previous.reconciliation_item_policies, [code]: value },
  }))

  const changes = () => {
    const body = {}
    for (const field of ['payment_terms_b2b_days', 'payment_terms_private_days', 'member_due_rule', 'member_payment_terms_days',
      'pickup_open_balance_policy', 'cash_split_window_days', 'payment_document_policy', 'reconciliation_close_roles',
      'reconciliation_reminder_days', 'document_unmatched_grace_days', 'price_list_vat_mode', 'milling_certification_grace_days']) {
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
    if (!Object.keys(body).length) return
    setBusy(true)
    setErrors({})
    setSaveError('')
    try {
      const data = await apiFetch('/admin-policy/credits/', { method: 'PATCH', body })
      setPolicy(data)
      setForm(data)
      addToast({ title: t('credits.policy.saved'), color: 'success' })
      onSaved?.()
    } catch (err) {
      setErrors(err?.data?.errors || {})
      setSaveError(errorText(err, 'credits.policy.save_failed'))
    } finally {
      setBusy(false)
    }
  }

  const choice = (field, values, testSubj) => (
    <EuiFormRow label={t(`credits.policy.fields.${field}`)} isInvalid={Boolean(errors[field])} error={errors[field]}>
      <EuiSelect
        disabled={!editable}
        options={values.map((value) => ({ value, text: t(`credits.policy.values.${field}.${value}`) }))}
        value={form[field]}
        onChange={(event) => set(field, event.target.value)}
        data-test-subj={testSubj}
      />
    </EuiFormRow>
  )

  return (
    <div data-test-subj="policy-credits">
      <EuiDescribedFormGroup title={<h3>{t('credits.policy.terms_title')}</h3>} description={t('credits.policy.terms_help')}>
        {NUMBER_FIELDS.slice(0, 2).map(([field, testSubj]) => (
          <EuiFormRow key={field} label={t(`credits.policy.fields.${field}`)} isInvalid={Boolean(errors[field])} error={errors[field]}>
            <EuiFieldNumber disabled={!editable} min={0} value={form[field] ?? ''} onChange={(event) => set(field, event.target.value)} data-test-subj={testSubj} />
          </EuiFormRow>
        ))}
        {choice('member_due_rule', ['same', 'days', 'campaign_end'], 'policy-credits-member-rule')}
        {form.member_due_rule === 'days' && (
          <EuiFormRow label={t('credits.policy.fields.member_payment_terms_days')} isInvalid={Boolean(errors.member_payment_terms_days)} error={errors.member_payment_terms_days}>
            <EuiFieldNumber disabled={!editable} min={0} value={form.member_payment_terms_days ?? ''} onChange={(event) => set('member_payment_terms_days', event.target.value)} data-test-subj="policy-credits-member-days" />
          </EuiFormRow>
        )}
      </EuiDescribedFormGroup>
      <EuiDescribedFormGroup title={<h3>{t('credits.policy.payments_title')}</h3>} description={t('credits.policy.payments_help')}>
        {choice('pickup_open_balance_policy', ['warn', 'block_tablet'], 'policy-credits-pickup')}
        <EuiFormRow label={t('credits.policy.fields.cash_split_window_days')} isInvalid={Boolean(errors.cash_split_window_days)} error={errors.cash_split_window_days}>
          <EuiFieldNumber disabled={!editable} min={1} value={form.cash_split_window_days ?? ''} onChange={(event) => set('cash_split_window_days', event.target.value)} data-test-subj="policy-credits-split-window" />
        </EuiFormRow>
        {choice('payment_document_policy', ['require', 'warn'], 'policy-credits-document')}
      </EuiDescribedFormGroup>
      <EuiDescribedFormGroup title={<h3>{t('credits.policy.vat_title')}</h3>} description={t('credits.policy.vat_help')}>
        {choice('price_list_vat_mode', ['included', 'excluded'], 'policy-credits-vat-mode')}
        <EuiText size="xs" color={form.default_vat_rate ? 'subdued' : 'danger'} data-test-subj="policy-credits-default-vat-rate">
          <p>
            {form.default_vat_rate
              ? t('credits.policy.default_vat_rate', {
                rate: form.default_vat_rate.value, date: form.default_vat_rate.valid_from, source: form.default_vat_rate.source_title,
              })
              : t('credits.policy.no_default_vat_rate')}
          </p>
        </EuiText>
      </EuiDescribedFormGroup>
      <EuiDescribedFormGroup title={<h3>{t('credits.policy.recon_title')}</h3>} description={t('credits.policy.recon_help')}>
        {choice('reconciliation_close_roles', ['admins', 'staff'], 'policy-recon-close-roles')}
        {(form.item_codes || []).map((code) => (
          <EuiFormRow key={code} label={t(`reconciliation.codes.${code}`)} isInvalid={Boolean(errors.reconciliation_item_policies)}>
            <EuiSelect
              disabled={!editable}
              options={['warn', 'block_delivery'].map((value) => ({ value, text: t(`credits.policy.values.item.${value}`) }))}
              value={form.reconciliation_item_policies?.[code] ?? 'warn'}
              onChange={(event) => setItem(code, event.target.value)}
              data-test-subj={`policy-recon-item-${code}`}
            />
          </EuiFormRow>
        ))}
        {errors.reconciliation_item_policies && <EuiText size="xs" color="danger"><p>{errors.reconciliation_item_policies}</p></EuiText>}
        {NUMBER_FIELDS.slice(3).map(([field, testSubj]) => (
          <EuiFormRow key={field} label={t(`credits.policy.fields.${field}`)} isInvalid={Boolean(errors[field])} error={errors[field]}>
            <EuiFieldNumber disabled={!editable} min={0} value={form[field] ?? ''} onChange={(event) => set(field, event.target.value)} data-test-subj={testSubj} />
          </EuiFormRow>
        ))}
      </EuiDescribedFormGroup>
      {saveError && <EuiCallOut color="danger" size="s" title={saveError} data-test-subj="policy-credits-error" />}
      <EuiSpacer size="m" />
      {editable ? (
        <OnlineOnly>
          <EuiButton fill isLoading={busy} onClick={save} data-test-subj="policy-credits-save">{t('credits.policy.save')}</EuiButton>
        </OnlineOnly>
      ) : (
        <EuiText size="s" color="subdued"><p>{t('credits.policy.read_only')}</p></EuiText>
      )}
    </div>
  )
}

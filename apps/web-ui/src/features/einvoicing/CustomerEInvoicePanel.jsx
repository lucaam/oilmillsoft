import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiCallOut,
  EuiDescriptionList,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiForm,
  EuiFormRow,
  EuiPanel,
  EuiSelect,
  EuiSkeletonText,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { ApiError, apiFetch } from '../../lib/api'
import { formatDateTime, millToday } from '../../lib/format'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { useSubmissionKeys } from '../credits/creditsApi'
import { CUSTOMER_FIELDS, FISCAL_REGIME_RE, SDI_CODE_RE, customerCheckPath, errorText, fieldText, isEmail, itemText, loadCodeTables } from './einvoicingApi'

// The tab "Fattura elettronica" of the flyout of an existing customer (docs/specs/parere-ondata-g.md
// §3.3; CustomerForm's slot): the customer's FatturaPA data for the office.
//   customerEInvoiceTab({ user, customer }) -> { id, labelKey, 'data-test-subj' } | null
//     for can(user, 'einvoice.issue') on a customer the server knows.
//   <CustomerEInvoicePanel customer user onChanged />:
//   - the check (GET /einvoices/customers/{id}/check/, `einvoice-customer-check`): the fields an
//     e-invoice to the customer misses (by name, never their values), as the buyer and, for an
//     exempt producer, as the seller of a self-invoice; the check digits (warnings); the channel
//     (recipient code, else the PEC, else 0000000 and the courtesy copy); a public administration
//     or a foreign customer, not handled; when the office last checked them with the customer, and
//     "Verificato con il cliente" (`einvoice-customer-checked`, POST);
//   - the recipient code (7 characters, `einvoice-customer-sdi_recipient_code`), the PEC
//     (`einvoice-customer-pec`) and the fiscal regime of an exempt producer
//     (`einvoice-customer-fiscal_regime_code`), saved with PATCH /customers/{id}/ (If-Match of
//     the customer's version, Idempotency-Key; `einvoice-customer-save`): a change made meanwhile
//     elsewhere is never overwritten (412: reload, `einvoice-customer-stale`). onChanged() after a
//     save, so the customers' list reloads.
export function customerEInvoiceTab({ user, customer } = {}) {
  if (!can(user, 'einvoice.issue') || !Number.isInteger(customer?.id) || customer?.provisional) return null
  return { id: 'einvoice', labelKey: 'einvoicing.customer.tab', 'data-test-subj': 'einvoice-customer-tab' }
}

const toForm = (customer) => Object.fromEntries(CUSTOMER_FIELDS.map((field) => [field, customer?.[field] ?? '']))
const normalize = (field, value) => {
  const text = String(value ?? '').trim()
  return field === 'pec' ? text : text.replace(/\s/g, '').toUpperCase()
}

function fieldError(field, value, t) {
  if (!value) return null
  if (field === 'sdi_recipient_code' && !SDI_CODE_RE.test(value)) return t('einvoicing.codes.invalid_recipient_code')
  if (field === 'pec' && !isEmail(value)) return t('einvoicing.mill.invalid_pec')
  if (field === 'fiscal_regime_code' && !FISCAL_REGIME_RE.test(value)) return t('einvoicing.mill.invalid_regime')
  return null
}

export default function CustomerEInvoicePanel({ customer, user, onChanged }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const offline = useOnlineOnly()
  const target = touch ? TOUCH_TARGET : undefined
  const submissions = useSubmissionKeys()
  const [record, setRecord] = useState(null) // the customer as the server has it now (version, fields)
  const [form, setForm] = useState(null)
  const [check, setCheck] = useState(null)
  const [regimes, setRegimes] = useState([])
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('') // the outcome, here: a toast would cover the flyout's footer
  const [stale, setStale] = useState(false)
  const [serverErrors, setServerErrors] = useState({})
  const busyRef = useRef('')
  const customerId = customer?.id
  const canWrite = can(user, 'einvoice.issue')

  const load = useCallback(async (signal) => {
    setLoadError('')
    try {
      const [fresh, checked] = await Promise.all([
        apiFetch(`/customers/${customerId}/`, { signal }),
        apiFetch(customerCheckPath(customerId), { signal }),
      ])
      setRecord(fresh)
      setForm(toForm(fresh))
      setCheck(checked)
      setStale(false)
    } catch (err) {
      if (err?.name === 'AbortError') return
      setLoadError(errorText(err, 'einvoicing.customer.load_failed'))
    }
  }, [customerId])

  useEffect(() => {
    if (!customerId) return undefined
    const controller = new AbortController()
    load(controller.signal)
    loadCodeTables(millToday(), { signal: controller.signal }).then((tables) => setRegimes(tables?.fiscal_regimes ?? [])).catch(() => setRegimes([]))
    return () => controller.abort()
  }, [customerId, load])

  if (!customerId) return null
  if (loadError && !record) {
    return (
      <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="einvoice-customer-error">
        <EuiButton size="s" onClick={() => load()} data-test-subj="einvoice-customer-retry">{t('einvoicing.retry')}</EuiButton>
      </EuiCallOut>
    )
  }
  if (!record || !form || !check) return <EuiSkeletonText lines={5} />

  const changes = Object.fromEntries(CUSTOMER_FIELDS.filter((field) => normalize(field, form[field]) !== (record[field] ?? ''))
    .map((field) => [field, normalize(field, form[field])]))
  const local = Object.fromEntries(CUSTOMER_FIELDS.map((field) => [field, fieldError(field, normalize(field, form[field]), t)]).filter(([, message]) => message))
  const dirty = Object.keys(changes).length > 0
  const invalid = Object.keys(local).length > 0

  const save = async (event) => {
    event?.preventDefault?.()
    if (busyRef.current || !dirty || invalid || offline.disabled) return
    busyRef.current = 'save'
    setBusy('save')
    setError('')
    setNotice('')
    setServerErrors({})
    try {
      const saved = await submissions.send(`customer:${customerId}:${JSON.stringify(changes)}`, (idempotencyKey) => apiFetch(`/customers/${customerId}/`, {
        method: 'PATCH', body: changes, ifMatch: record.version, idempotencyKey,
      }))
      setRecord(saved)
      setForm(toForm(saved))
      setCheck(await apiFetch(customerCheckPath(customerId)))
      setNotice(t('einvoicing.customer.saved'))
      onChanged?.(saved)
    } catch (err) {
      if (err instanceof ApiError && err.status === 412) setStale(true)
      else if (err instanceof ApiError && err.status === 400 && err.data && typeof err.data === 'object') {
        setServerErrors(Object.fromEntries(CUSTOMER_FIELDS.filter((field) => err.data[field]).map((field) => [field, [].concat(err.data[field]).join(' ')])))
      }
      setError(errorText(err, 'einvoicing.customer.save_failed'))
    } finally {
      busyRef.current = ''
      setBusy('')
    }
  }

  const markChecked = async () => {
    if (busyRef.current || offline.disabled) return
    busyRef.current = 'checked'
    setBusy('checked')
    setError('')
    setNotice('')
    try {
      setCheck(await apiFetch(customerCheckPath(customerId), { method: 'POST' }))
      setNotice(t('einvoicing.customer.checked_saved'))
    } catch (err) {
      setError(errorText(err, 'einvoicing.customer.checked_failed'))
    } finally {
      busyRef.current = ''
      setBusy('')
    }
  }

  const set = (field) => (event) => {
    setForm((previous) => ({ ...previous, [field]: event.target.value }))
    setServerErrors((previous) => ({ ...previous, [field]: undefined }))
    setError('')
  }
  const message = (field) => serverErrors[field] || local[field] || null
  const exempt = check.seller !== null && check.seller !== undefined
  const missing = check.buyer?.missing ?? []
  const sellerMissing = check.seller?.missing ?? []
  const channel = check.channel ?? {}
  const regimeOptions = [{ value: '', text: '—' }, ...regimes.map((row) => ({ value: row.code, text: `${row.code} · ${row.description}` }))]
  if (form.fiscal_regime_code && !regimes.some((row) => row.code === form.fiscal_regime_code)) regimeOptions.push({ value: form.fiscal_regime_code, text: form.fiscal_regime_code })

  return (
    <div data-test-subj="einvoice-customer-panel">
      <EuiPanel hasBorder paddingSize="m" data-test-subj="einvoice-customer-check">
        <EuiTitle size="xxs"><h3>{t('einvoicing.customer.check_title')}</h3></EuiTitle>
        <EuiSpacer size="s" />
        {(check.public_administration || check.foreign) && (
          <>
            <EuiCallOut size="s" color="danger" iconType="error" data-test-subj="einvoice-customer-unsupported"
              title={check.public_administration ? t('einvoicing.codes.pa_not_supported') : t('einvoicing.codes.foreign_customer_not_supported')} />
            <EuiSpacer size="s" />
          </>
        )}
        {missing.length > 0 ? (
          <EuiCallOut size="s" color="warning" iconType="warning" data-test-subj="einvoice-customer-missing"
            title={t('einvoicing.customer.missing', { fields: missing.map(fieldText).join(', ') })} />
        ) : (
          <EuiCallOut size="s" color="success" iconType="check" data-test-subj="einvoice-customer-complete" title={t('einvoicing.customer.complete')} />
        )}
        {exempt && (
          <>
            <EuiSpacer size="s" />
            <EuiCallOut size="s" color={sellerMissing.length ? 'warning' : 'success'} iconType={sellerMissing.length ? 'warning' : 'check'} data-test-subj="einvoice-customer-seller"
              title={sellerMissing.length
                ? t('einvoicing.customer.seller_missing', { fields: sellerMissing.map(fieldText).join(', ') })
                : t('einvoicing.customer.seller_complete')} />
          </>
        )}
        {(check.buyer?.warnings ?? []).length > 0 && (
          <EuiText size="s" color="warning"><ul data-test-subj="einvoice-customer-warnings">{check.buyer.warnings.map((item, index) => <li key={`${item.code}-${index}`}>{itemText(item)}</li>)}</ul></EuiText>
        )}
        <EuiSpacer size="s" />
        <EuiDescriptionList compressed type="column" listItems={[
          {
            title: t('einvoicing.detail.channel'),
            description: (
              <span data-test-subj="einvoice-customer-channel">
                {channel.pec ? t('einvoicing.detail.channel_pec', { code: channel.recipient_code, pec: channel.pec }) : t('einvoicing.detail.channel_code', { code: channel.recipient_code })}
                {channel.courtesy_copy && <> <EuiBadge color="warning">{t('einvoicing.customer.courtesy_copy')}</EuiBadge></>}
              </span>
            ),
          },
          {
            title: t('einvoicing.customer.checked_at'),
            description: <span data-test-subj="einvoice-customer-checked-at">{check.einvoice_checked_at ? formatDateTime(check.einvoice_checked_at) : t('einvoicing.customer.never_checked')}</span>,
          },
        ]} />
        {canWrite && (
          <>
            <EuiSpacer size="s" />
            <EuiButton size="s" iconType="check" isLoading={busy === 'checked'} isDisabled={Boolean(busy) || offline.disabled} onClick={markChecked} css={target}
              data-test-subj="einvoice-customer-checked">
              {t('einvoicing.customer.mark_checked')}
            </EuiButton>
          </>
        )}
      </EuiPanel>
      <EuiSpacer size="m" />
      <EuiForm component="form" onSubmit={save} noValidate>
        <EuiFormRow fullWidth label={t('einvoicing.fields.sdi_recipient_code')} helpText={t('einvoicing.customer.code_help')}
          isInvalid={Boolean(message('sdi_recipient_code'))} error={message('sdi_recipient_code') || undefined}>
          <EuiFieldText fullWidth maxLength={7} value={form.sdi_recipient_code} disabled={!canWrite || Boolean(busy)} isInvalid={Boolean(message('sdi_recipient_code'))}
            onChange={set('sdi_recipient_code')} data-test-subj="einvoice-customer-sdi_recipient_code" />
        </EuiFormRow>
        <EuiFormRow fullWidth label={t('einvoicing.fields.pec')} helpText={t('einvoicing.customer.pec_help')}
          isInvalid={Boolean(message('pec'))} error={message('pec') || undefined}>
          <EuiFieldText fullWidth type="email" inputMode="email" maxLength={254} value={form.pec} disabled={!canWrite || Boolean(busy)} isInvalid={Boolean(message('pec'))}
            onChange={set('pec')} data-test-subj="einvoice-customer-pec" />
        </EuiFormRow>
        <EuiFormRow fullWidth label={t('einvoicing.fields.fiscal_regime_code')} helpText={t('einvoicing.customer.regime_help')}
          isInvalid={Boolean(message('fiscal_regime_code'))} error={message('fiscal_regime_code') || undefined}>
          <EuiSelect fullWidth options={regimeOptions} value={form.fiscal_regime_code} disabled={!canWrite || Boolean(busy)}
            onChange={set('fiscal_regime_code')} data-test-subj="einvoice-customer-fiscal_regime_code" />
        </EuiFormRow>
        {!exempt && form.fiscal_regime_code && <EuiText size="xs" color="subdued"><p>{t('einvoicing.customer.regime_not_needed')}</p></EuiText>}
        {stale && (
          <>
            <EuiSpacer size="s" />
            <EuiCallOut size="s" color="warning" iconType="refresh" title={t('einvoicing.customer.stale')} data-test-subj="einvoice-customer-stale">
              <EuiButton size="s" onClick={() => load()} data-test-subj="einvoice-customer-reload">{t('einvoicing.customer.reload')}</EuiButton>
            </EuiCallOut>
          </>
        )}
        {error && !stale && <><EuiSpacer size="s" /><EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="einvoice-customer-save-error" /></>}
        {notice && <><EuiSpacer size="s" /><EuiCallOut size="s" color="success" iconType="check" title={notice} data-test-subj="einvoice-customer-done" /></>}
        {canWrite && (
          <>
            <EuiSpacer size="m" />
            <EuiFlexGroup justifyContent="flexEnd" responsive={false}>
              <EuiFlexItem grow={false}>
                <EuiButton type="submit" fill isLoading={busy === 'save'} isDisabled={!dirty || invalid || Boolean(busy) || offline.disabled} css={target}
                  data-test-subj="einvoice-customer-save">
                  {t('einvoicing.customer.save')}
                </EuiButton>
              </EuiFlexItem>
            </EuiFlexGroup>
            {offline.reason && <EuiText size="xs" color="subdued"><p>{offline.reason}</p></EuiText>}
          </>
        )}
      </EuiForm>
    </div>
  )
}

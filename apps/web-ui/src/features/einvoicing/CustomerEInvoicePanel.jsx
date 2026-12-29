import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, List, NativeSelect, Paper, SimpleGrid, Skeleton, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconAlertTriangle, IconCheck, IconCircleCheck } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { ApiError, apiFetch } from '../../lib/api'
import { formatDateTime, millToday } from '../../lib/format'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { ErrorAlert, StatusBadge } from '../../ui'
import { useSubmissionKeys } from '../credits/creditsApi'
import { CUSTOMER_FIELDS, FISCAL_REGIME_RE, SDI_CODE_RE, customerCheckPath, errorText, fieldText, isEmail, itemText, loadCodeTables } from './einvoicingApi'
import RetryButton from './RetryButton'

// The tab "Fattura elettronica" of the drawer of an existing customer: its FatturaPA data.
//   customerEInvoiceTab({ user, customer }) -> { id, labelKey, 'data-test-subj' } | null
//     for can(user, 'einvoice.issue') on a customer the server knows.
//   <CustomerEInvoicePanel customer user onChanged />:
//   - the check: the fields an e-invoice to the customer misses (by name, never their values), as
//     the buyer and, for an exempt producer, as the seller of a self-invoice; the channel; a
//     public administration or a foreign customer, not handled; when the office last checked them
//     with the customer;
//   - the recipient code, the PEC and the fiscal regime of an exempt producer, saved with PATCH
//     /customers/{id}/ (If-Match of its version): a change made meanwhile elsewhere is never
//     overwritten (412: reload). onChanged() after a save, so the customers' list reloads.

// a line of the check: what is complete, or what is missing
function CheckLine({ ok, text, testSubj }) {
  const Icon = ok ? IconCircleCheck : IconAlertTriangle
  return (
    <Group gap={6} wrap="nowrap" align="flex-start" c={ok ? 'green.8' : 'yellow.9'} data-test-subj={testSubj}>
      <Box flex="none" lh={0}><Icon size={18} aria-hidden /></Box>
      <Text size="sm">{text}</Text>
    </Group>
  )
}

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
  const offline = useOnlineOnly()
  const submissions = useSubmissionKeys()
  const [record, setRecord] = useState(null) // the customer as the server has it now (version, fields)
  const [form, setForm] = useState(null)
  const [check, setCheck] = useState(null)
  const [regimes, setRegimes] = useState([])
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('') // the outcome stays here: a toast would cover the flyout's footer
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
    // the regimes in force only name the select's options: without them the code stays as it is
    loadCodeTables(millToday(), { signal: controller.signal }).then((tables) => setRegimes(tables?.fiscal_regimes ?? [])).catch((err) => {
      if (err?.name !== 'AbortError') setRegimes([])
    })
    return () => controller.abort()
  }, [customerId, load])

  if (!customerId) return null
  if (loadError && !record) {
    return <ErrorAlert error={loadError} data-test-subj="einvoice-customer-error">
        <RetryButton onClick={() => load()} testSubj="einvoice-customer-retry" label={t('einvoicing.retry')} />
      </ErrorAlert>
  }
  if (!record || !form || !check) return <Stack gap="xs">{[0, 1, 2, 3, 4].map((row) => <Skeleton key={row} height={14} />)}</Stack>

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
    const { value } = event.currentTarget
    setForm((previous) => ({ ...previous, [field]: value }))
    setServerErrors((previous) => ({ ...previous, [field]: undefined }))
    setError('')
  }
  const message = (field) => serverErrors[field] || local[field] || null
  const exempt = check.seller !== null && check.seller !== undefined
  const missing = check.buyer?.missing ?? []
  const sellerMissing = check.seller?.missing ?? []
  const channel = check.channel ?? {}
  const regimeOptions = [{ value: '', label: '—' }, ...regimes.map((row) => ({ value: row.code, label: `${row.code} · ${row.description}` }))]
  if (form.fiscal_regime_code && !regimes.some((row) => row.code === form.fiscal_regime_code)) regimeOptions.push({ value: form.fiscal_regime_code, label: form.fiscal_regime_code })

  return (
    <Stack gap="md" data-test-subj="einvoice-customer-panel">
      <Paper withBorder p="md" data-test-subj="einvoice-customer-check">
        <Stack gap="sm">
          <Title order={4} size="h6">{t('einvoicing.customer.check_title')}</Title>
          {(check.public_administration || check.foreign) && (
            <ErrorAlert error={check.public_administration ? t('einvoicing.codes.pa_not_supported') : t('einvoicing.codes.foreign_customer_not_supported')}
              data-test-subj="einvoice-customer-unsupported" />
          )}
          {missing.length > 0
            ? <CheckLine ok={false} text={t('einvoicing.customer.missing', { fields: missing.map(fieldText).join(', ') })} testSubj="einvoice-customer-missing" />
            : <CheckLine ok text={t('einvoicing.customer.complete')} testSubj="einvoice-customer-complete" />}
          {exempt && (
            <CheckLine ok={sellerMissing.length === 0} testSubj="einvoice-customer-seller"
              text={sellerMissing.length ? t('einvoicing.customer.seller_missing', { fields: sellerMissing.map(fieldText).join(', ') }) : t('einvoicing.customer.seller_complete')} />
          )}
          {(check.buyer?.warnings ?? []).length > 0 && (
            <List size="sm" c="yellow.9" data-test-subj="einvoice-customer-warnings">
              {check.buyer.warnings.map((item, index) => <List.Item key={`${item.code}-${index}`}>{itemText(item)}</List.Item>)}
            </List>
          )}
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
            <div>
              <Text size="xs" c="dimmed">{t('einvoicing.detail.channel')}</Text>
              <Group gap={6} wrap="wrap" data-test-subj="einvoice-customer-channel">
                <Text size="sm">
                  {channel.pec ? t('einvoicing.detail.channel_pec', { code: channel.recipient_code, pec: channel.pec }) : t('einvoicing.detail.channel_code', { code: channel.recipient_code })}
                </Text>
                {channel.courtesy_copy && <StatusBadge tone="warning" size="sm">{t('einvoicing.customer.courtesy_copy')}</StatusBadge>}
              </Group>
            </div>
            <div>
              <Text size="xs" c="dimmed">{t('einvoicing.customer.checked_at')}</Text>
              <Text size="sm" data-test-subj="einvoice-customer-checked-at">
                {check.einvoice_checked_at ? formatDateTime(check.einvoice_checked_at) : t('einvoicing.customer.never_checked')}
              </Text>
            </div>
          </SimpleGrid>
          {canWrite && (
            <Group>
              <Button variant="default" leftSection={<IconCheck size={16} />} loading={busy === 'checked'} disabled={Boolean(busy) || offline.disabled}
                onClick={markChecked} data-test-subj="einvoice-customer-checked">
                {t('einvoicing.customer.mark_checked')}
              </Button>
            </Group>
          )}
        </Stack>
      </Paper>
      <form onSubmit={save} noValidate>
        <Stack gap="sm">
          <TextInput label={t('einvoicing.fields.sdi_recipient_code')} description={t('einvoicing.customer.code_help')} maxLength={7}
            value={form.sdi_recipient_code} disabled={!canWrite || Boolean(busy)} error={message('sdi_recipient_code')}
            onChange={set('sdi_recipient_code')} data-test-subj="einvoice-customer-sdi_recipient_code" />
          <TextInput label={t('einvoicing.fields.pec')} description={t('einvoicing.customer.pec_help')} type="email" inputMode="email" maxLength={254}
            value={form.pec} disabled={!canWrite || Boolean(busy)} error={message('pec')} onChange={set('pec')} data-test-subj="einvoice-customer-pec" />
          <NativeSelect label={t('einvoicing.fields.fiscal_regime_code')} description={t('einvoicing.customer.regime_help')} data={regimeOptions}
            value={form.fiscal_regime_code} disabled={!canWrite || Boolean(busy)} error={message('fiscal_regime_code')}
            onChange={set('fiscal_regime_code')} data-test-subj="einvoice-customer-fiscal_regime_code" />
          {!exempt && form.fiscal_regime_code && <Text size="xs" c="dimmed">{t('einvoicing.customer.regime_not_needed')}</Text>}
          {stale && (
            <ErrorAlert error={t('einvoicing.customer.stale')} data-test-subj="einvoice-customer-stale">
              <Button size="xs" variant="outline" color="red" mt="xs" onClick={() => load()} data-test-subj="einvoice-customer-reload">{t('einvoicing.customer.reload')}</Button>
            </ErrorAlert>
          )}
          {!stale && <ErrorAlert error={error} data-test-subj="einvoice-customer-save-error" />}
          {notice && (
            <Group gap={6} c="green.8" data-test-subj="einvoice-customer-done">
              <IconCircleCheck size={18} aria-hidden />
              <Text size="sm">{notice}</Text>
            </Group>
          )}
          {canWrite && (
            <Stack gap={4} align="flex-end">
              <Button variant="filled" type="submit" loading={busy === 'save'} disabled={!dirty || invalid || Boolean(busy) || offline.disabled} data-test-subj="einvoice-customer-save">
                {t('einvoicing.customer.save')}
              </Button>
              {offline.reason && <Text size="xs" c="dimmed">{offline.reason}</Text>}
            </Stack>
          )}
        </Stack>
      </form>
    </Stack>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Anchor, Button, Group, Loader, NativeSelect, Paper, Stack, Text, Title } from '@mantine/core'
import { IconLock } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { ApiError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { DecimalInput, ErrorAlert, Notice, notify } from '../../ui'
import { loadOverview, loadPolicy, savePolicy } from './cooperativeApi'
import { cooperativeErrorText, decimalValue, withholdingReferenceText } from './cooperativeModel'

const CHOICES = Object.freeze({
  cooperative_mode: ['off', 'on'],
  member_delivery_default: ['contribution', 'service'],
  member_invoice_mode: ['cooperative_issues', 'member_issues'],
  ristorno_withholding: ['off', 'on'],
  // both to be verified with the commercialista
  member_price_vat_mode: ['net', 'gross'],
  cooperative_vat_regime: ['unknown', 'special', 'ordinary'],
})
const AMOUNTS = Object.freeze(['share_nominal_value', 'share_value_min', 'share_value_max'])
const RATIOS = Object.freeze(['advance_max_ratio', 'prevalence_warning_ratio'])
const MONTHS = Object.freeze(['social_year_start_month'])
const FIELDS = Object.freeze([...Object.keys(CHOICES), ...AMOUNTS, ...RATIOS, ...MONTHS])
// the month the financial year starts on: 1-12
const monthValue = (text) => (/^\d{1,2}$/.test(String(text ?? '').trim()) && Number(text) >= 1 && Number(text) <= 12 ? String(Number(text)) : null)
const ratioValue = (text) => decimalValue(text, 2, { max: 1 })
// an amount of the statute: "" (none) or a positive amount
const statuteValue = (text) => (String(text ?? '').trim() === '' ? '' : decimalValue(text, 2))
const same = (left, right) => (left === null || left === '' ? '' : Number(left)) === (right === null || right === '' ? '' : Number(right))

// The `cooperative` section of the administrative rules, read by the STAFF (GET), saved by the ADMINS
// (cooperative.policy) with a PATCH of the changed fields; 400 `invalid_policy` puts each message on
// its field. A field the server does not send (an older backend) is neither shown, checked nor sent.
// onSaved() after a saved PATCH.
export default function CooperativePolicyPanel({ user, onSaved }) {
  if (!can(user, 'purchases.write')) return null
  return <Policy canWrite={can(user, 'cooperative.policy')} onSaved={onSaved} />
}

function Policy({ canWrite, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [saved, setSaved] = useState(null)
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [saving, setSaving] = useState(false)
  // the source of the withholding's rate in force, from the overview, read once the withholding is on
  // (undefined: not read yet)
  const [reference, setReference] = useState(undefined)
  const mounted = useRef(true)

  const apply = (data) => {
    setSaved(data)
    setForm(Object.fromEntries(FIELDS.map((field) => [field, data[field] === null || data[field] === undefined ? '' : String(data[field])])))
  }

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const data = await loadPolicy()
      if (mounted.current) apply(data)
    } catch (err) {
      if (mounted.current) setLoadError(cooperativeErrorText(t, err, 'cooperative.policy.load_failed'))
    }
  }, [t])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  const withholdingOn = form?.ristorno_withholding === 'on'
  const referenceRead = reference !== undefined
  useEffect(() => {
    if (!withholdingOn || referenceRead) return undefined
    const request = new AbortController()
    loadOverview({ signal: request.signal })
      .then((data) => setReference(data?.ristorno_withholding_reference ?? null))
      .catch((failure) => {
        if (failure?.name !== 'AbortError') setReference({ error: failure })
      })
    return () => request.abort()
  }, [withholdingOn, referenceRead])

  if (loadError && !saved) {
    return (
      <ErrorAlert error={loadError} data-test-subj="policy-cooperative-error">
        <Button mt="xs" size="xs" variant="outline" color="red" onClick={load} data-test-subj="policy-cooperative-retry">{t('cooperative.retry')}</Button>
      </ErrorAlert>
    )
  }
  if (!saved || !form) return <Loader data-test-subj="policy-cooperative-loading" />

  const values = {}
  const invalid = {}
  const present = (field) => saved[field] !== undefined
  for (const field of Object.keys(CHOICES)) values[field] = form[field]
  for (const field of AMOUNTS) {
    values[field] = statuteValue(form[field])
    invalid[field] = values[field] === null
  }
  for (const field of RATIOS) {
    values[field] = ratioValue(form[field])
    invalid[field] = values[field] === null
  }
  for (const field of MONTHS) {
    values[field] = monthValue(form[field])
    invalid[field] = present(field) && values[field] === null
  }
  const order = values.share_value_min && values.share_value_max && Number(values.share_value_min) > Number(values.share_value_max)
  const nominalHigh = values.share_nominal_value && values.share_value_max && Number(values.share_nominal_value) > Number(values.share_value_max)
  const changes = {}
  for (const field of FIELDS) {
    if (invalid[field] || !present(field)) continue
    const value = values[field]
    if (Object.keys(CHOICES).includes(field) ? value !== saved[field] : !same(value, saved[field])) {
      changes[field] = value === '' ? null : MONTHS.includes(field) ? Number(value) : value
    }
  }
  const valid = !Object.values(invalid).some(Boolean) && !order && !nominalHigh
  const dirty = Object.keys(changes).length > 0
  const set = (key) => (value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    // a failed read of the rate is read again when the withholding is switched on again
    if (key === 'ristorno_withholding' && value === 'on' && reference?.error) setReference(undefined)
  }

  const save = async (event) => {
    event?.preventDefault?.()
    if (!dirty || !valid || !canWrite || offline.disabled || saving) return
    setSaving(true)
    setSaveError('')
    setFieldErrors({})
    try {
      apply(await savePolicy(changes))
      notify.success(t('cooperative.policy.saved'), null, { 'data-test-subj': 'policy-cooperative-saved' })
      onSaved?.()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_policy') setFieldErrors(err.data?.errors ?? {})
      setSaveError(cooperativeErrorText(t, err, 'cooperative.policy.save_failed'))
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  const serverError = (field) => (fieldErrors[field] ? [].concat(fieldErrors[field]).join(' ') : null)
  let withholdingHelp = null
  if (!withholdingOn) withholdingHelp = t('cooperative.policy.ristorno_withholding_off_help')
  else if (reference === undefined) withholdingHelp = null
  else if (reference?.error) withholdingHelp = null
  else if (reference === null) withholdingHelp = t('cooperative.policy.withholding_reference_missing')
  else if (reference) {
    withholdingHelp = (
      <span data-test-subj="policy-cooperative-withholding-reference">
        {withholdingReferenceText(t, reference)}
        {reference.source_url && <> · <Anchor href={reference.source_url} target="_blank" rel="noopener noreferrer" size="xs">{t('cooperative.ristorni.source')}</Anchor></>}
      </span>
    )
  }
  const select = (field, description = t(`cooperative.policy.${field}_help`)) => (
    <NativeSelect key={field} label={t(`cooperative.policy.${field}`)} description={description} error={serverError(field)}
      data={CHOICES[field].map((value) => ({ value, label: t(`cooperative.policy.${field}_${value}`) }))} value={form[field]}
      disabled={!canWrite} onChange={(event) => set(field)(event.currentTarget.value)} data-test-subj={`policy-cooperative-${field}`} />
  )
  const number = (field, { error, unit } = {}) => (
    <DecimalInput key={field} label={t(`cooperative.policy.${field}`)} description={t(`cooperative.policy.${field}_help`)} unit={unit}
      error={error || serverError(field) || (invalid[field] ? t('cooperative.policy.invalid_number') : null)}
      value={form[field]} disabled={!canWrite} onChange={set(field)} data-test-subj={`policy-cooperative-${field}`} />
  )

  return (
    <Paper withBorder p="lg" data-test-subj="policy-cooperative-panel">
      <form onSubmit={save} noValidate>
        <Stack gap="md">
          <div>
            <Title order={2} size="h4">{t('cooperative.policy.title')}</Title>
            <Text size="sm" c="dimmed">{t('cooperative.policy.description')}</Text>
          </div>
          {!canWrite && (
            <Group gap="xs" data-test-subj="policy-cooperative-read-only">
              <IconLock size={16} aria-hidden />
              <Text size="sm">{t('cooperative.policy.read_only')}</Text>
            </Group>
          )}
          {select('cooperative_mode')}
          {select('member_delivery_default')}
          {select('member_invoice_mode')}
          {number('share_nominal_value', { unit: '€', error: nominalHigh ? t('cooperative.policy.nominal_above_max') : undefined })}
          {number('share_value_min', { unit: '€', error: order ? t('cooperative.policy.min_above_max') : undefined })}
          {number('share_value_max', { unit: '€' })}
          {number('advance_max_ratio')}
          {select('ristorno_withholding', withholdingHelp)}
          {withholdingOn && reference?.error && (
            <ErrorAlert error={t('cooperative.policy.withholding_reference_failed')} onRetry={() => setReference(undefined)}
              data-test-subj="policy-cooperative-withholding-reference-error" />
          )}
          {number('prevalence_warning_ratio')}
          {present('social_year_start_month') && number('social_year_start_month', {
            error: invalid.social_year_start_month ? t('cooperative.policy.invalid_month') : undefined })}
          <Stack gap={4}>
            <Title order={3} size="h5">{t('cooperative.policy.vat_title')}</Title>
            <Text size="xs" c="dimmed">{t('cooperative.policy.vat_note')}</Text>
          </Stack>
          {present('member_price_vat_mode') && select('member_price_vat_mode')}
          {present('cooperative_vat_regime') && select('cooperative_vat_regime')}
          {present('cooperative_vat_regime') && form.cooperative_vat_regime === 'unknown' && (
            <Notice tone="warning" title={t('cooperative.policy.cooperative_vat_regime_unknown_warning')} data-test-subj="policy-cooperative-vat-regime-unknown" />
          )}
          <ErrorAlert error={saveError} data-test-subj="policy-cooperative-save-error" />
          <Group justify="space-between" align="center">
            <Text size="xs" c="dimmed">
              {saved.updated_by_username ? t('cooperative.policy.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username }) : t('cooperative.policy.never_updated')}
            </Text>
            {canWrite && (
              <OnlineOnly>
                <Button variant="filled" type="submit" loading={saving} disabled={!dirty || !valid} data-test-subj="policy-cooperative-save">{t('cooperative.policy.save')}</Button>
              </OnlineOnly>
            )}
          </Group>
        </Stack>
      </form>
    </Paper>
  )
}

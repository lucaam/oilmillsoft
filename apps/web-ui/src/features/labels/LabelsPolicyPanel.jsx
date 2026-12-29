import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Loader, NativeSelect, Paper, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconLock } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { ApiError, describeError } from '../../lib/api'
import { apiDecimal, formatDateTime } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { DecimalInput, ErrorAlert, notify } from '../../ui'
import { loadPolicy, savePolicy } from './labelsApi'

const MODES = Object.freeze(['lot_only', 'full'])
const months = (text) => (/^\d{1,3}$/.test(String(text).trim()) && Number(text) >= 1 && Number(text) <= 120 ? Number(text) : null)
// the least height of the figures of the nominal quantity (mm, 2 decimals, 0.50-20.00), empty: no check
const digitMm = (text) => {
  const value = apiDecimal(text)
  if (value === '') return ''
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(value) || Number(value) < 0.5 || Number(value) > 20) return null
  const [whole, fraction = ''] = value.split('.')
  return `${whole}.${fraction.padEnd(2, '0')}`
}

// The `labels` section of the administrative rules: the proposed best-before date (a practice,
// never a legal limit), its warning (never a refusal), the label of a third party's lot, the
// least height of the figures of the nominal quantity (a warning only). Read by GET
// /admin-policy/labels/ (STAFF), saved with a PATCH of what changed by can(user, 'labels.policy')
// (400 `invalid_policy` with the errors per field); onSaved() after a PATCH the server accepted.
export default function LabelsPolicyPanel({ user, onSaved }) {
  if (!can(user, 'labels.write')) return null
  return <Policy canWrite={can(user, 'labels.policy')} onSaved={onSaved} />
}

function Policy({ canWrite, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [saved, setSaved] = useState(null)
  const [form, setForm] = useState({ tmc_default_months: '', tmc_warning_months: '', third_party_label_mode: 'lot_only', label_quantity_min_digit_mm: '' })
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const mounted = useRef(true)

  const apply = (data) => {
    setSaved(data)
    setForm({ tmc_default_months: String(data.tmc_default_months), tmc_warning_months: String(data.tmc_warning_months),
      third_party_label_mode: data.third_party_label_mode, label_quantity_min_digit_mm: data.label_quantity_min_digit_mm ?? '' })
  }

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const data = await loadPolicy()
      if (mounted.current) apply(data)
    } catch (err) {
      if (mounted.current) setLoadError(describeError(err, t('labels.policy.load_failed')))
    }
  }, [t])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  if (loadError && !saved) {
    return (
      <ErrorAlert error={loadError} data-test-subj="policy-labels-error">
        <Button mt="xs" size="xs" variant="outline" color="red" onClick={load} data-test-subj="policy-labels-retry">{t('labels.retry')}</Button>
      </ErrorAlert>
    )
  }
  if (!saved) return <Loader size="md" data-test-subj="policy-labels-loading" />

  const proposed = months(form.tmc_default_months)
  const warning = months(form.tmc_warning_months)
  const order = proposed !== null && warning !== null && warning < proposed
  const changes = {}
  if (proposed !== null && proposed !== saved.tmc_default_months) changes.tmc_default_months = proposed
  if (warning !== null && warning !== saved.tmc_warning_months) changes.tmc_warning_months = warning
  if (form.third_party_label_mode !== saved.third_party_label_mode) changes.third_party_label_mode = form.third_party_label_mode
  const digits = digitMm(form.label_quantity_min_digit_mm)
  if (digits !== null && digits !== (saved.label_quantity_min_digit_mm ?? '')) changes.label_quantity_min_digit_mm = digits === '' ? null : digits
  const valid = proposed !== null && warning !== null && !order && digits !== null
  const dirty = Object.keys(changes).length > 0
  const set = (key) => (value) => setForm((previous) => ({ ...previous, [key]: value }))
  const fieldError = (key) => {
    const value = fieldErrors[key]
    if (!value) return null
    return Array.isArray(value) ? value.join(' ') : String(value)
  }

  const save = async (event) => {
    event?.preventDefault?.()
    if (!dirty || !valid || !canWrite || offline.disabled) return
    setSaving(true)
    setSaveError('')
    setFieldErrors({})
    try {
      apply(await savePolicy(changes))
      notify.success(t('labels.policy.saved'), null, { 'data-test-subj': 'policy-labels-saved' })
      onSaved?.()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_policy') setFieldErrors(err.data?.errors ?? {})
      setSaveError(describeError(err, t('labels.policy.save_failed')))
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  return (
    <Paper withBorder p="lg" data-test-subj="policy-labels-panel">
      <form onSubmit={save} noValidate>
        <Stack gap="md">
          <div>
            <Title order={2} size="h4">{t('labels.policy.title')}</Title>
            <Text size="sm" c="dimmed">{t('labels.policy.description')}</Text>
          </div>
          {!canWrite && (
            <Group gap="xs" data-test-subj="policy-labels-read-only">
              <IconLock size={16} aria-hidden />
              <Text size="sm">{t('labels.policy.read_only')}</Text>
            </Group>
          )}
          <TextInput
            type="number"
            min={1}
            max={120}
            label={t('labels.policy.tmc_default_months')}
            description={t('labels.policy.tmc_default_help')}
            rightSection={<Text size="xs" c="dimmed">{t('labels.policy.months')}</Text>}
            rightSectionWidth={56}
            value={form.tmc_default_months}
            onChange={(event) => set('tmc_default_months')(event.currentTarget.value)}
            error={proposed === null ? true : fieldError('tmc_default_months')}
            disabled={!canWrite}
            data-test-subj="policy-labels-tmc_default_months"
          />
          <TextInput
            type="number"
            min={1}
            max={120}
            label={t('labels.policy.tmc_warning_months')}
            description={t('labels.policy.tmc_warning_help')}
            rightSection={<Text size="xs" c="dimmed">{t('labels.policy.months')}</Text>}
            rightSectionWidth={56}
            value={form.tmc_warning_months}
            onChange={(event) => set('tmc_warning_months')(event.currentTarget.value)}
            error={order ? t('labels.policy.warning_before_default') : (warning === null ? true : fieldError('tmc_warning_months'))}
            disabled={!canWrite}
            data-test-subj="policy-labels-tmc_warning_months"
          />
          <NativeSelect
            label={t('labels.policy.third_party_label_mode')}
            description={t('labels.policy.third_party_help')}
            data={MODES.map((mode) => ({ value: mode, label: t(`labels.policy.mode_${mode}`) }))}
            value={form.third_party_label_mode}
            onChange={(event) => set('third_party_label_mode')(event.currentTarget.value)}
            error={fieldError('third_party_label_mode')}
            disabled={!canWrite}
            data-test-subj="policy-labels-third_party_label_mode"
          />
          <DecimalInput
            label={t('labels.policy.label_quantity_min_digit_mm')}
            description={t('labels.policy.quantity_digits_help')}
            unit="mm"
            value={form.label_quantity_min_digit_mm}
            onChange={set('label_quantity_min_digit_mm')}
            error={digits === null ? t('labels.policy.quantity_digits_invalid') : fieldError('label_quantity_min_digit_mm')}
            disabled={!canWrite}
            data-test-subj="policy-labels-label_quantity_min_digit_mm"
          />
          {saveError && <ErrorAlert error={saveError} data-test-subj="policy-labels-save-error" />}
          <Group justify="space-between" align="center" wrap="wrap">
            <Text size="xs" c="dimmed">
              {saved.updated_by_username ? t('labels.policy.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username }) : t('labels.policy.never_updated')}
            </Text>
            {canWrite && (
              <OnlineOnly>
                <Button variant="filled" type="submit" loading={saving} disabled={!dirty || !valid} data-test-subj="policy-labels-save">{t('labels.policy.save')}</Button>
              </OnlineOnly>
            )}
          </Group>
        </Stack>
      </form>
    </Paper>
  )
}

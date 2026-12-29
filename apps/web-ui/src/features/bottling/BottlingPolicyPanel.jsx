import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Code, Group, Paper, Skeleton, Stack, Switch, Text, TextInput, Title } from '@mantine/core'
import { IconLock, IconRefresh } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import { apiDecimal, formatDateTime, toNumber } from '../../lib/format'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { DecimalInput, ErrorAlert, notify } from '../../ui'
import { bottlingErrorText, lotFormatProblem, renderLotCode } from './bottlingModel'

// The `bottling` section of the administrative rules: the lot format with the preview of the next
// lot, the packaged limits, the density range of a TL, the automatic close of a request, TL or TL1
// by default. Read by GET /admin-policy/bottling/ (STAFF), saved with a PATCH of what changed by
// can(user, 'bottling.policy'); 400 `invalid_lot_format` or `invalid_policy` show each message on
// its field; onSaved() after a PATCH the server accepted.
const FIELDS = ['lot_format', 'packaged_max_liters', 'packaged_max_liters_catering', 'bottling_density_min', 'bottling_density_max',
  'bottling_autoclose', 'bottling_default_labelled']
const DECIMALS = { packaged_max_liters: 2, packaged_max_liters_catering: 2, bottling_density_min: 4, bottling_density_max: 4 }

const pick = (policy) => Object.fromEntries(FIELDS.map((field) => [field, policy?.[field]]))
const decimalOk = (value, places) => new RegExp(`^\\d+(\\.\\d{1,${places}})?$`).test(apiDecimal(value)) && toNumber(apiDecimal(value)) > 0

function Section({ title, description, children }) {
  return (
    <Stack gap="xs">
      <Title order={3} size="h5">{title}</Title>
      {description && <Text size="sm" c="dimmed">{description}</Text>}
      {children}
    </Stack>
  )
}

export default function BottlingPolicyPanel({ user, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const editable = can(user, 'bottling.policy')
  const [policy, setPolicy] = useState(null)
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})
  const busyRef = useRef(false)

  const load = useCallback(async (signal) => {
    setLoadError(null)
    try {
      const data = await apiFetch('/admin-policy/bottling/', { signal })
      setPolicy(data)
      setForm(pick(data))
    } catch (failure) {
      if (failure?.name === 'AbortError') return
      setLoadError(bottlingErrorText(t, failure, 'bottling.policy.load_failed'))
    }
  }, [t])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])

  const set = (field) => (value) => {
    setForm((previous) => ({ ...previous, [field]: value }))
    setFieldErrors((previous) => ({ ...previous, [field]: null }))
    setSaveError(null)
  }

  const normalized = (field, value) => (field in DECIMALS ? apiDecimal(value) : value)
  const changes = policy && form ? Object.fromEntries(FIELDS
    .filter((field) => (field in DECIMALS ? toNumber(normalized(field, form[field])) !== toNumber(policy[field]) || !decimalOk(form[field], DECIMALS[field]) : form[field] !== policy[field]))
    .map((field) => [field, normalized(field, form[field])])) : {}
  const dirty = Object.keys(changes).length > 0
  const lotProblem = form ? lotFormatProblem(form.lot_format) : null
  const localErrors = form ? Object.fromEntries(Object.entries(DECIMALS)
    .filter(([field, places]) => !decimalOk(form[field], places))
    .map(([field, places]) => [field, t('bottling.policy.decimal_invalid', { places })])) : {}
  const errorOf = (field) => {
    const value = fieldErrors?.[field] ?? (field === 'lot_format' && lotProblem ? t(lotProblem) : localErrors[field])
    if (!value) return null
    return Array.isArray(value) ? value.join(' ') : String(value)
  }
  const valid = !lotProblem && Object.keys(localErrors).length === 0
  const nextLot = policy?.next_lot
  const preview = form && !lotProblem && nextLot ? renderLotCode(form.lot_format.trim(), nextLot.year, nextLot.number) : null

  const save = async (event) => {
    event?.preventDefault?.()
    if (busyRef.current || !editable || !dirty || !valid) return
    busyRef.current = true
    setBusy(true)
    setSaveError(null)
    setFieldErrors({})
    try {
      const data = await apiFetch('/admin-policy/bottling/', { method: 'PATCH', body: changes })
      setPolicy(data)
      setForm(pick(data))
      notify.success(t('bottling.policy.saved'), null, { 'data-test-subj': 'policy-bottling-saved' })
      onSaved?.()
    } catch (failure) {
      const errors = failure?.data?.errors
      if (['invalid_policy', 'invalid_lot_format'].includes(failure?.code) && errors && typeof errors === 'object') setFieldErrors(errors)
      setSaveError(bottlingErrorText(t, failure, 'bottling.policy.save_failed'))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const disabled = !editable || busy
  const decimalField = (field, subject, unit) => (
    <DecimalInput
      label={t(`bottling.policy.${field}`)}
      unit={unit}
      value={form[field] ?? ''}
      onChange={set(field)}
      error={errorOf(field)}
      disabled={disabled}
      data-test-subj={subject}
    />
  )

  return (
    <Paper withBorder p="lg" data-test-subj="policy-bottling">
      <Stack gap="md">
        <div>
          <Title order={2} size="h4">{t('bottling.policy.title')}</Title>
          <Text size="sm" c="dimmed">{t('bottling.policy.description')}</Text>
        </div>
        {loadError && (
          <ErrorAlert error={loadError} data-test-subj="policy-bottling-error">
            <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={() => load()} data-test-subj="policy-bottling-retry">
              {t('bottling.retry')}
            </Button>
          </ErrorAlert>
        )}
        {!form && !loadError && <Skeleton height={160} data-test-subj="policy-bottling-loading" />}
        {form && (
          <form onSubmit={save} noValidate>
            <Stack gap="lg">
              {!editable && (
                <Group gap="xs" data-test-subj="policy-bottling-readonly">
                  <IconLock size={16} aria-hidden />
                  <Text size="sm">{t('bottling.policy.read_only')}</Text>
                </Group>
              )}
              <Section title={t('bottling.policy.lot_title')} description={t('bottling.policy.lot_help')}>
                <TextInput
                  label={t('bottling.policy.lot_format')}
                  description={t('bottling.policy.lot_format_help')}
                  maxLength={40}
                  value={form.lot_format ?? ''}
                  onChange={(event) => set('lot_format')(event.currentTarget.value)}
                  error={errorOf('lot_format')}
                  disabled={disabled}
                  data-test-subj="policy-bottling-lot-format"
                />
                <Text size="sm" data-test-subj="policy-bottling-next-lot">
                  {preview ? <>{t('bottling.policy.next_lot')} <Code>{preview}</Code></> : t('bottling.policy.next_lot_none')}
                </Text>
              </Section>
              <Section title={t('bottling.policy.packaged_title')} description={t('bottling.policy.packaged_help')}>
                {decimalField('packaged_max_liters', 'policy-bottling-max-liters', 'L')}
                {decimalField('packaged_max_liters_catering', 'policy-bottling-max-catering', 'L')}
              </Section>
              <Section title={t('bottling.policy.density_title')} description={t('bottling.policy.density_help')}>
                {decimalField('bottling_density_min', 'policy-bottling-density-min', 'kg/L')}
                {decimalField('bottling_density_max', 'policy-bottling-density-max', 'kg/L')}
              </Section>
              <Section title={t('bottling.policy.flow_title')} description={t('bottling.policy.flow_help')}>
                <Switch
                  label={t('bottling.policy.bottling_autoclose')}
                  checked={Boolean(form.bottling_autoclose)}
                  onChange={(event) => set('bottling_autoclose')(event.currentTarget.checked)}
                  disabled={disabled}
                  data-test-subj="policy-bottling-autoclose"
                />
                <Switch
                  label={t('bottling.policy.bottling_default_labelled')}
                  description={t('bottling.policy.labelled_help')}
                  checked={Boolean(form.bottling_default_labelled)}
                  onChange={(event) => set('bottling_default_labelled')(event.currentTarget.checked)}
                  disabled={disabled}
                  data-test-subj="policy-bottling-labelled"
                />
              </Section>
              <ErrorAlert error={saveError} data-test-subj="policy-bottling-save-error" />
              {policy?.updated_at && (
                <Text size="xs" c="dimmed">{policy.updated_by ? t('bottling.policy.updated', { date: formatDateTime(policy.updated_at), user: policy.updated_by }) : t('bottling.policy.updated_no_author', { date: formatDateTime(policy.updated_at) })}</Text>
              )}
              {editable && (
                <Stack gap={4} align="flex-start">
                  <Button variant="filled" type="submit" loading={busy} disabled={!dirty || !valid || offline.disabled} data-test-subj="policy-bottling-save">
                    {t('bottling.policy.save')}
                  </Button>
                  {offline.reason && <Text size="xs" c="dimmed">{offline.reason}</Text>}
                </Stack>
              )}
            </Stack>
          </form>
        )}
      </Stack>
    </Paper>
  )
}

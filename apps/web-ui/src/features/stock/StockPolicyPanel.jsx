import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, NativeSelect, Paper, Skeleton, Stack, Switch, Text, Title } from '@mantine/core'
import { IconLock, IconRefresh } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { ErrorAlert, notify } from '../../ui'
import { stockErrorText } from './stockFormat'

// The `stock` section of the administrative rules: default milling destination, tanks with
// several owners (warn or block), tanks with oil of another origin (confirm or only warn), who
// adjusts the stock, molenda only into a tank, the SIAN term of a mill without broadband.
// Read by GET /admin-policy/stock/, saved with a PATCH of the fields that changed (the audit says
// what changed) by can(user, 'stock.admin'); read-only otherwise. 400 `invalid_policy` with
// `errors: {field: message}` shows each message on its field. onSaved() after a saved PATCH: the
// page reloads the user, whose `policy_roles` may have changed.
const FIELDS = ['default_milling_destination', 'multi_owner_tank_policy', 'mixed_origin_tank_policy', 'stock_adjustment_roles', 'molenda_tank_required',
  'sian_no_broadband']

const pick = (policy) => Object.fromEntries(FIELDS.map((field) => [field, policy?.[field]]))
const fieldError = (errors, field) => {
  const value = errors?.[field]
  if (!value) return null
  return Array.isArray(value) ? value.join(' ') : String(value)
}

function Section({ title, description, children }) {
  return (
    <Stack gap="xs">
      <Title order={3} size="h5">{title}</Title>
      {description && <Text size="sm" c="dimmed">{description}</Text>}
      {children}
    </Stack>
  )
}

export default function StockPolicyPanel({ user, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const editable = can(user, 'stock.admin')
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
      const data = await apiFetch('/admin-policy/stock/', { signal })
      setPolicy(data)
      setForm(pick(data))
    } catch (failure) {
      if (failure?.name === 'AbortError') return
      setLoadError(stockErrorText(t, failure, 'stock.policy.load_failed'))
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

  const changes = policy && form ? Object.fromEntries(FIELDS.filter((field) => form[field] !== policy[field]).map((field) => [field, form[field]])) : {}
  const dirty = Object.keys(changes).length > 0

  const save = async (event) => {
    event?.preventDefault?.()
    if (busyRef.current || !editable || !dirty) return
    busyRef.current = true
    setBusy(true)
    setSaveError(null)
    setFieldErrors({})
    try {
      const data = await apiFetch('/admin-policy/stock/', { method: 'PATCH', body: changes })
      setPolicy(data)
      setForm(pick(data))
      notify.success(t('stock.policy.saved'), null, { 'data-test-subj': 'policy-stock-saved' })
      onSaved?.()
    } catch (failure) {
      const errors = failure?.data?.errors
      if (failure?.code === 'invalid_policy' && errors && typeof errors === 'object') setFieldErrors(errors)
      setSaveError(stockErrorText(t, failure, 'stock.policy.save_failed'))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const disabled = !editable || busy
  const select = (field, subject, options) => (
    <NativeSelect
      label={t(`stock.policy.${field}`)}
      value={form[field] ?? ''}
      onChange={(event) => set(field)(event.currentTarget.value)}
      data={options.map((value) => ({ value, label: t(`stock.policy.${field}_${value}`) }))}
      disabled={disabled}
      error={fieldError(fieldErrors, field)}
      data-test-subj={subject}
    />
  )
  const toggle = (field, subject) => (
    <Switch
      label={t(`stock.policy.${field}`)}
      checked={Boolean(form[field])}
      onChange={(event) => set(field)(event.currentTarget.checked)}
      disabled={disabled}
      error={fieldError(fieldErrors, field)}
      data-test-subj={subject}
    />
  )

  return (
    <Paper withBorder p="lg" data-test-subj="policy-stock">
      <Stack gap="md">
        <div>
          <Title order={2} size="h4">{t('stock.policy.title')}</Title>
          <Text size="sm" c="dimmed">{t('stock.policy.description')}</Text>
        </div>
        {loadError && (
          <ErrorAlert error={loadError} data-test-subj="policy-stock-error">
            <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={() => load()} data-test-subj="policy-stock-retry">
              {t('stock.retry')}
            </Button>
          </ErrorAlert>
        )}
        {!form && !loadError && <Skeleton height={160} data-test-subj="policy-stock-loading" />}
        {form && (
          <form onSubmit={save} noValidate>
            <Stack gap="lg">
              {!editable && (
                <Group gap="xs" data-test-subj="policy-stock-readonly">
                  <IconLock size={16} aria-hidden />
                  <Text size="sm">{t('stock.policy.read_only')}</Text>
                </Group>
              )}
              <Section title={t('stock.policy.milling_title')} description={t('stock.policy.milling_help')}>
                {select('default_milling_destination', 'policy-stock-default-destination', ['t0a', 't0b'])}
              </Section>
              <Section title={t('stock.policy.tanks_title')} description={t('stock.policy.tanks_help')}>
                {select('multi_owner_tank_policy', 'policy-stock-multi-owner', ['warn', 'block'])}
                {select('mixed_origin_tank_policy', 'policy-stock-mixed-origin', ['confirm', 'warn'])}
                {toggle('molenda_tank_required', 'policy-stock-molenda-tank')}
              </Section>
              <Section title={t('stock.policy.sian_title')} description={t('stock.policy.sian_help', { days: policy?.sian_reg_days ?? 6 })}>
                {toggle('sian_no_broadband', 'policy-stock-no-broadband')}
                <Text size="xs" c="dimmed" data-test-subj="policy-stock-sian-term">{t('stock.policy.sian_term', { days: policy?.sian_reg_days ?? 6 })}</Text>
              </Section>
              <Section title={t('stock.policy.roles_title')} description={t('stock.policy.roles_help')}>
                {select('stock_adjustment_roles', 'policy-stock-adjust-roles', ['admins', 'staff'])}
              </Section>
              <ErrorAlert error={saveError} data-test-subj="policy-stock-save-error" />
              {policy?.updated_at && (
                <Text size="xs" c="dimmed" data-test-subj="policy-stock-updated">
                  {policy.updated_by ? t('stock.policy.updated', { date: formatDateTime(policy.updated_at), user: policy.updated_by }) : t('stock.policy.updated_no_author', { date: formatDateTime(policy.updated_at) })}
                </Text>
              )}
              {editable && (
                <Stack gap={4} align="flex-start">
                  <Button variant="filled" type="submit" loading={busy} disabled={!dirty || offline.disabled} data-test-subj="policy-stock-save">
                    {t('stock.policy.save')}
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

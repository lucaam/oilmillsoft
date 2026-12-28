import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Loader, Paper, SimpleGrid, Stack, Switch, Text, TextInput, Title } from '@mantine/core'
import { IconCircleCheck, IconLock } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { ApiError, apiFetch, describeError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { ErrorAlert } from '../../ui'
import { POLICY_PATH } from './einvoicingApi'
import RetryButton from './RetryButton'

// the fields a PATCH may carry: never `adapters` nor `rt_adapters` (read-only: 400 invalid_policy)
const FIELDS = Object.freeze(['einvoice_adapter', 'rt_adapter', 'einvoice_retention_years', 'bollo_charged_to_customer'])
// the names of the adapters that exist, as the server lists them (wave G), or null
const namesOf = (value) => (Array.isArray(value) && value.length ? value.filter((name) => typeof name === 'string') : null)
const toForm = (data) => ({
  einvoice_adapter: data.einvoice_adapter ?? '',
  rt_adapter: data.rt_adapter ?? '',
  einvoice_retention_years: data.einvoice_retention_years === null || data.einvoice_retention_years === undefined ? '' : String(data.einvoice_retention_years),
  bollo_charged_to_customer: Boolean(data.bollo_charged_to_customer),
})

// The `einvoicing` section of the administrative rules: the e-invoice adapter (`manual_xml_v1`:
// the office downloads the XML and uploads it to the SdI), the cash register's (`manual`), the
// retention years of the files and the stamp duty charged to the customer. The server validates
// the adapter names (400 `invalid_policy` with the errors per field) and names those that exist
// (`adapters`, `rt_adapters`: read-only, never sent back). The mill's own fiscal data stay in the
// settings. Props: { user, onSaved } (onSaved() after a PATCH accepted); the tab
// `admin-policies-tab-einvoicing` of AdminPoliciesPage.
export default function EInvoicingPolicyPanel({ user, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const canWrite = can(user, 'einvoicing.policy')
  const [saved, setSaved] = useState(null)
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  const mounted = useRef(true)
  const busyRef = useRef(false)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const data = await apiFetch(POLICY_PATH)
      if (!mounted.current) return
      setSaved(data)
      setForm(toForm(data))
    } catch (err) {
      if (mounted.current) setLoadError(describeError(err, t('einvoicing.policy.load_failed')))
    }
  }, [t])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  if (loadError && !saved) return <ErrorAlert error={loadError} data-test-subj="policy-einvoicing-error">
        <RetryButton onClick={load} testSubj="policy-einvoicing-retry" label={t('einvoicing.retry')} />
      </ErrorAlert>
  if (!saved || !form) return <Loader data-test-subj="policy-einvoicing-loading" />

  const initial = toForm(saved)
  const changes = {}
  const localErrors = {}
  for (const field of FIELDS) {
    if (form[field] === initial[field]) continue
    if (field === 'einvoice_retention_years') {
      const value = String(form[field]).trim()
      if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 30) localErrors[field] = t('einvoicing.policy.invalid_years')
      else changes[field] = Number(value)
    } else if (field === 'bollo_charged_to_customer') {
      changes[field] = form[field]
    } else if (!form[field].trim()) {
      localErrors[field] = t('einvoicing.policy.adapter_required')
    } else {
      changes[field] = form[field].trim()
    }
  }
  const dirty = Object.keys(changes).length > 0
  const invalid = Object.keys(localErrors).length > 0
  const set = (field, value) => {
    setForm((previous) => ({ ...previous, [field]: value }))
    setErrors((previous) => ({ ...previous, [field]: undefined }))
    setJustSaved(false)
  }

  const save = async (event) => {
    event?.preventDefault?.()
    if (busyRef.current || !dirty || invalid || !canWrite || offline.disabled) return
    busyRef.current = true
    setSaving(true)
    setSaveError('')
    setErrors({})
    setJustSaved(false)
    try {
      const data = await apiFetch(POLICY_PATH, { method: 'PATCH', body: changes })
      if (!mounted.current) return
      setSaved(data)
      setForm(toForm(data))
      setJustSaved(true)
      onSaved?.()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_policy') setErrors(err.data?.errors ?? {})
      if (mounted.current) setSaveError(describeError(err, t('einvoicing.policy.save_failed')))
    } finally {
      busyRef.current = false
      if (mounted.current) setSaving(false)
    }
  }

  // the adapter's help, with the names of those that exist (read-only, from the server)
  const adapterHelp = (help, names, testSubj) => (names ? (
    <>
      {help}{' '}
      <span data-test-subj={testSubj}>{t('einvoicing.policy.available', { names: names.join(', ') })}</span>
    </>
  ) : help)
  const message = (field) => errors[field] || localErrors[field] || null

  return (
    <Paper withBorder p="lg" data-test-subj="policy-einvoicing-panel">
      <form onSubmit={save}>
        <Stack gap="md">
          <div>
            <Title order={2} size="h4">{t('einvoicing.policy.title')}</Title>
            <Text size="sm" c="dimmed">{t('einvoicing.policy.description')}</Text>
          </div>
          {!canWrite && (
            <Group gap={6} c="dimmed" data-test-subj="policy-einvoicing-read-only">
              <IconLock size={16} aria-hidden />
              <Text size="sm">{t('einvoicing.policy.read_only')}</Text>
            </Group>
          )}
          <SimpleGrid cols={{ base: 1, md: 3 }} spacing="lg">
            <TextInput label={t('einvoicing.policy.einvoice_adapter')} maxLength={32} value={form.einvoice_adapter} disabled={!canWrite}
              description={adapterHelp(t('einvoicing.policy.adapter_help'), namesOf(saved.adapters), 'policy-einvoicing-adapters')}
              error={message('einvoice_adapter')} onChange={(event) => set('einvoice_adapter', event.currentTarget.value)} data-test-subj="policy-einvoicing-adapter" />
            <TextInput label={t('einvoicing.policy.rt_adapter')} maxLength={32} value={form.rt_adapter} disabled={!canWrite}
              description={adapterHelp(t('einvoicing.policy.rt_adapter_help'), namesOf(saved.rt_adapters), 'policy-einvoicing-rt-adapters')}
              error={message('rt_adapter')} onChange={(event) => set('rt_adapter', event.currentTarget.value)} data-test-subj="policy-einvoicing-rt-adapter" />
            {/* whole years: a number field, so the browser offers the arrows */}
            <TextInput type="number" min={1} max={30} step={1} label={t('einvoicing.policy.einvoice_retention_years')} description={t('einvoicing.policy.retention_help')}
              value={form.einvoice_retention_years} disabled={!canWrite} error={message('einvoice_retention_years')}
              onChange={(event) => set('einvoice_retention_years', event.currentTarget.value)} data-test-subj="policy-einvoicing-retention" />
          </SimpleGrid>
          <Switch label={t('einvoicing.policy.bollo_label')} description={t('einvoicing.policy.bollo_help')} checked={form.bollo_charged_to_customer} disabled={!canWrite}
            error={message('bollo_charged_to_customer')} onChange={(event) => set('bollo_charged_to_customer', event.currentTarget.checked)} data-test-subj="policy-einvoicing-bollo" />
          <ErrorAlert error={saveError} data-test-subj="policy-einvoicing-save-error" />
          {justSaved && (
            <Group gap={6} c="green.8" data-test-subj="policy-einvoicing-saved">
              <IconCircleCheck size={18} aria-hidden />
              <Text size="sm">{t('einvoicing.policy.saved')}</Text>
            </Group>
          )}
          <Group justify="space-between" align="center" wrap="wrap">
            {saved.updated_at ? (
              <Text size="xs" c="dimmed" data-test-subj="policy-einvoicing-updated">
                {t('einvoicing.policy.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username || '—' })}
              </Text>
            ) : <span />}
            {canWrite && (
              <Button type="submit" loading={saving} disabled={!dirty || invalid || offline.disabled} data-test-subj="policy-einvoicing-save">
                {t('einvoicing.policy.save')}
              </Button>
            )}
          </Group>
          {offline.reason && <Text size="xs" c="dimmed">{offline.reason}</Text>}
        </Stack>
      </form>
    </Paper>
  )
}

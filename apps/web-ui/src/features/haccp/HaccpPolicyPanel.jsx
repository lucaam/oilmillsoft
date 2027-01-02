import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Checkbox, Group, List, Loader, Modal, Paper, SimpleGrid, Skeleton, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconLock } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { ApiError, apiFetch, describeError } from '../../lib/api'
import { formatDate, formatDateTime } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { DataTable, DecimalInput, ErrorAlert, StatusBadge, notify, useConfirmation } from '../../ui'
import { POLICY_PATH, RETENTION_PATH, errorText, loadRegisters, parseCelsius, registerPath } from './haccpApi'

const FIELDS = Object.freeze(['haccp_retention_years', 'haccp_expiry_warning_days', 'haccp_storage_min_celsius', 'haccp_storage_max_celsius'])
const SUBJECTS = Object.freeze({
  haccp_retention_years: 'policy-haccp-retention-years',
  haccp_expiry_warning_days: 'policy-haccp-expiry-days',
  haccp_storage_min_celsius: 'policy-haccp-storage-min',
  haccp_storage_max_celsius: 'policy-haccp-storage-max',
})

// The `haccp` section of the administrative rules, for the STAFF, saved by the ADMINS
// (haccp.policy): the retention years, the days of the reminder before a document expires, the
// storage room's thresholds (the mill's own values; empty: no check); the registers active or not
// with the frequency after which an active register without activity warns (switching an
// obligation off asks a confirmation); the retention report, counts only: nothing is ever deleted
// automatically. onSaved() after a PATCH of the section the server accepted.
export default function HaccpPolicyPanel({ user, onSaved }) {
  if (!can(user, 'haccp.write')) return null
  const canWrite = can(user, 'haccp.policy')
  return (
    <Stack gap="lg">
      <Policy canWrite={canWrite} onSaved={onSaved} />
      <Registers canWrite={canWrite} />
      {canWrite && <Retention />}
    </Stack>
  )
}

const toForm = (data) => Object.fromEntries(FIELDS.map((field) => [field, data[field] === null || data[field] === undefined ? '' : String(data[field])]))

function ReadOnly({ testSubj, children }) {
  return (
    <Group gap={6} c="dimmed" data-test-subj={testSubj}>
      <IconLock size={14} aria-hidden />
      <Text size="sm">{children}</Text>
    </Group>
  )
}

function Policy({ canWrite, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [saved, setSaved] = useState(null)
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const mounted = useRef(true)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const data = await apiFetch(POLICY_PATH)
      if (!mounted.current) return
      setSaved(data)
      setForm(toForm(data))
    } catch (err) {
      if (mounted.current) setLoadError(describeError(err, t('haccp.policy.load_failed')))
    }
  }, [t])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  if (loadError && !saved) {
    return (
      <ErrorAlert error={loadError} onRetry={load} retryTestSubj="policy-haccp-retry" data-test-subj="policy-haccp-error" />
    )
  }
  if (!saved || !form) return <Stack gap="xs" data-test-subj="policy-haccp-loading">{[0, 1, 2].map((row) => <Skeleton key={row} height={12} radius="sm" />)}</Stack>

  const initial = toForm(saved)
  const changes = {}
  const localErrors = {}
  for (const field of FIELDS) {
    if (form[field] === initial[field]) continue
    const value = form[field].trim()
    if (field.endsWith('_celsius')) {
      if (value === '') changes[field] = null
      else if (parseCelsius(value) === null) localErrors[field] = t('haccp.policy.invalid_celsius')
      else changes[field] = parseCelsius(value)
    } else if (!/^\d+$/.test(value)) {
      localErrors[field] = t('haccp.entry.invalid_number')
    } else {
      changes[field] = Number(value)
    }
  }
  const dirty = Object.keys(changes).length > 0 || Object.keys(localErrors).length > 0
  const set = (field) => (value) => {
    setForm((previous) => ({ ...previous, [field]: value }))
    setErrors((previous) => ({ ...previous, [field]: undefined }))
  }

  const save = async (event) => {
    event?.preventDefault?.()
    if (!dirty || !canWrite || offline.disabled || saving || Object.keys(localErrors).length > 0) return
    setSaving(true)
    setSaveError('')
    setErrors({})
    try {
      const data = await apiFetch(POLICY_PATH, { method: 'PATCH', body: changes })
      setSaved(data)
      setForm(toForm(data))
      notify.success(t('haccp.policy.saved'), null, { 'data-test-subj': 'policy-haccp-saved' })
      onSaved?.()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_policy') setErrors(err.data?.errors ?? {})
      setSaveError(describeError(err, t('haccp.policy.save_failed')))
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  const errorOf = (field) => errors[field] || localErrors[field] || undefined
  const whole = (field, max, help) => (
    <TextInput type="number" min={1} max={max} step={1} maw={320} label={t(`haccp.policy.${field}`)} description={help} value={form[field]} disabled={!canWrite}
      error={errorOf(field)} onChange={(event) => set(field)(event.currentTarget.value)} data-test-subj={SUBJECTS[field]} />
  )

  return (
    <Paper withBorder p="md" data-test-subj="policy-haccp-panel">
      <Title order={2} size="h4">{t('haccp.policy.title')}</Title>
      <Text size="sm" c="dimmed" mt={4} mb="md">{t('haccp.policy.description')}</Text>
      <form onSubmit={save} noValidate>
        <Stack gap="md">
          {!canWrite && <ReadOnly testSubj="policy-haccp-read-only">{t('haccp.policy.read_only')}</ReadOnly>}
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
            {whole('haccp_retention_years', 30, t('haccp.policy.retention_help'))}
            {whole('haccp_expiry_warning_days', 365, t('haccp.policy.expiry_help'))}
            {['haccp_storage_min_celsius', 'haccp_storage_max_celsius'].map((field) => (
              <DecimalInput key={field} allowNegative maw={320} label={t(`haccp.policy.${field}`)} description={t('haccp.policy.storage_help')} unit="°C" value={form[field]}
                disabled={!canWrite} error={errorOf(field)} onChange={set(field)} data-test-subj={SUBJECTS[field]} />
            ))}
          </SimpleGrid>
          <ErrorAlert error={saveError || null} data-test-subj="policy-haccp-save-error" />
          <Group justify="space-between" align="center" wrap="wrap">
            <Text size="xs" c="dimmed" data-test-subj="policy-haccp-updated">
              {saved.updated_by_username
                ? t('haccp.policy.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username })
                : t('haccp.policy.never_updated')}
            </Text>
            {canWrite && (
              <OnlineOnly>
                <Button variant="filled" type="submit" loading={saving} disabled={!dirty} data-test-subj="policy-haccp-save">{t('haccp.policy.save')}</Button>
              </OnlineOnly>
            )}
          </Group>
        </Stack>
      </form>
    </Paper>
  )
}

function Registers({ canWrite }) {
  const { t } = useTranslation()
  const [registers, setRegisters] = useState(null)
  const [drafts, setDrafts] = useState({})
  const [error, setError] = useState('')
  const [rowErrors, setRowErrors] = useState({})
  const [busy, setBusy] = useState(null)
  const [confirming, setConfirming] = useState(null) // the register whose obligation goes off
  // its «Disattiva» ignores a click for a moment: the second half of a double-click on «Salva»
  const confirmation = useConfirmation(confirming)
  const mounted = useRef(true)

  const load = useCallback(async () => {
    try {
      const data = await loadRegisters()
      if (!mounted.current) return
      setRegisters(data)
      setDrafts(Object.fromEntries(data.map((row) => [row.code, { is_active: row.is_active, frequency: row.expected_frequency_days ? String(row.expected_frequency_days) : '' }])))
      setError('')
    } catch (err) {
      if (mounted.current) setError(errorText(err, 'haccp.registers.load_failed'))
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  if (error && !registers) return <ErrorAlert error={error} data-test-subj="policy-haccp-registers-error" />
  if (!registers) return <Loader size="sm" />

  const changesOf = (row) => {
    const draft = drafts[row.code]
    const body = {}
    if (draft.is_active !== row.is_active) body.is_active = draft.is_active
    const frequency = draft.frequency.trim() === '' ? null : Number(draft.frequency)
    if (frequency !== (row.expected_frequency_days ?? null)) body.expected_frequency_days = frequency
    return body
  }
  const setDraft = (code, changes) => {
    setDrafts((previous) => ({ ...previous, [code]: { ...previous[code], ...changes } }))
    setRowErrors((previous) => ({ ...previous, [code]: undefined }))
  }

  const save = async (row, acknowledge = false) => {
    const body = changesOf(row)
    if (Object.keys(body).length === 0 || busy) return
    setBusy(row.code)
    try {
      await apiFetch(registerPath(row.id), { method: 'PATCH', body: acknowledge ? { ...body, acknowledge: true } : body })
      setConfirming(null)
      await load()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'confirmation_required') setConfirming(row)
      else setRowErrors((previous) => ({ ...previous, [row.code]: errorText(err, 'haccp.registers.save_failed') }))
    } finally {
      if (mounted.current) setBusy(null)
    }
  }

  const frequencyInvalid = (row) => drafts[row.code].frequency.trim() !== '' && !/^\d{1,4}$/.test(drafts[row.code].frequency.trim())
  const columns = [
    {
      field: 'name',
      name: t('haccp.registers.columns.name'),
      render: (name, row) => (
        <Stack gap={4}>
          <Text size="sm" fw={600}>{name}</Text>
          <Box><StatusBadge tone="neutral" variant={row.obligation === 'obligation' ? 'light' : 'outline'}>{t(`haccp.registers.obligation_${row.obligation}`)}</StatusBadge></Box>
          {rowErrors[row.code] && <Text size="xs" c="red" data-test-subj={`policy-haccp-register-error-${row.code}`}>{rowErrors[row.code]}</Text>}
        </Stack>
      ),
    },
    {
      name: t('haccp.registers.columns.active'),
      render: (row) => (
        <Checkbox label={drafts[row.code].is_active ? t('haccp.registers.active') : t('haccp.registers.inactive')} checked={drafts[row.code].is_active}
          disabled={!canWrite} onChange={(event) => setDraft(row.code, { is_active: event.currentTarget.checked })}
          data-test-subj={`policy-haccp-register-active-${row.code}`} />
      ),
    },
    {
      name: t('haccp.registers.columns.frequency'),
      render: (row) => (
        <TextInput type="number" min={1} max={3650} step={1} size="xs" w={140} value={drafts[row.code].frequency} disabled={!canWrite}
          error={frequencyInvalid(row)} placeholder={t('haccp.policy.no_frequency')} rightSection={<Text size="xs" c="dimmed">{t('haccp.policy.days')}</Text>}
          rightSectionWidth={52} aria-label={t('haccp.registers.columns.frequency')}
          onChange={(event) => setDraft(row.code, { frequency: event.currentTarget.value })} data-test-subj={`policy-haccp-register-frequency-${row.code}`} />
      ),
    },
  ]
  const actions = canWrite ? [{
    name: t('haccp.policy.save_register'),
    render: (row) => (
      <OnlineOnly showReason={false}>
        <Button size="xs" variant="light" disabled={Object.keys(changesOf(row)).length === 0 || frequencyInvalid(row)} loading={busy === row.code}
          onClick={() => save(row)} data-test-subj={`policy-haccp-register-save-${row.code}`}>
          {t('haccp.policy.save_register')}
        </Button>
      </OnlineOnly>
    ),
  }] : undefined

  return (
    <Paper withBorder p="md" data-test-subj="policy-haccp-registers">
      <Title order={2} size="h4">{t('haccp.policy.registers_title')}</Title>
      <Text size="sm" c="dimmed" mt={4} mb="md">{t('haccp.policy.registers_help')}</Text>
      <DataTable items={registers} columns={columns} actions={actions} itemId="code" searchable={false} stickyHeader={false}
        caption={t('haccp.policy.registers_title')} rowProps={(row) => ({ 'data-test-subj': `policy-haccp-register-${row.code}` })} />
      <Modal opened={Boolean(confirming)} onClose={() => setConfirming(null)} title={t('haccp.policy.confirm_title')}
        attributes={{ content: { 'data-test-subj': 'policy-haccp-confirm-modal' } }}>
        {confirming && (
          <Stack gap="md">
            <Text size="sm">{t('haccp.policy.confirm_message', { name: confirming.name })}</Text>
            <Group justify="flex-end" gap="sm">
              <Button variant="default" data-autofocus onClick={() => setConfirming(null)} data-test-subj="policy-haccp-confirm-cancel">{t('haccp.cancel')}</Button>
              <OnlineOnly>
                <Button variant="filled" color="red" loading={busy === confirming.code} disabled={!confirmation.armed} onClick={() => save(confirming, true)}
                  data-test-subj="policy-haccp-confirm">
                  {t('haccp.policy.confirm_off')}
                </Button>
              </OnlineOnly>
            </Group>
          </Stack>
        )}
      </Modal>
    </Paper>
  )
}

function Retention() {
  const { t } = useTranslation()
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    apiFetch(RETENTION_PATH).then((data) => { if (alive) setReport(data) }).catch((err) => { if (alive) setError(errorText(err, 'haccp.policy.retention_failed')) })
    return () => { alive = false }
  }, [])

  return (
    <Paper withBorder p="md" data-test-subj="policy-haccp-retention">
      <Title order={2} size="h4">{t('haccp.policy.retention_title')}</Title>
      <Text size="sm" c="dimmed" mt={4} mb="md">{t('haccp.policy.retention_report_help')}</Text>
      <ErrorAlert error={error || null} data-test-subj="policy-haccp-retention-error" />
      {!error && !report && <Loader size="sm" />}
      {report && (
        <Stack gap="xs">
          <Box data-test-subj="policy-haccp-retention-counts">
            <Text size="sm">{t('haccp.policy.retention_cutoff', { years: report.retention_years, date: formatDate(report.cutoff) })}</Text>
            <List size="sm">
              <List.Item>{t('haccp.policy.retention_entries', { count: report.entries })}</List.Item>
              <List.Item>{t('haccp.policy.retention_held', { count: report.held_by_open_non_conformities })}</List.Item>
              <List.Item>{t('haccp.policy.retention_ncs', { count: report.non_conformities })}</List.Item>
              <List.Item>{t('haccp.policy.retention_documents', { count: report.documents })}</List.Item>
            </List>
          </Box>
          <Text size="xs" c="dimmed">{t('haccp.policy.retention_no_purge')}</Text>
        </Stack>
      )}
    </Paper>
  )
}

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Anchor, Box, Button, Flex, Group, Loader, NativeSelect, Paper, Stack, Text, TextInput, Textarea, Title } from '@mantine/core'
import { IconPencil, IconPlus } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import { FOUR_DIGIT_YEAR, apiDecimal, formatDate, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, DateField, DecimalInput, ErrorAlert, FormDrawer, StatusBadge, notify } from '../../ui'
import { complianceErrorText, thresholdUnit, thresholdValue } from './complianceModel'

// a start date in the past (a law already in force, recorded late) needs a reason for the audit
const isPast = (day) => Boolean(day) && day < millToday()

// A new dated version of a legal threshold (ADMINS): code, value, start date and source. A code
// still to set (`sourced`: no value was ever verified for it) takes its first version with the
// source's title and address.
function NewVersionFlyout({ codes, code = codes[0] ?? '', sourced = [], onClose }) {
  const { t } = useTranslation()
  const [form, setForm] = useState({ code, value: '', valid_from: null, source_title: '', source_url: '', notes: '', reason: '' })
  const sourceRequired = sourced.includes(form.code)
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = (field, value) => setForm((previous) => ({ ...previous, [field]: value }))
  const save = async () => {
    if (saving) return
    setSaving(true)
    setError('')
    setErrors({})
    try {
      const { reason, ...fields } = form
      const body = { ...fields, value: apiDecimal(form.value), ...(isPast(form.valid_from) ? { reason: reason.trim() } : {}) }
      await apiFetch('/regulatory-thresholds/', { method: 'POST', body })
      onClose(true)
    } catch (saveError) {
      if (saveError?.data?.errors) setErrors(saveError.data.errors)
      setError(complianceErrorText(t, saveError, 'compliance.thresholds.save_failed'))
    } finally {
      setSaving(false)
    }
  }
  const text = (field, label, extra = {}) => (
    <TextInput label={label} value={form[field]} error={errors[field]} onChange={(event) => set(field, event.currentTarget.value)}
      data-test-subj={`thresholds-new-${field.replace('_', '-')}`} {...extra} />
  )
  return (
    <FormDrawer
      title={t('compliance.thresholds.new_title')}
      subtitle={t('compliance.thresholds.new_help')}
      size="sm"
      onClose={() => onClose(false)}
      busy={saving}
      footer={(
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={() => onClose(false)} disabled={saving} data-test-subj="thresholds-new-cancel">{t('compliance.thresholds.cancel')}</Button>
          <Button variant="filled" loading={saving} onClick={save} data-test-subj="thresholds-save">{t('compliance.thresholds.save')}</Button>
        </Group>
      )}
      data-test-subj="thresholds-new-flyout"
    >
      <ErrorAlert error={error} data-test-subj="thresholds-new-error" />
      <NativeSelect
        label={t('compliance.thresholds.code')}
        data={codes.map((code) => ({ value: code, label: t(`compliance.thresholds.codes.${code}`, { defaultValue: code }) }))}
        value={form.code}
        error={errors.code}
        onChange={(event) => set('code', event.currentTarget.value)}
        data-test-subj="thresholds-new-code"
      />
      <DecimalInput label={t('compliance.thresholds.value')} value={form.value} error={errors.value} onChange={(value) => set('value', value)}
        data-test-subj="thresholds-new-value" />
      <DateField label={t('compliance.thresholds.valid_from_label')} value={form.valid_from || ''} error={errors.valid_from}
        onChange={(day) => set('valid_from', day || null)} data-test-subj="thresholds-new-valid-from" />
      {isPast(form.valid_from) && (
        <Textarea label={t('compliance.thresholds.reason')} description={t('compliance.thresholds.reason_help')} value={form.reason} maxLength={350}
          autosize minRows={2} error={errors.reason} onChange={(event) => set('reason', event.currentTarget.value)} data-test-subj="thresholds-new-reason" />
      )}
      {text('source_title', t('compliance.thresholds.source_title'), { maxLength: 200, required: sourceRequired })}
      {text('source_url', t('compliance.thresholds.source_url'), { maxLength: 500, required: sourceRequired })}
      <Textarea label={t('compliance.thresholds.notes')} value={form.notes} autosize minRows={2} error={errors.notes}
        onChange={(event) => set('notes', event.currentTarget.value)} data-test-subj="thresholds-new-notes" />
    </FormDrawer>
  )
}

const EDIT_FIELDS = ['value', 'source_title', 'source_url', 'notes']

// The correction of a version by the superuser (PATCH): the value only while it is not in force
// yet (else 409 threshold_in_force), the source and the notes always; only the changed fields go.
function EditVersionFlyout({ row, onClose }) {
  const { t } = useTranslation()
  const original = Object.fromEntries(EDIT_FIELDS.map((field) => [field, String(row[field] ?? '')]))
  const [form, setForm] = useState(original)
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = (field, value) => {
    setForm((previous) => ({ ...previous, [field]: value }))
    setErrors((previous) => ({ ...previous, [field]: undefined }))
  }
  const changed = EDIT_FIELDS.filter((field) => form[field].trim() !== original[field].trim())
  const save = async () => {
    if (saving || changed.length === 0) return
    setSaving(true)
    setError('')
    try {
      const body = Object.fromEntries(changed.map((field) => [field, field === 'value' ? apiDecimal(form.value) : form[field].trim()]))
      await apiFetch(`/regulatory-thresholds/${row.id}/`, { method: 'PATCH', body })
      onClose(true)
    } catch (saveError) {
      if (saveError?.data?.errors) setErrors(saveError.data.errors)
      setError(complianceErrorText(t, saveError, 'compliance.thresholds.edit_failed'))
    } finally {
      setSaving(false)
    }
  }
  return (
    <FormDrawer
      title={t('compliance.thresholds.edit_title', { code: t(`compliance.thresholds.codes.${row.code}`, { defaultValue: row.code }) })}
      subtitle={t('compliance.thresholds.from', { date: formatDate(row.valid_from, FOUR_DIGIT_YEAR) })}
      size="sm"
      onClose={() => onClose(false)}
      busy={saving}
      footer={(
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={() => onClose(false)} disabled={saving} data-test-subj="thresholds-edit-cancel">{t('compliance.thresholds.cancel')}</Button>
          <OnlineOnly>
            <Button variant="filled" loading={saving} disabled={changed.length === 0} onClick={save} data-test-subj="thresholds-edit-save">{t('compliance.thresholds.save')}</Button>
          </OnlineOnly>
        </Group>
      )}
      data-test-subj="thresholds-edit-flyout"
    >
      <ErrorAlert error={error} data-test-subj="thresholds-edit-error" />
      <DecimalInput label={t('compliance.thresholds.value')} value={form.value} unit={thresholdUnit(t, row.unit)} disabled={!row.editable_value}
        description={row.editable_value ? undefined : t('compliance.thresholds.value_locked')} error={errors.value}
        onChange={(value) => set('value', value)} data-test-subj="thresholds-edit-value" />
      <TextInput label={t('compliance.thresholds.source_title')} value={form.source_title} maxLength={200} error={errors.source_title}
        onChange={(event) => set('source_title', event.currentTarget.value)} data-test-subj="thresholds-edit-source-title" />
      <TextInput label={t('compliance.thresholds.source_url')} value={form.source_url} maxLength={500} error={errors.source_url}
        onChange={(event) => set('source_url', event.currentTarget.value)} data-test-subj="thresholds-edit-source-url" />
      <Textarea label={t('compliance.thresholds.notes')} value={form.notes} autosize minRows={2} error={errors.notes}
        onChange={(event) => set('notes', event.currentTarget.value)} data-test-subj="thresholds-edit-notes" />
    </FormDrawer>
  )
}

// The legal thresholds: the version in force of each code (`thresholds-row-<code>`, the others
// `thresholds-row-<code>-<id>`) with value, unit, validity and source; first the codes the law
// names without a value we could seed (the compensation rates), "to set", with their first
// version; "New version" (`thresholds-new`) for can(user, 'thresholds.create'). A policy may be
// stricter than these values, never looser. A tab of AdminPoliciesPage, after the
// CompliancePolicyPanel.
//   onSaved()  after a new version the server accepted
export default function ThresholdsPanel({ user, onSaved }) {
  const { t } = useTranslation()
  const readable = can(user, 'compliance.policy')
  const writable = can(user, 'thresholds.create')
  const correctable = can(user, 'thresholds.write')
  const [rows, setRows] = useState(null)
  const [toSet, setToSet] = useState([])
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(null) // { code? }: the flyout of a new version
  const [editing, setEditing] = useState(null)

  const load = useCallback(async () => {
    setError('')
    try {
      const body = await apiFetch('/regulatory-thresholds/')
      setRows(Array.isArray(body) ? body : (body?.results ?? []))
      setToSet(body?.to_set ?? [])
    } catch (loadError) {
      setError(complianceErrorText(t, loadError, 'compliance.thresholds.load_failed'))
    }
  }, [t])

  useEffect(() => {
    if (readable) load()
  }, [load, readable])

  const toSetCodes = useMemo(() => toSet.map((item) => item.code), [toSet])
  const codes = useMemo(() => [...new Set([...(rows || []).map((row) => row.code), ...toSetCodes])], [rows, toSetCodes])
  const items = useMemo(() => [
    ...toSet.map((item) => ({ ...item, id: `to-set-${item.code}`, toSet: true })),
    ...(rows || []),
  ], [rows, toSet])
  if (!readable) return null

  const actions = [
    ...(writable && toSet.length > 0 ? [{
      name: t('compliance.thresholds.set'),
      icon: IconPlus,
      isPrimary: true,
      available: (row) => Boolean(row.toSet),
      'data-test-subj': (row) => `thresholds-set-${row.code}`,
      onClick: (row) => setAdding({ code: row.code }),
    }] : []),
    ...(correctable ? [{
      name: t('compliance.thresholds.edit'),
      icon: IconPencil,
      isPrimary: true,
      available: (row) => !row.toSet,
      'data-test-subj': (row) => `thresholds-edit-${row.id}`,
      onClick: (row) => setEditing(row),
    }] : []),
  ]
  const columns = [
    { field: 'code', name: t('compliance.thresholds.code'), render: (code) => t(`compliance.thresholds.codes.${code}`, { defaultValue: code }) },
    { field: 'value', name: t('compliance.thresholds.value'), align: 'right', render: (value, row) => (row.toSet ? '—' : thresholdValue(t, value, row.unit)) },
    {
      field: 'valid_from',
      name: t('compliance.thresholds.validity'),
      render: (validFrom, row) => {
        if (row.toSet) return '—'
        return row.valid_to ? `${formatDate(validFrom, FOUR_DIGIT_YEAR)} – ${formatDate(row.valid_to, FOUR_DIGIT_YEAR)}` : t('compliance.thresholds.from', { date: formatDate(validFrom, FOUR_DIGIT_YEAR) })
      },
    },
    {
      field: 'in_force',
      name: t('compliance.thresholds.state'),
      render: (inForce, row) => {
        if (row.toSet) return <StatusBadge tone="warning" data-test-subj={`thresholds-to-set-${row.code}`}>{t('compliance.thresholds.to_set')}</StatusBadge>
        if (inForce) return <StatusBadge tone="success">{t('compliance.thresholds.in_force')}</StatusBadge>
        return <StatusBadge tone={row.editable_value ? 'info' : 'neutral'}>{t(row.editable_value ? 'compliance.thresholds.future' : 'compliance.thresholds.past')}</StatusBadge>
      },
    },
    {
      field: 'source_title',
      name: t('compliance.thresholds.source'),
      render: (title, row) => (row.source_url
        ? (
          // 48 px to tap in touch mode, the text centred in them
          <Anchor href={row.source_url} target="_blank" rel="noopener noreferrer" size="sm" display="inline-flex" mih="var(--app-touch-target)"
            data-test-subj={`thresholds-source-link-${row.id}`}>
            <Flex component="span" align="center">{title || row.source_url}</Flex>
          </Anchor>
        )
        : (title || '—')),
    },
  ]

  return (
    <Paper withBorder p="md" data-test-subj="thresholds-panel">
      <Stack gap="md">
        <Group justify="space-between" align="flex-start">
          <Box>
            <Title order={2} size="h4">{t('compliance.thresholds.title')}</Title>
            <Text size="sm" c="dimmed">{t('compliance.thresholds.description')}</Text>
          </Box>
          {writable && (
            <OnlineOnly>
              <Button leftSection={<IconPlus size={16} />} onClick={() => setAdding({})} disabled={rows === null} data-test-subj="thresholds-new">
                {t('compliance.thresholds.new')}
              </Button>
            </OnlineOnly>
          )}
        </Group>
        {error && (
          <ErrorAlert error={error} onRetry={load} retryTestSubj="thresholds-retry" data-test-subj="thresholds-error" />
        )}
        {!error && rows === null && <Loader size="md" data-test-subj="thresholds-loading" />}
        {rows !== null && (
          <Box data-test-subj="thresholds-table">
            <DataTable
              items={items}
              columns={columns}
              searchable={false}
              caption={t('compliance.thresholds.title')}
              actions={actions.length > 0 ? actions : undefined}
              rowProps={(row) => ({ 'data-test-subj': row.in_force || row.toSet ? `thresholds-row-${row.code}` : `thresholds-row-${row.code}-${row.id}` })}
              noItemsMessage={t('compliance.thresholds.empty')}
            />
          </Box>
        )}
      </Stack>
      {editing && (
        <EditVersionFlyout row={editing} onClose={(saved) => {
          setEditing(null)
          if (saved) {
            notify.success(t('compliance.thresholds.edited'))
            load()
            onSaved?.()
          }
        }} />
      )}
      {adding && (
        <NewVersionFlyout codes={codes} code={adding.code} sourced={toSetCodes} onClose={(saved) => {
          setAdding(null)
          if (saved) {
            notify.success(t('compliance.thresholds.saved'), null, { 'data-test-subj': 'thresholds-saved' })
            load()
            onSaved?.()
          }
        }} />
      )}
    </Paper>
  )
}

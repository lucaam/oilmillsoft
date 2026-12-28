import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, NativeSelect, Stack, Switch, Text, Textarea, TextInput } from '@mantine/core'
import { IconLock, IconPencil, IconPlus } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, onDataChanged } from '../../lib/api'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, DecimalInput, ErrorAlert, FormDrawer, StatusBadge, notify } from '../../ui'
import { useIdempotentSend } from '../sian/sianApi'
import { SYSTEMS, codeText, decimalText, paths, qualityErrorText } from './qualityApi'

// the decimals of the ratios of a line (their columns)
const DECIMALS = Object.freeze({ capacity_t_per_8h: 2, vegetation_water_m3_per_t: 3, wet_pomace_kg_per_kg: 3 })
const LINE_CODE = /^[A-Za-z0-9_-]{1,16}$/

// The body of a line (POST or PATCH /processing-lines/) from the form: { body, invalid: [fields] };
// a new line sends everything with its code, an edit only what changed (the code never).
export function lineChanges(line, form) {
  const body = {}
  const invalid = []
  if (!line) {
    if (!LINE_CODE.test(form.code.trim())) invalid.push('code')
    body.code = form.code.trim()
  }
  if (!form.name.trim()) invalid.push('name')
  const fields = { name: form.name.trim(), extraction_system: form.extraction_system, is_active: form.is_active, notes: form.notes.trim() }
  for (const [field, decimals] of Object.entries(DECIMALS)) {
    const value = decimalText(form[field], decimals)
    if (value === null) invalid.push(field)
    fields[field] = value === '' || value === null ? null : value
  }
  for (const [field, value] of Object.entries(fields)) {
    const before = line ? (line[field] ?? (field in DECIMALS ? null : '')) : undefined
    if (!line || value !== before) body[field] = value
  }
  return { body, invalid }
}

function LineFlyout({ line, onClose, onDone }) {
  const { t } = useTranslation()
  const [form, setForm] = useState(() => ({
    code: line?.code ?? '', name: line?.name ?? '', extraction_system: line?.extraction_system ?? '', is_active: line?.is_active ?? true,
    capacity_t_per_8h: line?.capacity_t_per_8h ?? '', vegetation_water_m3_per_t: line?.vegetation_water_m3_per_t ?? '',
    wet_pomace_kg_per_kg: line?.wet_pomace_kg_per_kg ?? '', notes: line?.notes ?? '',
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const sender = useIdempotentSend()
  const { body, invalid } = lineChanges(line, form)
  const valid = invalid.length === 0 && Object.keys(body).length > 0
  const set = (name) => (value) => setForm((previous) => ({ ...previous, [name]: value }))
  const fromEvent = (name) => (event) => set(name)(event.currentTarget.value)

  const submit = async (event) => {
    event?.preventDefault?.()
    if (busy || !valid) return
    setBusy(true)
    setError('')
    try {
      const saved = await sender.send(`line:${line?.id ?? 'new'}:${JSON.stringify(body)}`,
        (idempotencyKey) => apiFetch(line ? paths.line(line.id) : paths.lines, { method: line ? 'PATCH' : 'POST', body, idempotencyKey }))
      onDone(saved)
    } catch (err) {
      setError(qualityErrorText(err, 'quality.lines.failed'))
    } finally {
      setBusy(false)
    }
  }

  const footer = (
    <Group justify="flex-end" gap="sm">
      <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="quality-line-cancel">{t('quality.cancel')}</Button>
      <OnlineOnly>
        <Button loading={busy} disabled={!valid} onClick={submit} data-test-subj="quality-line-save">{t('quality.save')}</Button>
      </OnlineOnly>
    </Group>
  )

  return (
    <FormDrawer title={line ? t('quality.lines.edit_title', { code: line.code }) : t('quality.lines.new_title')} size="sm" onClose={onClose} onSubmit={submit}
      busy={busy} footer={footer} data-test-subj="quality-line-flyout">
      <Text size="sm">{t('quality.lines.help')}</Text>
      {!line && (
        <TextInput label={t('quality.lines.fields.code')} maxLength={16} value={form.code} onChange={fromEvent('code')}
          error={form.code !== '' && invalid.includes('code') ? t('quality.lines.code_invalid') : null} data-test-subj="quality-line-code" />
      )}
      <TextInput label={t('quality.lines.fields.name')} maxLength={80} value={form.name} onChange={fromEvent('name')} data-test-subj="quality-line-name" />
      <NativeSelect label={t('quality.lines.fields.extraction_system')} description={t('quality.lines.system_help')} value={form.extraction_system}
        onChange={fromEvent('extraction_system')} data={SYSTEMS.map((value) => ({ value, label: t(`quality.systems.${value || 'unset'}`) }))}
        data-test-subj="quality-line-system" />
      {Object.entries(DECIMALS).map(([field, decimals]) => (
        <DecimalInput key={field} label={t(`quality.lines.fields.${field}`)} description={t('quality.analyses.decimals', { count: decimals })} value={form[field]}
          onChange={set(field)} error={invalid.includes(field) ? t('quality.analyses.invalid_value', { count: decimals }) : null}
          data-test-subj={`quality-line-${field.replaceAll('_', '-')}`} />
      ))}
      <Textarea label={t('quality.lines.fields.notes')} autosize minRows={2} maxLength={2000} value={form.notes} onChange={fromEvent('notes')} data-test-subj="quality-line-notes" />
      <Switch label={t('quality.lines.fields.is_active')} checked={form.is_active} onChange={(event) => set('is_active')(event.currentTarget.checked)} data-test-subj="quality-line-active" />
      <ErrorAlert error={error} data-test-subj="quality-line-error" />
    </FormDrawer>
  )
}

// The tab "Linee di lavorazione": the processing lines with their extraction system (a press
// gives only "prima spremitura a freddo", a centrifuge or the percolation only "estratto a
// freddo"), active, the ratios of the by-products and their warnings (system not set, a change
// after the cold declaration). The STAFF read them; the ADMINS (can(user, 'quality.policy'))
// create and change them. Never deleted: deactivated.
export default function LinesTab({ user }) {
  const { t } = useTranslation()
  const [lines, setLines] = useState(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null)
  const editable = can(user, 'quality.policy')

  const load = useCallback(async (signal) => {
    try {
      setLines(await apiFetch(paths.lines, { signal }))
      setError('')
    } catch (err) {
      if (err?.name === 'AbortError') return
      setError(qualityErrorText(err, 'quality.lines.load_failed'))
    }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])
  useEffect(() => onDataChanged(['quality.'], () => load()), [load])

  const columns = [
    { field: 'code', name: t('quality.lines.fields.code'), width: '90px', render: (code) => <strong>{code}</strong> },
    { field: 'name', name: t('quality.lines.fields.name') },
    {
      field: 'extraction_system', name: t('quality.lines.fields.extraction_system'),
      render: (system, line) => <span data-test-subj={`quality-line-system-${line.code}`}>{t(`quality.systems.${system || 'unset'}`)}</span>,
    },
    { field: 'is_active', name: t('quality.lines.fields.is_active'), width: '90px', render: (active) => (active ? t('quality.yes') : t('quality.no')) },
    { field: 'capacity_t_per_8h', name: t('quality.lines.fields.capacity_t_per_8h'), align: 'right', render: (value) => value ?? '—' },
    {
      field: 'warnings', name: t('quality.lines.warnings'),
      render: (warnings, line) => (
        <Group gap={4} wrap="wrap">
          {warnings.map((warning) => (
            <StatusBadge key={warning.code} tone="warning" data-test-subj={`quality-line-warning-${line.code}-${warning.code}`}>{codeText(warning.code, warning)}</StatusBadge>
          ))}
        </Group>
      ),
    },
    {
      name: t('quality.actions'),
      render: (line) => (editable ? (
        <Button variant="subtle" size="xs" leftSection={<IconPencil size={14} />} onClick={() => setEditing(line)} data-test-subj={`quality-line-edit-${line.code}`}>
          {t('quality.edit')}
        </Button>
      ) : null),
    },
  ]

  return (
    <Stack gap="md" data-test-subj="quality-lines">
      <Group justify="space-between" align="center" wrap="nowrap">
        <Text size="sm" c="dimmed">{t('quality.lines.description')}</Text>
        {editable && (
          <OnlineOnly>
            <Button variant="default" leftSection={<IconPlus size={16} />} onClick={() => setEditing('new')} data-test-subj="quality-line-new">{t('quality.lines.new')}</Button>
          </OnlineOnly>
        )}
      </Group>
      {!editable && (
        <Group gap="xs" data-test-subj="quality-lines-readonly">
          <IconLock size={16} aria-hidden />
          <Text size="sm">{t('quality.lines.read_only')}</Text>
        </Group>
      )}
      {error && (
        <ErrorAlert error={error} data-test-subj="quality-lines-error">
          <Button mt="xs" size="xs" variant="outline" color="red" onClick={() => load()} data-test-subj="quality-lines-retry">{t('quality.retry')}</Button>
        </ErrorAlert>
      )}
      <Box data-test-subj="quality-lines-table">
        <DataTable
          items={lines ?? []}
          columns={columns}
          searchable={false}
          loading={lines === null && !error}
          caption={t('quality.lines.caption')}
          rowProps={(line) => ({ 'data-test-subj': `quality-line-row-${line.code}` })}
          noItemsMessage={t('quality.lines.empty')}
        />
      </Box>
      {editing && (
        <LineFlyout line={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onDone={(line) => {
          setEditing(null)
          notify.success(t('quality.lines.saved', { code: line.code }))
          load()
        }} />
      )}
    </Stack>
  )
}

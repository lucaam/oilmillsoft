import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, Stack, Switch, Text, Textarea, TextInput, Title } from '@mantine/core'
import { IconPencil, IconPlus } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, DateField, ErrorAlert, FormDrawer, StatusBadge, notify } from '../../ui'
import { useIdempotentSend } from '../sian/sianApi'
import { paths, qualityErrorText } from './qualityApi'
import { formatDate } from '../../lib/format'

// The fields of each registry: [name, kind, max length]
const KINDS = Object.freeze({
  laboratory: {
    fields: [['name', 'text', 120], ['accreditation_body', 'text', 60], ['accreditation_number', 'text', 40], ['accreditation_expires_on', 'date'],
      ['accredited_tests', 'area', 2000], ['notes', 'area', 2000]],
    list: paths.laboratories, item: paths.laboratory, states: 'lab_states', good: 'accredited',
  },
  panel: {
    fields: [['name', 'text', 120], ['recognition_ref', 'text', 120], ['review_due_on', 'date'], ['notes', 'area', 2000]],
    list: paths.panels, item: paths.panel, states: 'panel_states', good: 'recognized',
  },
})

// The changes of the registry form as the API takes them ('' -> null for a date); everything for a
// new row, only what changed for an edit.
export function registryChanges(kind, item, form) {
  const changes = {}
  for (const [field, type] of KINDS[kind].fields) {
    const value = type === 'date' ? (form[field] || null) : form[field].trim()
    const before = item ? (item[field] ?? (type === 'date' ? null : '')) : undefined
    if (!item || value !== before) changes[field] = value
  }
  if (item && form.is_active !== item.is_active) changes.is_active = form.is_active
  return changes
}

// A laboratory (ISO/IEC 17025 accreditation) or a tasting panel (recognised by the MASAF, with
// its yearly review), created or changed; never deleted, deactivated.
function RegistryFlyout({ kind, item, onClose, onDone }) {
  const { t } = useTranslation()
  const spec = KINDS[kind]
  const [form, setForm] = useState(() => ({
    ...Object.fromEntries(spec.fields.map(([field]) => [field, item?.[field] ?? ''])), is_active: item?.is_active ?? true,
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const sender = useIdempotentSend()
  const changes = registryChanges(kind, item, form)
  const valid = form.name.trim().length > 0 && Object.keys(changes).length > 0
  const set = (field) => (value) => setForm((previous) => ({ ...previous, [field]: value }))

  const submit = async (event) => {
    event?.preventDefault?.()
    if (busy || !valid) return
    setBusy(true)
    setError('')
    try {
      const path = item ? spec.item(item.id) : spec.list
      const row = await sender.send(`${kind}:${item?.id ?? 'new'}:${JSON.stringify(changes)}`,
        (idempotencyKey) => apiFetch(path, { method: item ? 'PATCH' : 'POST', body: changes, idempotencyKey }))
      onDone(row)
    } catch (err) {
      setError(qualityErrorText(err, `quality.registries.${kind}.failed`))
    } finally {
      setBusy(false)
    }
  }

  const footer = (
    <Group justify="flex-end" gap="sm">
      <Button variant="default" onClick={onClose} disabled={busy} data-test-subj={`quality-${kind}-cancel`}>{t('quality.cancel')}</Button>
      <OnlineOnly>
        <Button variant="filled" loading={busy} disabled={!valid} onClick={submit} data-test-subj={`quality-${kind}-save`}>{t(`quality.registries.${kind}.save`)}</Button>
      </OnlineOnly>
    </Group>
  )

  return (
    <FormDrawer title={t(`quality.registries.${kind}.${item ? 'edit_title' : 'new_title'}`)} size="sm" onClose={onClose} onSubmit={submit} busy={busy}
      footer={footer} data-test-subj={`quality-${kind}-flyout`}>
      <Text size="sm">{t(`quality.registries.${kind}.help`)}</Text>
      {spec.fields.map(([field, type, max]) => {
        const props = {
          label: t(`quality.registries.${kind}.fields.${field}`),
          'data-test-subj': `quality-${kind}-${field.replaceAll('_', '-')}`,
        }
        if (type === 'date') return <DateField key={field} {...props} value={form[field]} onChange={set(field)} />
        if (type === 'area') {
          return <Textarea key={field} {...props} autosize minRows={2} maxLength={max} value={form[field]} onChange={(event) => set(field)(event.currentTarget.value)} />
        }
        return <TextInput key={field} {...props} maxLength={max} value={form[field]} onChange={(event) => set(field)(event.currentTarget.value)} />
      })}
      {item && (
        <Switch label={t('quality.registries.active')} checked={form.is_active} onChange={(event) => set('is_active')(event.currentTarget.checked)}
          data-test-subj={`quality-${kind}-active`} />
      )}
      <ErrorAlert error={error} data-test-subj={`quality-${kind}-error`} />
    </FormDrawer>
  )
}

function Registry({ kind, items, user, onChanged }) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(null)
  const spec = KINDS[kind]
  const canWrite = can(user, 'quality.write')
  const columns = [
    { field: 'name', name: t(`quality.registries.${kind}.fields.name`), render: (name, item) => <strong data-test-subj={`quality-${kind}-name-${item.id}`}>{name}</strong> },
    ...(kind === 'laboratory'
      ? [{ field: 'accreditation_number', name: t('quality.registries.laboratory.fields.accreditation_number'), render: (value, item) => [item.accreditation_body, value].filter(Boolean).join(' ') || '—' },
        { field: 'accreditation_expires_on', name: t('quality.registries.laboratory.fields.accreditation_expires_on'), render: (value) => formatDate(value) }]
      : [{ field: 'recognition_ref', name: t('quality.registries.panel.fields.recognition_ref'), render: (value) => value || '—' },
        { field: 'review_due_on', name: t('quality.registries.panel.fields.review_due_on'), render: (value) => formatDate(value) }]),
    {
      field: 'state', name: t('quality.registries.state'),
      render: (state, item) => (
        <Group gap={4} wrap="wrap">
          <StatusBadge tone={state === spec.good ? 'success' : 'warning'} data-test-subj={`quality-${kind}-state-${item.id}`}>{t(`quality.${spec.states}.${state}`)}</StatusBadge>
          {!item.is_active && <StatusBadge>{t('quality.registries.inactive')}</StatusBadge>}
        </Group>
      ),
    },
    {
      name: t('quality.actions'),
      render: (item) => (canWrite ? (
        <Button variant="subtle" size="xs" leftSection={<IconPencil size={14} />} onClick={() => setEditing(item)} data-test-subj={`quality-${kind}-edit-${item.id}`}>
          {t('quality.edit')}
        </Button>
      ) : null),
    },
  ]
  return (
    <Stack gap="xs" data-test-subj={`quality-${kind}s`}>
      <Group justify="space-between" align="center">
        <Title order={3} size="h5">{t(`quality.registries.${kind}.title`)}</Title>
        {canWrite && (
          <OnlineOnly>
            <Button variant="default" leftSection={<IconPlus size={16} />} onClick={() => setEditing('new')} data-test-subj={`quality-${kind}-new`}>
              {t(`quality.registries.${kind}.new`)}
            </Button>
          </OnlineOnly>
        )}
      </Group>
      <Box data-test-subj={`quality-${kind}s-table`}>
        <DataTable
          items={items}
          columns={columns}
          searchable={false}
          caption={t(`quality.registries.${kind}.title`)}
          noItemsMessage={t(`quality.registries.${kind}.empty`)}
          rowProps={(item) => ({ 'data-test-subj': `quality-${kind}-row-${item.id}` })}
        />
      </Box>
      {editing && (
        <RegistryFlyout kind={kind} item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onDone={(row) => {
          setEditing(null)
          notify.success(t(`quality.registries.${kind}.saved`, { name: row.name }))
          onChanged()
        }} />
      )}
    </Stack>
  )
}

// The tab "Laboratori e panel": the laboratories with their accreditation (accredited, expired,
// not accredited) and the tasting panels with their recognition; created and changed with
// can(user, 'quality.write'). A laboratory not accredited or a panel not recognised does not stop
// the self-control: the classification asks a confirmation (policy).
export default function RegistriesTab({ user, laboratories = [], panels = [], error = '', onChanged }) {
  return (
    <Stack gap="xl" data-test-subj="quality-registries">
      <ErrorAlert error={error} data-test-subj="quality-registries-error" />
      <Registry kind="laboratory" items={laboratories} user={user} onChanged={onChanged} />
      <Registry kind="panel" items={panels} user={user} onChanged={onChanged} />
    </Stack>
  )
}

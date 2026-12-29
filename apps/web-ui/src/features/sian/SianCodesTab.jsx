import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Modal, Stack, Switch, Text, TextInput } from '@mantine/core'
import { IconLock, IconPencil } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, DateField, ErrorAlert, StatusBadge, notify } from '../../ui'
import { errorField, paths, sianErrorText } from './sianApi'
import { formatDate } from '../../lib/format'

const FIELDS = ['verified', 'valid_to', 'source', 'description']

// The changes of the code form (only what differs), or null.
export function codeChanges(code, form) {
  const before = { verified: Boolean(code.verified), valid_to: code.valid_to ?? '', source: code.source ?? '', description: code.description ?? '' }
  const changes = {}
  for (const field of FIELDS) {
    if (form[field] === before[field]) continue
    changes[field] = field === 'valid_to' ? (form.valid_to || null) : field === 'verified' ? form.verified : form[field].trim()
  }
  return Object.keys(changes).length > 0 ? changes : null
}

function CodeModal({ code, onClose, onSaved }) {
  const { t } = useTranslation()
  const [form, setForm] = useState({ verified: Boolean(code.verified), valid_to: code.valid_to ?? '', source: code.source ?? '', description: code.description ?? '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [field, setField] = useState(null)
  const changes = codeChanges(code, form)
  const set = (key) => (value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setError('')
    setField(null)
  }
  const save = async () => {
    if (busy || !changes) return
    setBusy(true)
    try {
      const data = await apiFetch(paths.code(code.id), { method: 'PATCH', body: changes })
      onSaved(data)
    } catch (err) {
      setField(errorField(err))
      setError(sianErrorText(err, 'sian.codes.save_failed'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal opened onClose={onClose} title={t('sian.codes.edit_title', { code: code.code })} attributes={{ content: { 'data-test-subj': 'sian-code-modal' } }}>
      <Stack gap="sm">
        <Text size="sm">{t('sian.codes.edit_help')}</Text>
        <Switch label={t('sian.codes.verified')} checked={form.verified} onChange={(event) => set('verified')(event.currentTarget.checked)} data-test-subj="sian-code-verified" />
        <TextInput label={t('sian.codes.description')} maxLength={200} value={form.description} error={field === 'description'}
          onChange={(event) => set('description')(event.currentTarget.value)} data-test-subj="sian-code-description" />
        <TextInput label={t('sian.codes.source')} description={t('sian.codes.source_help')} maxLength={200} value={form.source} error={field === 'source'}
          onChange={(event) => set('source')(event.currentTarget.value)} data-test-subj="sian-code-source" />
        <DateField label={t('sian.codes.valid_to')} description={t('sian.codes.valid_to_help', { from: formatDate(code.valid_from) })} min={code.valid_from} value={form.valid_to}
          error={field === 'valid_to'} onChange={set('valid_to')} data-test-subj="sian-code-valid-to" />
        <ErrorAlert error={error} data-test-subj="sian-code-error" />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} data-test-subj="sian-code-cancel">{t('sian.cancel')}</Button>
          <OnlineOnly>
            <Button variant="filled" loading={busy} disabled={busy || !changes} onClick={save} data-test-subj="sian-code-save">{t('sian.codes.save')}</Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Modal>
  )
}

// "Codici" of the registry (`sian-codes-table`, rows `sian-code-row-<id>`): the operation codes of the SIAN guide with their unit, what they need
// (tank, lot, document), their validity and whether they are verified on the specification in
// force (seeded unverified: the `code_unverified` warning). Only the superuser
// (can(user, 'sian.codes')) changes them (`sian-code-edit`): verified, end of validity, source,
// description. `codes` come from the page, `onChanged` reloads them.
export default function SianCodesTab({ user, codes, loading, error, onRetry, onChanged }) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(null)
  const editable = can(user, 'sian.codes')
  const flag = (value) => (value ? t('sian.codes.yes') : '—')
  const columns = [
    { field: 'code', name: t('sian.codes.code'), render: (code) => <strong>{code}</strong> },
    { field: 'description', name: t('sian.codes.description') },
    { field: 'unit', name: t('sian.codes.unit'), render: (unit) => t(`sian.units.${unit}`, { defaultValue: unit }) },
    {
      name: t('sian.codes.requires'),
      render: (code) => [code.requires_tank && t('sian.codes.requires_tank'), code.requires_lot && t('sian.codes.requires_lot'),
        code.requires_document && t('sian.codes.requires_document'), code.requires_category_end && t('sian.codes.requires_category_end')].filter(Boolean).join(', ') || '—',
    },
    { field: 'third_party', name: t('sian.codes.third_party'), render: flag },
    { field: 'valid_from', name: t('sian.codes.validity'), render: (from, code) => `${formatDate(from)} → ${code.valid_to ? formatDate(code.valid_to) : '…'}` },
    {
      field: 'verified', name: t('sian.codes.verified'),
      render: (verified, code) => (
        <StatusBadge tone={verified ? 'success' : 'warning'} data-test-subj={`sian-code-verified-${code.id}`}>{verified ? t('sian.codes.is_verified') : t('sian.codes.not_verified')}</StatusBadge>
      ),
    },
    { field: 'source', name: t('sian.codes.source'), render: (source) => <Text size="xs">{source || '—'}</Text> },
    ...(editable ? [{
      name: t('sian.columns.actions'),
      render: (code) => (
        <OnlineOnly showReason={false}>
          <Button variant="subtle" size="xs" leftSection={<IconPencil size={14} />} onClick={() => setEditing(code)} data-test-subj="sian-code-edit">{t('sian.codes.edit')}</Button>
        </OnlineOnly>
      ),
    }] : []),
  ]
  return (
    <Stack gap="sm">
      {!editable && (
        <Group gap={6} c="dimmed" data-test-subj="sian-codes-readonly">
          <IconLock size={14} aria-hidden />
          <Text size="sm">{t('sian.codes.read_only')}</Text>
        </Group>
      )}
      {error && (
        <ErrorAlert error={error} data-test-subj="sian-codes-error">
          <Button size="xs" variant="outline" color="red" mt="xs" onClick={onRetry} data-test-subj="sian-codes-retry">{t('sian.retry')}</Button>
        </ErrorAlert>
      )}
      <div data-test-subj="sian-codes-table">
        <DataTable
          caption={t('sian.codes.caption')}
          items={codes ?? []}
          columns={columns}
          loading={loading}
          searchable={false}
          rowProps={(code) => ({ 'data-test-subj': `sian-code-row-${code.id}` })}
          noItemsMessage={error ? t('sian.codes.load_failed') : t('sian.codes.none')}
        />
      </div>
      {editing && (
        <CodeModal code={editing} onClose={() => setEditing(null)}
          onSaved={(code) => {
            setEditing(null)
            notify.success(t('sian.codes.saved', { code: code.code }), null, { 'data-test-subj': 'sian-code-saved' })
            onChanged?.()
          }} />
      )}
    </Stack>
  )
}

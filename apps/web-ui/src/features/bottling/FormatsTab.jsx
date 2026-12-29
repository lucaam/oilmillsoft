import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionIcon, Box, Button, Checkbox, Fieldset, Group, NativeSelect, Stack, Switch, Text, TextInput } from '@mantine/core'
import { IconPencil, IconPlus, IconTrash, IconX } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, fetchAll, onDataChanged } from '../../lib/api'
import { apiDecimal, toNumber } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { ConfirmModal, DataTable, DecimalInput, ErrorAlert, FormDrawer, Notice, StatusBadge, notify } from '../../ui'
import { FORMAT_KINDS, bottlingErrorText, capacityText, litersText } from './bottlingModel'

const EMPTY = Object.freeze({ code: '', name: '', kind: 'bottle', capacity_liters: '', for_catering: false, is_active: true, price_list_item_code: '', position: '0',
  anti_refill_closure: false, environmental_label: [] })
const ENVIRONMENTAL_ROWS = 20
const ENVIRONMENTAL_KEYS = Object.freeze(['component', 'material_code', 'disposal'])
const cleanRows = (rows) => (rows || []).map((row) => Object.fromEntries(ENVIRONMENTAL_KEYS.map((key) => [key, String(row[key] ?? '').trim()])))

// One format (ADMINS, can(user, 'formats.write')), new or edited. A format in use keeps its code,
// kind, capacity and catering use (409 format_in_use): it is deactivated instead. Its label data
// (the anti-refill closure of a catering format, the environmental label) change in use too, and
// are sent only when they change.
function FormatFlyout({ format, onClose, onSaved }) {
  const { t } = useTranslation()
  const editing = Boolean(format)
  const [form, setForm] = useState(() => (format ? {
    ...format, capacity_liters: String(format.capacity_liters), position: String(format.position ?? 0),
    anti_refill_closure: Boolean(format.anti_refill_closure), environmental_label: cleanRows(format.environmental_label),
  } : { ...EMPTY }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const frozen = editing && format.in_use
  const set = (key) => (value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setError(null)
  }
  const capacity = apiDecimal(form.capacity_liters)
  const capacityOk = /^\d+(\.\d{1,3})?$/.test(capacity) && toNumber(capacity) > 0
  const environmental = cleanRows(form.environmental_label)
  const environmentalOk = environmental.every((row) => row.component && row.material_code)
  const valid = form.code.trim() !== '' && form.name.trim() !== '' && capacityOk && /^\d+$/.test(String(form.position)) && environmentalOk
  const setRow = (index, key, value) => set('environmental_label')(form.environmental_label.map((row, at) => (at === index ? { ...row, [key]: value } : row)))

  const save = async (event) => {
    event?.preventDefault?.()
    if (busy || !valid) return
    setBusy(true)
    setError(null)
    const body = {
      name: form.name.trim(), is_active: form.is_active, price_list_item_code: form.price_list_item_code.trim(), position: Number(form.position),
      ...(frozen ? {} : { code: form.code.trim().toUpperCase(), kind: form.kind, capacity_liters: capacity, for_catering: form.for_catering }),
      ...(form.anti_refill_closure !== Boolean(format?.anti_refill_closure) ? { anti_refill_closure: form.anti_refill_closure } : {}),
      ...(JSON.stringify(environmental) !== JSON.stringify(cleanRows(format?.environmental_label)) ? { environmental_label: environmental } : {}),
    }
    try {
      const saved = await apiFetch(editing ? `/packaging-formats/${format.id}/` : '/packaging-formats/', { method: editing ? 'PATCH' : 'POST', body })
      onSaved(saved)
      onClose()
    } catch (failure) {
      setError(bottlingErrorText(t, failure, 'bottling.formats.failed'))
    } finally {
      setBusy(false)
    }
  }

  const footer = (
    <Group justify="flex-end" gap="sm">
      <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="format-cancel">{t('bottling.close')}</Button>
      <OnlineOnly>
        <Button variant="filled" onClick={save} loading={busy} disabled={!valid} data-test-subj="format-save">{t('bottling.formats.save')}</Button>
      </OnlineOnly>
    </Group>
  )

  return (
    <FormDrawer
      title={editing ? t('bottling.formats.edit_title', { code: format.code }) : t('bottling.formats.new_title')}
      size="sm"
      onClose={onClose}
      onSubmit={save}
      busy={busy}
      footer={footer}
      data-test-subj="format-flyout"
    >
      {frozen && <Notice tone="info" title={t('bottling.formats.in_use_help')} data-test-subj="format-in-use" />}
      <ErrorAlert error={error} data-test-subj="format-error" />
      <TextInput
        label={t('bottling.formats.code')}
        description={t('bottling.formats.code_help')}
        maxLength={16}
        value={form.code}
        onChange={(event) => set('code')(event.currentTarget.value)}
        disabled={busy || frozen}
        withAsterisk
        data-test-subj="format-code"
      />
      <TextInput
        label={t('bottling.formats.name')}
        maxLength={80}
        value={form.name}
        onChange={(event) => set('name')(event.currentTarget.value)}
        disabled={busy}
        withAsterisk
        data-test-subj="format-name"
      />
      <NativeSelect
        label={t('bottling.formats.kind')}
        value={form.kind}
        onChange={(event) => set('kind')(event.currentTarget.value)}
        data={FORMAT_KINDS.map((kind) => ({ value: kind, label: t(`bottling.kinds.${kind}`) }))}
        disabled={busy || frozen}
        data-test-subj="format-kind"
      />
      <DecimalInput
        label={t('bottling.formats.capacity')}
        unit="L"
        value={form.capacity_liters}
        onChange={set('capacity_liters')}
        error={form.capacity_liters !== '' && !capacityOk ? t('bottling.formats.capacity_invalid') : null}
        disabled={busy || frozen}
        withAsterisk
        data-test-subj="format-capacity"
      />
      <Switch
        label={t('bottling.formats.catering')}
        description={t('bottling.formats.catering_help')}
        checked={Boolean(form.for_catering)}
        onChange={(event) => set('for_catering')(event.currentTarget.checked)}
        disabled={busy || frozen}
        data-test-subj="format-catering"
      />
      {form.for_catering && <Notice tone="info" title={t('bottling.formats.catering_note')} data-test-subj="format-catering-note" />}
      {form.for_catering && (
        <Checkbox
          label={t('bottling.formats.anti_refill')}
          checked={form.anti_refill_closure}
          onChange={(event) => set('anti_refill_closure')(event.currentTarget.checked)}
          disabled={busy}
          data-test-subj="format-anti-refill"
        />
      )}
      <Switch
        label={t('bottling.formats.active')}
        checked={Boolean(form.is_active)}
        onChange={(event) => set('is_active')(event.currentTarget.checked)}
        disabled={busy}
        data-test-subj="format-active"
      />
      <Fieldset legend={t('bottling.formats.environmental')} data-test-subj="format-env">
        <Stack gap="xs">
          <Text size="xs" c="dimmed">{t('bottling.formats.environmental_help')}</Text>
          {form.environmental_label.map((row, index) => (
            // the rows have no id of their own
            <Group key={index} gap="xs" align="flex-end" wrap="nowrap">
              <TextInput flex={2} label={t('bottling.formats.env_component')} maxLength={120} value={row.component}
                onChange={(event) => setRow(index, 'component', event.currentTarget.value)} disabled={busy} withAsterisk data-test-subj={`format-env-component-${index}`} />
              <TextInput flex={1} label={t('bottling.formats.env_material')} maxLength={120} value={row.material_code}
                onChange={(event) => setRow(index, 'material_code', event.currentTarget.value)} disabled={busy} withAsterisk data-test-subj={`format-env-material-${index}`} />
              <TextInput flex={2} label={t('bottling.formats.env_disposal')} maxLength={120} value={row.disposal}
                onChange={(event) => setRow(index, 'disposal', event.currentTarget.value)} disabled={busy} data-test-subj={`format-env-disposal-${index}`} />
              <ActionIcon variant="subtle" color="red" mb={4} aria-label={t('bottling.formats.env_remove')} disabled={busy}
                onClick={() => set('environmental_label')(form.environmental_label.filter((_row, at) => at !== index))} data-test-subj={`format-env-remove-${index}`}>
                <IconX size={16} />
              </ActionIcon>
            </Group>
          ))}
          {!environmentalOk && <Text size="xs" c="red">{t('bottling.formats.env_invalid')}</Text>}
          {form.environmental_label.length < ENVIRONMENTAL_ROWS && (
            <Group>
              <Button variant="subtle" size="xs" leftSection={<IconPlus size={14} />} disabled={busy}
                onClick={() => set('environmental_label')([...form.environmental_label, { component: '', material_code: '', disposal: '' }])} data-test-subj="format-env-add">
                {t('bottling.formats.env_add')}
              </Button>
            </Group>
          )}
        </Stack>
      </Fieldset>
      <TextInput
        label={t('bottling.formats.price_item')}
        description={t('bottling.formats.price_item_help')}
        maxLength={32}
        value={form.price_list_item_code}
        onChange={(event) => set('price_list_item_code')(event.currentTarget.value)}
        disabled={busy}
        data-test-subj="format-price-item"
      />
      <TextInput
        type="number"
        min={0}
        step={1}
        label={t('bottling.formats.position')}
        value={form.position}
        onChange={(event) => set('position')(event.currentTarget.value)}
        disabled={busy}
        data-test-subj="format-position"
      />
    </FormDrawer>
  )
}

// The catalogue of the formats with capacity, catering use, whether it is "packaged" under
// today's policy, active and in use; the ADMINS add, edit and delete an unused one.
export default function FormatsTab({ user }) {
  const { t } = useTranslation()
  const editable = can(user, 'formats.write')
  const [formats, setFormats] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const controller = useRef(null)

  const load = useCallback(async () => {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setLoading(true)
    try {
      setFormats(await fetchAll('/packaging-formats/', { signal: request.signal }))
      setError(null)
    } catch (failure) {
      if (failure?.name === 'AbortError' || request.signal.aborted) return
      setError(bottlingErrorText(t, failure, 'bottling.formats.load_failed'))
    } finally {
      if (!request.signal.aborted) setLoading(false)
    }
  }, [t])

  useEffect(() => {
    load()
    const stop = onDataChanged(['bottling.'], () => load())
    return () => {
      stop()
      controller.current?.abort()
    }
  }, [load])

  // a refusal stays in the confirmation
  const remove = async () => {
    try {
      await apiFetch(`/packaging-formats/${deleting.id}/`, { method: 'DELETE' })
    } catch (failure) {
      throw bottlingErrorText(t, failure, 'bottling.formats.failed')
    }
    notify.success(t('bottling.formats.deleted', { code: deleting.code }))
    setDeleting(null)
    load()
  }

  const columns = [
    { field: 'position', name: '#', width: '4rem', defaultHidden: true },
    { field: 'code', name: t('bottling.formats.code') },
    { field: 'name', name: t('bottling.formats.name') },
    { field: 'kind', name: t('bottling.formats.kind'), render: (kind) => t(`bottling.kinds.${kind}`, { defaultValue: kind }) },
    { field: 'capacity_liters', name: t('bottling.formats.capacity'), align: 'right', dataType: 'number', render: (value) => capacityText(value) },
    {
      field: 'packaged', name: t('bottling.formats.packaged'),
      render: (packaged, format) => (
        <Group gap={4} wrap="wrap">
          <StatusBadge tone={packaged ? 'success' : 'danger'}>
            {packaged ? t('bottling.formats.packaged_yes', { max: litersText(format.max_liters) }) : t('bottling.formats.packaged_no', { max: litersText(format.max_liters) })}
          </StatusBadge>
          {format.for_catering && <StatusBadge tone="secondary">{t('bottling.formats.catering_badge')}</StatusBadge>}
          {(format.warnings || []).some((warning) => warning.code === 'catering_closure_missing') && (
            <StatusBadge tone="warning">{t('bottling.formats.no_anti_refill')}</StatusBadge>
          )}
        </Group>
      ),
    },
    { field: 'is_active', name: t('bottling.formats.active'), render: (active) => (active ? t('bottling.yes') : t('bottling.no')) },
    { field: 'in_use', name: t('bottling.formats.in_use'), render: (used) => (used ? t('bottling.yes') : t('bottling.no')) },
  ]

  // in the row, not in a menu
  const actions = editable ? [
    {
      name: t('bottling.formats.edit'),
      isPrimary: true,
      render: (format) => (
        <OnlineOnly showReason={false}>
          <Button variant="subtle" size="xs" leftSection={<IconPencil size={14} />} onClick={() => setEditing(format)} data-test-subj="format-edit">
            {t('bottling.formats.edit')}
          </Button>
        </OnlineOnly>
      ),
    },
    {
      name: t('bottling.formats.delete'),
      isPrimary: true,
      available: (format) => !format.in_use,
      render: (format) => (
        <OnlineOnly showReason={false}>
          <Button variant="subtle" size="xs" color="red" leftSection={<IconTrash size={14} />} onClick={() => setDeleting(format)} data-test-subj="format-delete">
            {t('bottling.formats.delete')}
          </Button>
        </OnlineOnly>
      ),
    },
  ] : undefined

  return (
    <Stack gap="md">
      <Group justify="flex-end">
        {editable && (
          <OnlineOnly>
            <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={() => setEditing('new')} data-test-subj="format-new">{t('bottling.formats.new')}</Button>
          </OnlineOnly>
        )}
      </Group>
      <Box data-test-subj="format-table">
        <DataTable
          tableId="bottling-formats"
          loading={loading && formats.length === 0}
          error={error && formats.length === 0 ? error : undefined}
          onRetry={load}
          items={formats}
          columns={columns}
          actions={actions}
          rowHeader="name"
          caption={t('bottling.formats.caption')}
          searchProps={{ placeholder: t('bottling.formats.search') }}
          initialSort={{ field: 'position', direction: 'asc' }}
          noItemsMessage={t('bottling.formats.empty')}
          rowProps={(format) => ({ 'data-test-subj': `format-row-${format.code}` })}
        />
      </Box>
      {editing && (
        <FormatFlyout format={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={(saved) => {
          notify.success(t('bottling.formats.saved', { code: saved?.code ?? '' }))
          load()
        }} />
      )}
      {deleting && (
        <ConfirmModal
          title={t('bottling.formats.delete')}
          confirmLabel={t('bottling.formats.delete')}
          danger
          onlineOnly
          onConfirm={remove}
          onClose={() => setDeleting(null)}
        >
          {t('bottling.formats.delete_text', { code: deleting.code })}
        </ConfirmModal>
      )}
    </Stack>
  )
}

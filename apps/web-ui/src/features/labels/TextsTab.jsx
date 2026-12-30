import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, NativeSelect, Paper, SimpleGrid, Stack, Switch, Text, TextInput, Textarea, Title } from '@mantine/core'
import { IconCheck, IconPencil, IconPlus } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { onDataChanged } from '../../lib/api'
import { formatNumber } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, DecimalInput, ErrorAlert, FormDrawer, Notice, StatusBadge, notify } from '../../ui'
import { loadLegibility, loadTemplates, loadTexts, saveTemplate, saveText } from './labelsApi'
import { CATEGORIES, FIELDS, FRONT_FIXED, ORIGIN_CODES, PAGES, belowMinimum, labelsErrorText, mmValue, sizeValue } from './labelsModel'

const KEYS = Object.freeze({ category: 'category', origin: 'origin_code' })
const FRONT_DEFAULT = Object.freeze(['claims', 'organic', 'name', 'denomination', 'origin', 'quantity'])

// A category or an origin text: the owner's wording with its source; a change of the text takes
// the verification away (the server's); the confirmation is a separate action of the ADMINS.
function TextFlyout({ kind, row, onClose, onSaved }) {
  const { t } = useTranslation()
  const editing = Boolean(row)
  const key = KEYS[kind]
  const codes = kind === 'category' ? CATEGORIES : ORIGIN_CODES
  const [form, setForm] = useState(() => ({ [key]: row?.[key] ?? codes[0], text: row?.text ?? '', source: row?.source ?? '', is_active: row?.is_active ?? true }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const valid = form.text.trim() !== '' && form.text.trim().length <= 1000
  const set = (field) => (value) => setForm((previous) => ({ ...previous, [field]: value }))
  const submit = async (event) => {
    event?.preventDefault?.()
    if (busy || !valid) return
    setBusy(true)
    setError(null)
    const body = { text: form.text.trim(), source: form.source.trim(), is_active: form.is_active, ...(editing ? {} : { [key]: form[key] }) }
    try {
      onSaved(await saveText(kind, editing ? row.id : null, body))
      onClose()
    } catch (failure) {
      setError(labelsErrorText(t, failure, 'labels.texts.failed'))
    } finally {
      setBusy(false)
    }
  }
  const footer = (
    <Group justify="flex-end" gap="sm">
      <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="label-text-cancel">{t('labels.close')}</Button>
      <OnlineOnly>
        <Button variant="filled" onClick={submit} loading={busy} disabled={!valid} data-test-subj="label-text-save">{t('labels.save')}</Button>
      </OnlineOnly>
    </Group>
  )
  return (
    <FormDrawer title={t(`labels.texts.${kind}_${editing ? 'edit' : 'new'}`)} size="sm" onClose={onClose} onSubmit={submit} busy={busy} footer={footer}
      data-test-subj="label-text-flyout">
      <Text size="sm" c="dimmed" data-test-subj="label-text-not-seeded">{t('labels.texts.not_seeded')}</Text>
      <ErrorAlert error={error} data-test-subj="label-text-error" />
      <NativeSelect
        label={t(`labels.texts.${kind}_code`)}
        value={form[key]}
        onChange={(event) => set(key)(event.currentTarget.value)}
        data={codes.map((code) => ({ value: code, label: kind === 'category' ? t(`labels.categories.${code}`) : t(`labels.origins.${code}`, { defaultValue: code }) }))}
        disabled={busy || editing}
        data-test-subj="label-text-code"
      />
      <Textarea
        label={t('labels.texts.text')}
        description={editing && row.verified ? t('labels.texts.change_unverifies') : undefined}
        autosize
        minRows={4}
        maxLength={1000}
        value={form.text}
        onChange={(event) => set('text')(event.currentTarget.value)}
        disabled={busy}
        withAsterisk
        data-test-subj="label-text-text"
      />
      <TextInput
        label={t('labels.texts.source')}
        description={t('labels.texts.source_help')}
        maxLength={200}
        value={form.source}
        onChange={(event) => set('source')(event.currentTarget.value)}
        disabled={busy}
        data-test-subj="label-text-source"
      />
      <Switch
        label={t('labels.texts.active')}
        checked={form.is_active}
        onChange={(event) => set('is_active')(event.currentTarget.checked)}
        disabled={busy}
        data-test-subj="label-text-active"
      />
    </FormDrawer>
  )
}

// A template: the size of a label, the page, per field its panel and body; the bodies under the
// least one of the origin are marked. A template already printed changes into a new version.
function TemplateFlyout({ template, legibility, onClose, onSaved }) {
  const { t } = useTranslation()
  const editing = Boolean(template)
  const [form, setForm] = useState(() => ({
    code: template?.code ?? '', name: template?.name ?? '', page: template?.page ?? 'a4', width_mm: template?.width_mm ?? '70.0',
    height_mm: template?.height_mm ?? '50.0', margin_mm: template?.margin_mm ?? '3.0',
    fields: Object.fromEntries(FIELDS.map((field) => [field, {
      panel: template?.fields?.[field]?.panel ?? (FRONT_DEFAULT.includes(field) ? 'front' : 'back'),
      size_pt: template?.fields?.[field]?.size_pt ?? '',
    }])),
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const sizesOk = FIELDS.every((field) => form.fields[field].size_pt === '' || sizeValue(form.fields[field].size_pt) !== null)
  const valid = form.code.trim() !== '' && form.name.trim() !== '' && mmValue(form.width_mm, 10, 200) && mmValue(form.height_mm, 10, 287)
    && mmValue(form.margin_mm, 0, 30) !== null && sizesOk
  const set = (key) => (value) => setForm((previous) => ({ ...previous, [key]: value }))
  const setField = (field, key, value) => setForm((previous) => ({ ...previous, fields: { ...previous.fields, [field]: { ...previous.fields[field], [key]: value } } }))
  const submit = async (event) => {
    event?.preventDefault?.()
    if (busy || !valid) return
    setBusy(true)
    setError(null)
    const fields = Object.fromEntries(FIELDS.map((field) => [field, {
      panel: form.fields[field].panel, ...(form.fields[field].size_pt ? { size_pt: sizeValue(form.fields[field].size_pt) } : {}),
    }]))
    const body = { name: form.name.trim(), page: form.page, width_mm: mmValue(form.width_mm, 10, 200), height_mm: mmValue(form.height_mm, 10, 287),
      margin_mm: mmValue(form.margin_mm, 0, 30), fields, ...(editing ? {} : { code: form.code.trim().toUpperCase() }) }
    try {
      onSaved(await saveTemplate(editing ? template.id : null, body))
      onClose()
    } catch (failure) {
      setError(labelsErrorText(t, failure, 'labels.templates.failed'))
    } finally {
      setBusy(false)
    }
  }
  const footer = (
    <Group justify="flex-end" gap="sm">
      <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="label-template-cancel">{t('labels.close')}</Button>
      <OnlineOnly>
        <Button variant="filled" onClick={submit} loading={busy} disabled={!valid} data-test-subj="label-template-save">{t('labels.save')}</Button>
      </OnlineOnly>
    </Group>
  )
  return (
    <FormDrawer
      title={editing ? t('labels.templates.edit_title', { code: template.code, version: template.version }) : t('labels.templates.new_title')}
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      footer={footer}
      data-test-subj="label-template-flyout"
    >
      {editing && template.printed && <Notice tone="info" title={t('labels.templates.new_version')} data-test-subj="label-template-printed" />}
      {legibility && (
        <Text size="xs" c="dimmed" data-test-subj="label-template-legibility">
          {t('labels.templates.legibility', { min: formatNumber(legibility.min_body_pt), mm: formatNumber(legibility.threshold_mm), xheight: formatNumber(legibility.x_height_em, { maximumFractionDigits: 4 }) })}
        </Text>
      )}
      <ErrorAlert error={error} data-test-subj="label-template-error" />
      <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
        <TextInput label={t('labels.templates.code')} maxLength={32} value={form.code} onChange={(event) => set('code')(event.currentTarget.value)}
          disabled={busy || editing} withAsterisk data-test-subj="label-template-code" />
        <TextInput label={t('labels.templates.name')} maxLength={120} value={form.name} onChange={(event) => set('name')(event.currentTarget.value)}
          disabled={busy} withAsterisk data-test-subj="label-template-name" />
      </SimpleGrid>
      <SimpleGrid cols={{ base: 2, xs: 4 }} spacing="sm">
        <NativeSelect
          label={t('labels.templates.page')}
          value={form.page}
          onChange={(event) => set('page')(event.currentTarget.value)}
          data={PAGES.map((page) => ({ value: page, label: t(`labels.templates.page_${page}`) }))}
          disabled={busy}
          data-test-subj="label-template-page"
        />
        {['width_mm', 'height_mm', 'margin_mm'].map((field) => (
          <DecimalInput key={field} label={t(`labels.templates.${field}`)} unit="mm" value={form[field]} onChange={set(field)} disabled={busy}
            data-test-subj={`label-template-${field}`} />
        ))}
      </SimpleGrid>
      <Stack gap="xs">
        <Title order={4}>{t('labels.templates.fields')}</Title>
        {FIELDS.map((field) => (
          <Group key={field} gap="sm" wrap="nowrap" align="center">
            <Text size="sm" flex={2}>{t(`labels.fields_names.${field}`)}</Text>
            <NativeSelect
              flex={1}
              size="xs"
              aria-label={t('labels.templates.panel')}
              value={form.fields[field].panel}
              onChange={(event) => setField(field, 'panel', event.currentTarget.value)}
              data={['front', 'back'].map((panel) => ({ value: panel, label: t(`labels.templates.panel_${panel}`) }))}
              disabled={busy || FRONT_FIXED.includes(field)}
              data-test-subj={`label-template-field-${field}-panel`}
            />
            <DecimalInput
              flex={1}
              size="xs"
              unit="pt"
              aria-label={t('labels.templates.size')}
              placeholder={t('labels.templates.default_size')}
              value={form.fields[field].size_pt}
              onChange={(value) => setField(field, 'size_pt', value)}
              error={form.fields[field].size_pt !== '' && sizeValue(form.fields[field].size_pt) === null}
              disabled={busy}
              data-test-subj={`label-template-field-${field}-size`}
            />
            <Box w="6rem">
              {legibility && belowMinimum(form.fields[field].size_pt, legibility.min_body_pt) && (
                <StatusBadge tone="warning" data-test-subj={`label-template-below-${field}`}>{t('labels.templates.below')}</StatusBadge>
              )}
            </Box>
          </Group>
        ))}
      </Stack>
    </FormDrawer>
  )
}

// The category texts, the origin texts with their verification (confirmed by the ADMINS), and
// the templates.
export default function TextsTab({ user }) {
  const { t } = useTranslation()
  const editable = can(user, 'labels.write')
  const verifier = can(user, 'labels.policy')
  const [data, setData] = useState({ category: [], origin: [], templates: [], legibility: null })
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(null)
  const controller = useRef(null)

  const load = useCallback(async () => {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    try {
      const [category, origin, templates, legibility] = await Promise.all([
        loadTexts('category', { signal: request.signal }), loadTexts('origin', { signal: request.signal }), loadTemplates({ signal: request.signal }),
        // the legibility only marks the small bodies of a template: without it, nothing is marked
        loadLegibility({ signal: request.signal }).catch(() => null),
      ])
      setData({ category, origin, templates, legibility })
      setError(null)
    } catch (failure) {
      if (failure?.name === 'AbortError' || request.signal.aborted) return
      setError(labelsErrorText(t, failure, 'labels.texts.load_failed'))
    }
  }, [t])

  useEffect(() => {
    load()
    const stop = onDataChanged(['labels.'], () => load())
    return () => {
      stop()
      controller.current?.abort()
    }
  }, [load])

  const verify = async (kind, row) => {
    try {
      await saveText(kind, row.id, { verified: true })
      notify.success(t('labels.texts.verified_done'))
      load()
    } catch (failure) {
      notify.error(labelsErrorText(t, failure, 'labels.texts.failed'))
    }
  }

  const textColumns = (kind) => [
    { field: KEYS[kind], name: t(`labels.texts.${kind}_code`), render: (code) => (kind === 'category' ? t(`labels.categories.${code}`) : `${code} - ${t(`labels.origins.${code}`, { defaultValue: code })}`) },
    { field: 'text', name: t('labels.texts.text'), truncateText: { lines: 3 }, width: '28rem' },
    {
      field: 'verified', name: t('labels.texts.verified'),
      render: (verified, row) => (
        <StatusBadge tone={verified ? 'success' : 'warning'} data-test-subj={`label-text-verified-${kind}-${row[KEYS[kind]]}`}>
          {verified ? t('labels.texts.verified_yes') : t('labels.texts.verified_no')}
        </StatusBadge>
      ),
    },
    { field: 'is_active', name: t('labels.texts.active'), render: (active) => (active ? t('labels.yes') : t('labels.no')) },
  ]
  const textActions = (kind) => (editable ? [
    {
      name: t('labels.edit'),
      isPrimary: true,
      render: (row) => (
        <OnlineOnly showReason={false}>
          <Button variant="subtle" size="xs" leftSection={<IconPencil size={14} />} onClick={() => setEditing({ kind, row })} data-test-subj="label-text-edit">{t('labels.edit')}</Button>
        </OnlineOnly>
      ),
    },
    {
      name: t('labels.texts.verify'),
      isPrimary: true,
      available: (row) => verifier && !row.verified,
      render: (row) => (
        <OnlineOnly showReason={false}>
          <Button variant="subtle" size="xs" leftSection={<IconCheck size={14} />} onClick={() => verify(kind, row)} data-test-subj="label-text-verify">{t('labels.texts.verify')}</Button>
        </OnlineOnly>
      ),
    },
  ] : undefined)

  const templateColumns = [
    { field: 'code', name: t('labels.templates.code') },
    { field: 'version', name: t('labels.templates.version'), render: (version) => `v${version}` },
    { field: 'name', name: t('labels.templates.name') },
    { field: 'page', name: t('labels.templates.page'), render: (page, row) => `${t(`labels.templates.page_${page}`)} · ${formatNumber(row.width_mm)} × ${formatNumber(row.height_mm)} mm` },
    { field: 'columns', name: t('labels.templates.grid'), render: (columns, row) => `${columns} × ${row.rows}` },
    { field: 'is_active', name: t('labels.texts.active'), render: (active) => (active ? t('labels.yes') : t('labels.no')) },
  ]
  const templateActions = editable ? [{
    name: t('labels.edit'),
    isPrimary: true,
    available: (row) => row.is_active,
    render: (row) => (
      <OnlineOnly showReason={false}>
        <Button variant="subtle" size="xs" leftSection={<IconPencil size={14} />} onClick={() => setEditing({ kind: 'template', row })} data-test-subj="label-template-edit">{t('labels.edit')}</Button>
      </OnlineOnly>
    ),
  }] : undefined

  const section = (kind) => (
    <Paper withBorder p="md" data-test-subj={`label-texts-${kind}`}>
      <Stack gap="sm">
        <Group justify="space-between" align="center">
          <Title order={3} size="h5">{t(`labels.texts.${kind}_title`)}</Title>
          {editable && (
            <OnlineOnly>
              <Button variant="default" size="xs" leftSection={<IconPlus size={14} />} onClick={() => setEditing({ kind, row: null })} data-test-subj={`label-text-new-${kind}`}>
                {t('labels.texts.new')}
              </Button>
            </OnlineOnly>
          )}
        </Group>
        <DataTable
          items={data[kind]}
          columns={textColumns(kind)}
          actions={textActions(kind)}
          searchable={false}
          caption={t(`labels.texts.${kind}_title`)}
          noItemsMessage={t('labels.texts.empty')}
          rowProps={(row) => ({ 'data-test-subj': `label-text-row-${kind}-${row[KEYS[kind]]}` })}
        />
      </Stack>
    </Paper>
  )

  return (
    <Stack gap="md">
      <Text size="sm" c="dimmed" data-test-subj="label-texts-help">{t('labels.texts.description')}</Text>
      <ErrorAlert error={error} data-test-subj="label-texts-error" />
      {section('category')}
      {section('origin')}
      <Paper withBorder p="md" data-test-subj="label-templates">
        <Stack gap="sm">
          <Group justify="space-between" align="center">
            <Title order={3} size="h5">{t('labels.templates.title')}</Title>
            {editable && (
              <OnlineOnly>
                <Button variant="default" size="xs" leftSection={<IconPlus size={14} />} onClick={() => setEditing({ kind: 'template', row: null })} data-test-subj="label-template-new">
                  {t('labels.templates.new')}
                </Button>
              </OnlineOnly>
            )}
          </Group>
          <DataTable
            items={data.templates}
            columns={templateColumns}
            actions={templateActions}
            searchable={false}
            caption={t('labels.templates.title')}
            noItemsMessage={t('labels.templates.empty')}
            rowProps={(row) => ({ 'data-test-subj': `label-template-row-${row.code}-v${row.version}` })}
          />
        </Stack>
      </Paper>
      {editing && editing.kind !== 'template' && (
        <TextFlyout kind={editing.kind} row={editing.row} onClose={() => setEditing(null)} onSaved={() => {
          notify.success(t('labels.texts.saved'))
          load()
        }} />
      )}
      {editing && editing.kind === 'template' && (
        <TemplateFlyout template={editing.row} legibility={data.legibility} onClose={() => setEditing(null)} onSaved={(saved) => {
          notify.success(t('labels.templates.saved', { code: saved?.code ?? '', version: saved?.version ?? '' }))
          load()
        }} />
      )}
    </Stack>
  )
}

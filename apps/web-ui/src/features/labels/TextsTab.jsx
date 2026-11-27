import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiPanel,
  EuiSelect,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { onDataChanged } from '../../lib/api'
import { formatNumber } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { loadLegibility, loadTemplates, loadTexts, saveTemplate, saveText } from './labelsApi'
import { CATEGORIES, FIELDS, FRONT_FIXED, ORIGIN_CODES, PAGES, belowMinimum, labelsErrorText, mmValue, sizeValue } from './labelsModel'

const KEYS = Object.freeze({ category: 'category', origin: 'origin_code' })

// A category or an origin text (`label-text-flyout`, `label-text-<field>`, `label-text-save`):
// the owner's wording with its source; a change of the text takes the verification away (the
// server's); the confirmation is a separate action of the ADMINS (`label-text-verify`).
function TextFlyout({ kind, row, onClose, onSaved }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const editing = Boolean(row)
  const key = KEYS[kind]
  const codes = kind === 'category' ? CATEGORIES : ORIGIN_CODES
  const [form, setForm] = useState(() => ({ [key]: row?.[key] ?? codes[0], text: row?.text ?? '', source: row?.source ?? '', is_active: row?.is_active ?? true }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const valid = form.text.trim() !== '' && form.text.trim().length <= 1000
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
  return (
    <EuiFlyout onClose={onClose} size="s" ownFocus aria-labelledby="label-text-title" data-test-subj="label-text-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="label-text-title">{t(`labels.texts.${kind}_${editing ? 'edit' : 'new'}`)}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiCallOut size="s" iconType="iInCircle" title={t('labels.texts.not_seeded')} data-test-subj="label-text-not-seeded" />
        <EuiSpacer size="m" />
        <EuiForm component="form" id="label-text-form" onSubmit={submit} noValidate>
          <EuiFormRow label={t(`labels.texts.${kind}_code`)} fullWidth>
            <EuiSelect fullWidth value={form[key]} disabled={busy || editing} onChange={(event) => setForm({ ...form, [key]: event.target.value })}
              options={codes.map((code) => ({ value: code, text: kind === 'category' ? t(`labels.categories.${code}`) : t(`labels.origins.${code}`, { defaultValue: code }) }))}
              data-test-subj="label-text-code" />
          </EuiFormRow>
          <EuiFormRow label={t('labels.texts.text')} fullWidth helpText={editing && row.verified ? t('labels.texts.change_unverifies') : undefined}>
            <EuiTextArea fullWidth rows={4} maxLength={1000} value={form.text} disabled={busy} onChange={(event) => setForm({ ...form, text: event.target.value })}
              data-test-subj="label-text-text" />
          </EuiFormRow>
          <EuiFormRow label={t('labels.texts.source')} fullWidth helpText={t('labels.texts.source_help')}>
            <EuiFieldText fullWidth maxLength={200} value={form.source} disabled={busy} onChange={(event) => setForm({ ...form, source: event.target.value })}
              data-test-subj="label-text-source" />
          </EuiFormRow>
          <EuiFormRow fullWidth>
            <EuiSwitch label={t('labels.texts.active')} checked={form.is_active} disabled={busy} onChange={(event) => setForm({ ...form, is_active: event.target.checked })}
              data-test-subj="label-text-active" />
          </EuiFormRow>
          {error && <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="label-text-error" />}
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}><EuiButtonEmpty onClick={onClose} isDisabled={busy} css={target} data-test-subj="label-text-cancel">{t('labels.close')}</EuiButtonEmpty></EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton type="submit" form="label-text-form" fill isLoading={busy} isDisabled={!valid} css={target} data-test-subj="label-text-save">{t('labels.save')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

// A template (`label-template-flyout`, `label-template-<field>`, the field rows
// `label-template-field-<field>-panel` and `-size`, `label-template-save`): the size of a label,
// the page, per field its panel and body; the bodies under the least one of the origin are marked
// (`label-template-below-<field>`). A template already printed changes into a new version.
function TemplateFlyout({ template, legibility, onClose, onSaved }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const editing = Boolean(template)
  const [form, setForm] = useState(() => ({
    code: template?.code ?? '', name: template?.name ?? '', page: template?.page ?? 'a4', width_mm: template?.width_mm ?? '70.0',
    height_mm: template?.height_mm ?? '50.0', margin_mm: template?.margin_mm ?? '3.0',
    fields: Object.fromEntries(FIELDS.map((field) => [field, { panel: template?.fields?.[field]?.panel ?? (['claims', 'organic', 'name', 'denomination', 'origin', 'quantity'].includes(field) ? 'front' : 'back'),
      size_pt: template?.fields?.[field]?.size_pt ?? '' }])),
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const sizesOk = FIELDS.every((field) => form.fields[field].size_pt === '' || sizeValue(form.fields[field].size_pt) !== null)
  const valid = form.code.trim() !== '' && form.name.trim() !== '' && mmValue(form.width_mm, 10, 200) && mmValue(form.height_mm, 10, 287)
    && mmValue(form.margin_mm, 0, 30) !== null && sizesOk
  const setField = (field, key, value) => setForm({ ...form, fields: { ...form.fields, [field]: { ...form.fields[field], [key]: value } } })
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
  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="label-template-title" data-test-subj="label-template-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="label-template-title">{editing ? t('labels.templates.edit_title', { code: template.code, version: template.version }) : t('labels.templates.new_title')}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {editing && template.printed && (
          <><EuiCallOut size="s" iconType="iInCircle" title={t('labels.templates.new_version')} data-test-subj="label-template-printed" /><EuiSpacer size="m" /></>
        )}
        {legibility && (
          <><EuiText size="xs" color="subdued" data-test-subj="label-template-legibility">
            <p>{t('labels.templates.legibility', { min: formatNumber(legibility.min_body_pt), mm: formatNumber(legibility.threshold_mm), xheight: formatNumber(legibility.x_height_em, { maximumFractionDigits: 4 }) })}</p>
          </EuiText><EuiSpacer size="s" /></>
        )}
        <EuiForm component="form" id="label-template-form" onSubmit={submit} noValidate>
          <EuiFlexGroup gutterSize="m" wrap>
            <EuiFlexItem>
              <EuiFormRow label={t('labels.templates.code')}>
                <EuiFieldText maxLength={32} value={form.code} disabled={busy || editing} onChange={(event) => setForm({ ...form, code: event.target.value })} data-test-subj="label-template-code" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem>
              <EuiFormRow label={t('labels.templates.name')}>
                <EuiFieldText maxLength={120} value={form.name} disabled={busy} onChange={(event) => setForm({ ...form, name: event.target.value })} data-test-subj="label-template-name" />
              </EuiFormRow>
            </EuiFlexItem>
          </EuiFlexGroup>
          <EuiFlexGroup gutterSize="m" wrap>
            <EuiFlexItem>
              <EuiFormRow label={t('labels.templates.page')}>
                <EuiSelect value={form.page} disabled={busy} onChange={(event) => setForm({ ...form, page: event.target.value })}
                  options={PAGES.map((page) => ({ value: page, text: t(`labels.templates.page_${page}`) }))} data-test-subj="label-template-page" />
              </EuiFormRow>
            </EuiFlexItem>
            {['width_mm', 'height_mm', 'margin_mm'].map((field) => (
              <EuiFlexItem key={field}>
                <EuiFormRow label={t(`labels.templates.${field}`)}>
                  <EuiFieldText inputMode="decimal" append="mm" value={form[field]} disabled={busy} onChange={(event) => setForm({ ...form, [field]: event.target.value })}
                    data-test-subj={`label-template-${field}`} />
                </EuiFormRow>
              </EuiFlexItem>
            ))}
          </EuiFlexGroup>
          <EuiSpacer size="m" />
          <EuiTitle size="xxs"><h3>{t('labels.templates.fields')}</h3></EuiTitle>
          <EuiSpacer size="s" />
          {FIELDS.map((field) => (
            <EuiFlexGroup key={field} gutterSize="s" alignItems="center" responsive={false}>
              <EuiFlexItem grow={2}><EuiText size="s">{t(`labels.fields_names.${field}`)}</EuiText></EuiFlexItem>
              <EuiFlexItem grow={1}>
                <EuiSelect compressed value={form.fields[field].panel} disabled={busy || FRONT_FIXED.includes(field)} aria-label={t('labels.templates.panel')}
                  onChange={(event) => setField(field, 'panel', event.target.value)}
                  options={['front', 'back'].map((panel) => ({ value: panel, text: t(`labels.templates.panel_${panel}`) }))} data-test-subj={`label-template-field-${field}-panel`} />
              </EuiFlexItem>
              <EuiFlexItem grow={1}>
                <EuiFieldText compressed inputMode="decimal" append="pt" placeholder={t('labels.templates.default_size')} value={form.fields[field].size_pt}
                  aria-label={t('labels.templates.size')} disabled={busy} isInvalid={form.fields[field].size_pt !== '' && sizeValue(form.fields[field].size_pt) === null}
                  onChange={(event) => setField(field, 'size_pt', event.target.value)} data-test-subj={`label-template-field-${field}-size`} />
              </EuiFlexItem>
              <EuiFlexItem grow={false} style={{ width: '6rem' }}>
                {legibility && belowMinimum(form.fields[field].size_pt, legibility.min_body_pt)
                  ? <EuiBadge color="warning" data-test-subj={`label-template-below-${field}`}>{t('labels.templates.below')}</EuiBadge> : null}
              </EuiFlexItem>
            </EuiFlexGroup>
          ))}
          {error && <><EuiSpacer size="m" /><EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="label-template-error" /></>}
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}><EuiButtonEmpty onClick={onClose} isDisabled={busy} css={target} data-test-subj="label-template-cancel">{t('labels.close')}</EuiButtonEmpty></EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton type="submit" form="label-template-form" fill isLoading={busy} isDisabled={!valid} css={target} data-test-subj="label-template-save">{t('labels.save')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

// "Testi e modelli" (`products-tab-texts`): the category texts (`label-texts-category`), the
// origin texts (`label-texts-origin`), rows `label-text-row-<kind>-<code>`, with their
// verification (`label-text-verified-<kind>-<code>`, confirmed by the ADMINS with
// `label-text-verify`), and the templates (`label-templates`, rows `label-template-row-<code>`).
export default function TextsTab({ user }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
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
      addToast({ title: t('labels.texts.verified_done'), color: 'success' })
      load()
    } catch (failure) {
      addToast({ title: labelsErrorText(t, failure, 'labels.texts.failed'), color: 'danger' })
    }
  }

  const textColumns = (kind) => [
    { field: KEYS[kind], name: t(`labels.texts.${kind}_code`), render: (code) => (kind === 'category' ? t(`labels.categories.${code}`) : `${code} - ${t(`labels.origins.${code}`, { defaultValue: code })}`) },
    { field: 'text', name: t('labels.texts.text'), render: (text) => <EuiText size="s">{text}</EuiText> },
    {
      field: 'verified', name: t('labels.texts.verified'),
      render: (verified, row) => (
        <EuiBadge color={verified ? 'success' : 'warning'} data-test-subj={`label-text-verified-${kind}-${row[KEYS[kind]]}`}>
          {verified ? t('labels.texts.verified_yes') : t('labels.texts.verified_no')}
        </EuiBadge>
      ),
    },
    { field: 'is_active', name: t('labels.texts.active'), render: (active) => (active ? t('labels.yes') : t('labels.no')) },
    ...(editable ? [{
      field: 'id', name: t('labels.actions'),
      render: (_id, row) => (
        <EuiFlexGroup gutterSize="xs" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <OnlineOnly showReason={false}>
              <EuiButtonEmpty size="s" iconType="pencil" onClick={() => setEditing({ kind, row })} css={target} data-test-subj="label-text-edit">{t('labels.edit')}</EuiButtonEmpty>
            </OnlineOnly>
          </EuiFlexItem>
          {verifier && !row.verified && (
            <EuiFlexItem grow={false}>
              <OnlineOnly showReason={false}>
                <EuiButtonEmpty size="s" iconType="check" onClick={() => verify(kind, row)} css={target} data-test-subj="label-text-verify">{t('labels.texts.verify')}</EuiButtonEmpty>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      ),
    }] : []),
  ]

  const templateColumns = [
    { field: 'code', name: t('labels.templates.code') },
    { field: 'version', name: t('labels.templates.version'), render: (version) => `v${version}` },
    { field: 'name', name: t('labels.templates.name') },
    { field: 'page', name: t('labels.templates.page'), render: (page, row) => `${t(`labels.templates.page_${page}`)} · ${formatNumber(row.width_mm)} × ${formatNumber(row.height_mm)} mm` },
    { field: 'columns', name: t('labels.templates.grid'), render: (columns, row) => `${columns} × ${row.rows}` },
    { field: 'is_active', name: t('labels.texts.active'), render: (active) => (active ? t('labels.yes') : t('labels.no')) },
    ...(editable ? [{
      field: 'id', name: t('labels.actions'),
      render: (_id, row) => (row.is_active ? (
        <OnlineOnly showReason={false}>
          <EuiButtonEmpty size="s" iconType="pencil" onClick={() => setEditing({ kind: 'template', row })} css={target} data-test-subj="label-template-edit">{t('labels.edit')}</EuiButtonEmpty>
        </OnlineOnly>
      ) : null),
    }] : []),
  ]

  const section = (kind) => (
    <EuiPanel hasBorder paddingSize="m" data-test-subj={`label-texts-${kind}`}>
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false}>
        <EuiFlexItem><EuiTitle size="xs"><h3>{t(`labels.texts.${kind}_title`)}</h3></EuiTitle></EuiFlexItem>
        {editable && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton size="s" iconType="plus" onClick={() => setEditing({ kind, row: null })} css={target} data-test-subj={`label-text-new-${kind}`}>{t('labels.texts.new')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="s" />
      <EuiBasicTable items={data[kind]} columns={textColumns(kind)} noItemsMessage={t('labels.texts.empty')} tableCaption={t(`labels.texts.${kind}_title`)}
        rowProps={(row) => ({ 'data-test-subj': `label-text-row-${kind}-${row[KEYS[kind]]}` })} />
    </EuiPanel>
  )

  return (
    <>
      <EuiCallOut size="s" iconType="iInCircle" title={t('labels.texts.description')} data-test-subj="label-texts-help" />
      {error && <><EuiSpacer size="m" /><EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="label-texts-error" /></>}
      <EuiSpacer size="m" />
      {section('category')}
      <EuiSpacer size="m" />
      {section('origin')}
      <EuiSpacer size="m" />
      <EuiPanel hasBorder paddingSize="m" data-test-subj="label-templates">
        <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false}>
          <EuiFlexItem><EuiTitle size="xs"><h3>{t('labels.templates.title')}</h3></EuiTitle></EuiFlexItem>
          {editable && (
            <EuiFlexItem grow={false}>
              <OnlineOnly>
                <EuiButton size="s" iconType="plus" onClick={() => setEditing({ kind: 'template', row: null })} css={target} data-test-subj="label-template-new">{t('labels.templates.new')}</EuiButton>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
        <EuiSpacer size="s" />
        <EuiBasicTable items={data.templates} columns={templateColumns} noItemsMessage={t('labels.templates.empty')} tableCaption={t('labels.templates.title')}
          rowProps={(row) => ({ 'data-test-subj': `label-template-row-${row.code}-v${row.version}` })} />
      </EuiPanel>
      {editing && editing.kind !== 'template' && (
        <TextFlyout kind={editing.kind} row={editing.row} onClose={() => setEditing(null)} onSaved={() => {
          addToast({ title: t('labels.texts.saved'), color: 'success' })
          load()
        }} />
      )}
      {editing && editing.kind === 'template' && (
        <TemplateFlyout template={editing.row} legibility={data.legibility} onClose={() => setEditing(null)} onSaved={(saved) => {
          addToast({ title: t('labels.templates.saved', { code: saved?.code ?? '', version: saved?.version ?? '' }), color: 'success' })
          load()
        }} />
      )}
    </>
  )
}

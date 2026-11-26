import { useCallback, useEffect, useState } from 'react'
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
  EuiSelect,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, onDataChanged } from '../../lib/api'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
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
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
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

  return (
    <EuiFlyout onClose={onClose} size="s" ownFocus aria-labelledby="quality-line-title" data-test-subj="quality-line-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s"><h2 id="quality-line-title">{line ? t('quality.lines.edit_title', { code: line.code }) : t('quality.lines.new_title')}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiText size="s"><p>{t('quality.lines.help')}</p></EuiText>
        <EuiSpacer size="m" />
        <EuiForm component="form" onSubmit={submit}>
          {!line && (
            <EuiFormRow fullWidth label={t('quality.lines.fields.code')} isInvalid={form.code !== '' && invalid.includes('code')} error={t('quality.lines.code_invalid')}>
              <EuiFieldText fullWidth maxLength={16} value={form.code} onChange={(event) => set('code')(event.target.value)} data-test-subj="quality-line-code" />
            </EuiFormRow>
          )}
          <EuiFormRow fullWidth label={t('quality.lines.fields.name')}>
            <EuiFieldText fullWidth maxLength={80} value={form.name} onChange={(event) => set('name')(event.target.value)} data-test-subj="quality-line-name" />
          </EuiFormRow>
          <EuiFormRow fullWidth label={t('quality.lines.fields.extraction_system')} helpText={t('quality.lines.system_help')}>
            <EuiSelect fullWidth value={form.extraction_system} onChange={(event) => set('extraction_system')(event.target.value)}
              options={SYSTEMS.map((value) => ({ value, text: t(`quality.systems.${value || 'unset'}`) }))} data-test-subj="quality-line-system" />
          </EuiFormRow>
          {Object.entries(DECIMALS).map(([field, decimals]) => (
            <EuiFormRow key={field} fullWidth label={t(`quality.lines.fields.${field}`)} helpText={t('quality.analyses.decimals', { count: decimals })}
              isInvalid={invalid.includes(field)} error={t('quality.analyses.invalid_value', { count: decimals })}>
              <EuiFieldText fullWidth inputMode="decimal" value={form[field]} onChange={(event) => set(field)(event.target.value)}
                isInvalid={invalid.includes(field)} data-test-subj={`quality-line-${field.replaceAll('_', '-')}`} />
            </EuiFormRow>
          ))}
          <EuiFormRow fullWidth label={t('quality.lines.fields.notes')}>
            <EuiTextArea fullWidth rows={2} maxLength={2000} value={form.notes} onChange={(event) => set('notes')(event.target.value)} data-test-subj="quality-line-notes" />
          </EuiFormRow>
          <EuiFormRow fullWidth>
            <EuiSwitch label={t('quality.lines.fields.is_active')} checked={form.is_active} onChange={(event) => set('is_active')(event.target.checked)} data-test-subj="quality-line-active" />
          </EuiFormRow>
          {error && <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="quality-line-error" />}
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}><EuiButtonEmpty onClick={onClose} css={target} data-test-subj="quality-line-cancel">{t('quality.cancel')}</EuiButtonEmpty></EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill isLoading={busy} isDisabled={!valid} onClick={submit} css={target} data-test-subj="quality-line-save">{t('quality.save')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

// The tab "Linee di lavorazione" (`quality-tab-lines`; parere-ondata-g.md §0 G0-2, §1.2): the
// processing lines (`quality-line-row-<code>`) with their extraction system
// (`quality-line-system-<code>`: a press gives only "prima spremitura a freddo", a centrifuge or the
// percolation only "estratto a freddo"), active, the ratios of the by-products; their warnings
// (`quality-line-warning-<code>-<warning>`: system not set, a change after the cold declaration).
// The STAFF read them; the ADMINS (can(user, 'quality.policy')) create and change them
// (`quality-line-new`, `quality-line-edit-<code>`). Never deleted: deactivated.
// Props: { user }
export default function LinesTab({ user }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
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
    { field: 'capacity_t_per_8h', name: t('quality.lines.fields.capacity_t_per_8h'), render: (value) => value ?? '—' },
    {
      field: 'warnings', name: t('quality.lines.warnings'),
      render: (warnings, line) => (
        <EuiFlexGroup gutterSize="xs" wrap responsive={false}>
          {warnings.map((warning) => (
            <EuiFlexItem grow={false} key={warning.code}>
              <EuiBadge color="warning" data-test-subj={`quality-line-warning-${line.code}-${warning.code}`}>{codeText(warning.code, warning)}</EuiBadge>
            </EuiFlexItem>
          ))}
        </EuiFlexGroup>
      ),
    },
    {
      name: t('quality.actions'),
      render: (line) => (editable ? (
        <EuiButtonEmpty size="s" iconType="pencil" onClick={() => setEditing(line)} css={target} data-test-subj={`quality-line-edit-${line.code}`}>{t('quality.edit')}</EuiButtonEmpty>
      ) : null),
    },
  ]

  return (
    <div data-test-subj="quality-lines">
      <EuiFlexGroup alignItems="center" responsive={false}>
        <EuiFlexItem><EuiText size="s" color="subdued"><p>{t('quality.lines.description')}</p></EuiText></EuiFlexItem>
        {editable && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton size="s" iconType="plusInCircle" onClick={() => setEditing('new')} css={target} data-test-subj="quality-line-new">{t('quality.lines.new')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      {!editable && (
        <>
          <EuiCallOut size="s" iconType="lock" title={t('quality.lines.read_only')} data-test-subj="quality-lines-readonly" />
          <EuiSpacer size="m" />
        </>
      )}
      {error && (
        <>
          <EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="quality-lines-error">
            <EuiButton size="s" color="danger" onClick={() => load()} css={target} data-test-subj="quality-lines-retry">{t('quality.retry')}</EuiButton>
          </EuiCallOut>
          <EuiSpacer size="m" />
        </>
      )}
      <EuiBasicTable tableCaption={t('quality.lines.caption')} items={lines ?? []} columns={columns} loading={lines === null && !error}
        rowProps={(line) => ({ 'data-test-subj': `quality-line-row-${line.code}` })} noItemsMessage={t('quality.lines.empty')} data-test-subj="quality-lines-table" />
      {editing && (
        <LineFlyout line={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onDone={(line) => {
          setEditing(null)
          addToast({ title: t('quality.lines.saved', { code: line.code }), color: 'success' })
          load()
        }} />
      )}
    </div>
  )
}

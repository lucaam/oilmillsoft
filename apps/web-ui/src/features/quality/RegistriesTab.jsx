import { useState } from 'react'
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
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch } from '../../lib/api'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { useIdempotentSend } from '../sian/sianApi'
import { paths, qualityErrorText } from './qualityApi'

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

// A laboratory (ISO/IEC 17025 accreditation, ACCREDIA in Italy) or a tasting panel (recognised
// by the MASAF, with its yearly review), created or changed (`quality-<kind>-flyout`, fields
// `quality-<kind>-<field>`, `quality-<kind>-save`); never deleted, deactivated.
function RegistryFlyout({ kind, item, onClose, onDone }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const spec = KINDS[kind]
  const [form, setForm] = useState(() => ({
    ...Object.fromEntries(spec.fields.map(([field]) => [field, item?.[field] ?? ''])), is_active: item?.is_active ?? true,
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const sender = useIdempotentSend()
  const changes = registryChanges(kind, item, form)
  const valid = form.name.trim().length > 0 && Object.keys(changes).length > 0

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

  return (
    <EuiFlyout onClose={onClose} size="s" ownFocus aria-labelledby={`quality-${kind}-title`} data-test-subj={`quality-${kind}-flyout`}>
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s"><h2 id={`quality-${kind}-title`}>{t(`quality.registries.${kind}.${item ? 'edit_title' : 'new_title'}`)}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiText size="s"><p>{t(`quality.registries.${kind}.help`)}</p></EuiText>
        <EuiSpacer size="m" />
        <EuiForm component="form" onSubmit={submit}>
          {spec.fields.map(([field, type, max]) => (
            <EuiFormRow key={field} fullWidth label={t(`quality.registries.${kind}.fields.${field}`)}>
              {type === 'area' ? (
                <EuiTextArea fullWidth rows={2} maxLength={max} value={form[field]} onChange={(event) => setForm((previous) => ({ ...previous, [field]: event.target.value }))}
                  data-test-subj={`quality-${kind}-${field.replaceAll('_', '-')}`} />
              ) : (
                <EuiFieldText fullWidth type={type === 'date' ? 'date' : 'text'} maxLength={max} value={form[field]}
                  onChange={(event) => setForm((previous) => ({ ...previous, [field]: event.target.value }))} data-test-subj={`quality-${kind}-${field.replaceAll('_', '-')}`} />
              )}
            </EuiFormRow>
          ))}
          {item && (
            <EuiFormRow fullWidth>
              <EuiSwitch label={t('quality.registries.active')} checked={form.is_active} onChange={(event) => setForm((previous) => ({ ...previous, is_active: event.target.checked }))}
                data-test-subj={`quality-${kind}-active`} />
            </EuiFormRow>
          )}
          {error && <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj={`quality-${kind}-error`} />}
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} css={target} data-test-subj={`quality-${kind}-cancel`}>{t('quality.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill isLoading={busy} isDisabled={!valid} onClick={submit} css={target} data-test-subj={`quality-${kind}-save`}>{t('quality.save')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

function Registry({ kind, items, user, onChanged }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const [editing, setEditing] = useState(null)
  const spec = KINDS[kind]
  const canWrite = can(user, 'quality.write')
  const columns = [
    { field: 'name', name: t(`quality.registries.${kind}.fields.name`), render: (name, item) => <strong data-test-subj={`quality-${kind}-name-${item.id}`}>{name}</strong> },
    ...(kind === 'laboratory'
      ? [{ field: 'accreditation_number', name: t('quality.registries.laboratory.fields.accreditation_number'), render: (value, item) => [item.accreditation_body, value].filter(Boolean).join(' ') || '—' },
        { field: 'accreditation_expires_on', name: t('quality.registries.laboratory.fields.accreditation_expires_on'), render: (value) => value ?? '—' }]
      : [{ field: 'recognition_ref', name: t('quality.registries.panel.fields.recognition_ref'), render: (value) => value || '—' },
        { field: 'review_due_on', name: t('quality.registries.panel.fields.review_due_on'), render: (value) => value ?? '—' }]),
    {
      field: 'state', name: t('quality.registries.state'),
      render: (state, item) => (
        <EuiFlexGroup gutterSize="xs" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiBadge color={state === spec.good ? 'success' : 'warning'} data-test-subj={`quality-${kind}-state-${item.id}`}>{t(`quality.${spec.states}.${state}`)}</EuiBadge>
          </EuiFlexItem>
          {!item.is_active && <EuiFlexItem grow={false}><EuiBadge color="default">{t('quality.registries.inactive')}</EuiBadge></EuiFlexItem>}
        </EuiFlexGroup>
      ),
    },
    {
      name: t('quality.actions'),
      render: (item) => (canWrite ? (
        <EuiButtonEmpty size="s" iconType="pencil" onClick={() => setEditing(item)} css={target} data-test-subj={`quality-${kind}-edit-${item.id}`}>{t('quality.edit')}</EuiButtonEmpty>
      ) : null),
    },
  ]
  return (
    <div data-test-subj={`quality-${kind}s`}>
      <EuiFlexGroup alignItems="center" responsive={false}>
        <EuiFlexItem><EuiTitle size="xs"><h3>{t(`quality.registries.${kind}.title`)}</h3></EuiTitle></EuiFlexItem>
        {canWrite && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton size="s" iconType="plusInCircle" onClick={() => setEditing('new')} css={target} data-test-subj={`quality-${kind}-new`}>
                {t(`quality.registries.${kind}.new`)}
              </EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="s" />
      <EuiBasicTable tableCaption={t(`quality.registries.${kind}.title`)} items={items} columns={columns} noItemsMessage={t(`quality.registries.${kind}.empty`)}
        rowProps={(item) => ({ 'data-test-subj': `quality-${kind}-row-${item.id}` })} data-test-subj={`quality-${kind}s-table`} />
      {editing && (
        <RegistryFlyout kind={kind} item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onDone={(row) => {
          setEditing(null)
          addToast({ title: t(`quality.registries.${kind}.saved`, { name: row.name }), color: 'success' })
          onChanged()
        }} />
      )}
    </div>
  )
}

// The tab "Laboratori e panel" (`quality-tab-registries`; §1.2): the laboratories with their
// accreditation (`quality-laboratory-state-<id>`: accredited, expired, not accredited) and the
// tasting panels with their recognition (`quality-panel-state-<id>`); created and changed with
// can(user, 'quality.write'). A laboratory not accredited or a panel not recognised does not stop
// the self-control: the classification asks a confirmation (policy).
// Props: { user, laboratories, panels, error, onChanged }
export default function RegistriesTab({ user, laboratories = [], panels = [], error = '', onChanged }) {
  return (
    <div data-test-subj="quality-registries">
      {error && (
        <>
          <EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="quality-registries-error" />
          <EuiSpacer size="m" />
        </>
      )}
      <Registry kind="laboratory" items={laboratories} user={user} onChanged={onChanged} />
      <EuiSpacer size="xl" />
      <Registry kind="panel" items={panels} user={user} onChanged={onChanged} />
    </div>
  )
}

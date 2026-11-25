import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldNumber,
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
  EuiTitle,
} from '@elastic/eui'
import DataTable from '../../components/DataTable'
import { can } from '../../capabilities'
import useDialog from '../../hooks/useDialog'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, fetchAll, onDataChanged } from '../../lib/api'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { FORMAT_KINDS, bottlingErrorText, capacityText, litersText } from './bottlingModel'

const EMPTY = Object.freeze({ code: '', name: '', kind: 'bottle', capacity_liters: '', for_catering: false, is_active: true, price_list_item_code: '', position: '0' })

// One format (ADMINS, can(user, 'formats.write')): new or edited (`format-flyout`, fields
// `format-<field>`, `format-save`, `format-delete`). A format in use keeps its code, kind,
// capacity and catering use (409 format_in_use): it is deactivated instead.
function FormatFlyout({ format, onClose, onSaved }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const editing = Boolean(format)
  const [form, setForm] = useState(() => (format ? {
    ...format, capacity_liters: String(format.capacity_liters), position: String(format.position ?? 0),
  } : { ...EMPTY }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const frozen = editing && format.in_use
  const set = (key) => (value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setError(null)
  }
  const capacity = String(form.capacity_liters).trim().replace(',', '.')
  const capacityOk = /^\d+(\.\d{1,3})?$/.test(capacity) && Number(capacity) > 0
  const valid = form.code.trim() !== '' && form.name.trim() !== '' && capacityOk && /^\d+$/.test(String(form.position))

  const save = async (event) => {
    event?.preventDefault?.()
    if (busy || !valid) return
    setBusy(true)
    setError(null)
    const body = {
      name: form.name.trim(), is_active: form.is_active, price_list_item_code: form.price_list_item_code.trim(), position: Number(form.position),
      ...(frozen ? {} : { code: form.code.trim().toUpperCase(), kind: form.kind, capacity_liters: capacity, for_catering: form.for_catering }),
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

  return (
    <EuiFlyout onClose={onClose} size="s" ownFocus aria-labelledby="format-flyout-title" data-test-subj="format-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="format-flyout-title">{editing ? t('bottling.formats.edit_title', { code: format.code }) : t('bottling.formats.new_title')}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {frozen && (
          <>
            <EuiCallOut size="s" iconType="lock" title={t('bottling.formats.in_use_help')} data-test-subj="format-in-use" />
            <EuiSpacer size="m" />
          </>
        )}
        <EuiForm component="form" id="format-form" onSubmit={save} noValidate>
          <EuiFormRow label={t('bottling.formats.code')} fullWidth helpText={t('bottling.formats.code_help')}>
            <EuiFieldText fullWidth maxLength={16} value={form.code} onChange={(event) => set('code')(event.target.value)} disabled={busy || frozen} data-test-subj="format-code" />
          </EuiFormRow>
          <EuiFormRow label={t('bottling.formats.name')} fullWidth>
            <EuiFieldText fullWidth maxLength={80} value={form.name} onChange={(event) => set('name')(event.target.value)} disabled={busy} data-test-subj="format-name" />
          </EuiFormRow>
          <EuiFormRow label={t('bottling.formats.kind')} fullWidth>
            <EuiSelect fullWidth value={form.kind} onChange={(event) => set('kind')(event.target.value)} disabled={busy || frozen}
              options={FORMAT_KINDS.map((kind) => ({ value: kind, text: t(`bottling.kinds.${kind}`) }))} data-test-subj="format-kind" />
          </EuiFormRow>
          <EuiFormRow label={t('bottling.formats.capacity')} fullWidth isInvalid={form.capacity_liters !== '' && !capacityOk}
            error={form.capacity_liters !== '' && !capacityOk ? t('bottling.formats.capacity_invalid') : undefined}>
            <EuiFieldNumber fullWidth min={0.001} step={0.001} inputMode="decimal" append="L" value={form.capacity_liters}
              onChange={(event) => set('capacity_liters')(event.target.value)} disabled={busy || frozen} data-test-subj="format-capacity" />
          </EuiFormRow>
          <EuiFormRow fullWidth helpText={t('bottling.formats.catering_help')}>
            <EuiSwitch label={t('bottling.formats.catering')} checked={Boolean(form.for_catering)} onChange={(event) => set('for_catering')(event.target.checked)}
              disabled={busy || frozen} data-test-subj="format-catering" />
          </EuiFormRow>
          {form.for_catering && <EuiCallOut size="s" iconType="iInCircle" title={t('bottling.formats.catering_note')} data-test-subj="format-catering-note" />}
          <EuiFormRow fullWidth>
            <EuiSwitch label={t('bottling.formats.active')} checked={Boolean(form.is_active)} onChange={(event) => set('is_active')(event.target.checked)}
              disabled={busy} data-test-subj="format-active" />
          </EuiFormRow>
          <EuiFormRow label={t('bottling.formats.price_item')} fullWidth helpText={t('bottling.formats.price_item_help')}>
            <EuiFieldText fullWidth maxLength={32} value={form.price_list_item_code} onChange={(event) => set('price_list_item_code')(event.target.value)}
              disabled={busy} data-test-subj="format-price-item" />
          </EuiFormRow>
          <EuiFormRow label={t('bottling.formats.position')} fullWidth>
            <EuiFieldNumber fullWidth min={0} step={1} value={form.position} onChange={(event) => set('position')(event.target.value)} disabled={busy}
              data-test-subj="format-position" />
          </EuiFormRow>
          {error && <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="format-error" />}
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} isDisabled={busy} css={target} data-test-subj="format-cancel">{t('bottling.close')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton type="submit" form="format-form" fill isLoading={busy} isDisabled={!valid} css={target} data-test-subj="format-save">{t('bottling.formats.save')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

// "Formati" (`bottling-tab-formats`, docs/specs/amministrazione-sian-pacchetti.md §8.5): the
// catalogue (`format-table`, rows `format-row-<code>`) with capacity, catering use, whether it is
// "packaged" under today's policy, active and in use; the ADMINS add (`format-new`), edit
// (`format-edit`) and delete an unused one (`format-delete`).
export default function FormatsTab({ user }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { confirm, dialog } = useDialog()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const editable = can(user, 'formats.write')
  const [formats, setFormats] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(null)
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

  const remove = async (format) => {
    const ok = await confirm(t('bottling.formats.delete_text', { code: format.code }), { title: t('bottling.formats.delete'), danger: true, confirmText: t('bottling.formats.delete') })
    if (!ok) return
    try {
      await apiFetch(`/packaging-formats/${format.id}/`, { method: 'DELETE' })
      addToast({ title: t('bottling.formats.deleted', { code: format.code }), color: 'success' })
      load()
    } catch (failure) {
      addToast({ title: bottlingErrorText(t, failure, 'bottling.formats.failed'), color: 'danger' })
    }
  }

  const columns = [
    { field: 'position', name: '#', width: '4rem' },
    { field: 'code', name: t('bottling.formats.code') },
    { field: 'name', name: t('bottling.formats.name') },
    { field: 'kind', name: t('bottling.formats.kind'), render: (kind) => t(`bottling.kinds.${kind}`, { defaultValue: kind }) },
    { field: 'capacity_liters', name: t('bottling.formats.capacity'), align: 'right', render: (value) => capacityText(value) },
    {
      field: 'packaged', name: t('bottling.formats.packaged'),
      render: (packaged, format) => (
        <EuiFlexGroup gutterSize="xs" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiBadge color={packaged ? 'success' : 'danger'}>{packaged ? t('bottling.formats.packaged_yes', { max: litersText(format.max_liters) }) : t('bottling.formats.packaged_no', { max: litersText(format.max_liters) })}</EuiBadge>
          </EuiFlexItem>
          {format.for_catering && <EuiFlexItem grow={false}><EuiBadge color="accent">{t('bottling.formats.catering_badge')}</EuiBadge></EuiFlexItem>}
        </EuiFlexGroup>
      ),
    },
    { field: 'is_active', name: t('bottling.formats.active'), render: (active) => (active ? t('bottling.yes') : t('bottling.no')) },
    { field: 'in_use', name: t('bottling.formats.in_use'), render: (used) => (used ? t('bottling.yes') : t('bottling.no')) },
    ...(editable ? [{
      field: 'id', name: t('bottling.ddt.actions'), sortable: false,
      render: (_id, format) => (
        <EuiFlexGroup gutterSize="xs" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <OnlineOnly showReason={false}>
              <EuiButtonEmpty size="s" iconType="pencil" onClick={() => setEditing(format)} css={target} data-test-subj="format-edit">{t('bottling.formats.edit')}</EuiButtonEmpty>
            </OnlineOnly>
          </EuiFlexItem>
          {!format.in_use && (
            <EuiFlexItem grow={false}>
              <OnlineOnly showReason={false}>
                <EuiButtonEmpty size="s" color="danger" iconType="trash" onClick={() => remove(format)} css={target} data-test-subj="format-delete">{t('bottling.formats.delete')}</EuiButtonEmpty>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      ),
    }] : []),
  ]

  return (
    <>
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
        <EuiFlexItem>
          <EuiText size="s" color="subdued"><p>{t('bottling.formats.description')}</p></EuiText>
        </EuiFlexItem>
        {editable && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill iconType="plus" onClick={() => setEditing('new')} css={target} data-test-subj="format-new">{t('bottling.formats.new')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      <div data-test-subj="format-table">
        <DataTable
          tableId="bottling-formats"
          loading={loading && formats.length === 0}
          error={error && formats.length === 0 ? error : undefined}
          onRetry={load}
          items={formats}
          columns={columns}
          rowHeader="name"
          caption={t('bottling.formats.caption')}
          searchProps={{ placeholder: t('bottling.formats.search') }}
          initialSort={{ field: 'position', direction: 'asc' }}
          noItemsMessage={t('bottling.formats.empty')}
          rowProps={(format) => ({ 'data-test-subj': `format-row-${format.code}` })}
        />
      </div>
      {editing && (
        <FormatFlyout format={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={(saved) => {
          addToast({ title: t('bottling.formats.saved', { code: saved?.code ?? '' }), color: 'success' })
          load()
        }} />
      )}
      {dialog}
    </>
  )
}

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
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiSpacer,
  EuiSwitch,
  EuiText,
} from '@elastic/eui'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import OnlineOnly from '../../offline/OnlineOnly'
import { errorField, paths, sianErrorText } from './sianApi'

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
    <EuiModal onClose={onClose} data-test-subj="sian-code-modal">
      <EuiModalHeader><EuiModalHeaderTitle>{t('sian.codes.edit_title', { code: code.code })}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        <EuiText size="s"><p>{t('sian.codes.edit_help')}</p></EuiText>
        <EuiSpacer size="s" />
        <EuiFormRow fullWidth>
          <EuiSwitch label={t('sian.codes.verified')} checked={form.verified} onChange={(event) => set('verified')(event.target.checked)} data-test-subj="sian-code-verified" />
        </EuiFormRow>
        <EuiFormRow fullWidth label={t('sian.codes.description')} isInvalid={field === 'description'}>
          <EuiFieldText fullWidth maxLength={200} value={form.description} onChange={(event) => set('description')(event.target.value)} data-test-subj="sian-code-description" />
        </EuiFormRow>
        <EuiFormRow fullWidth label={t('sian.codes.source')} helpText={t('sian.codes.source_help')} isInvalid={field === 'source'}>
          <EuiFieldText fullWidth maxLength={200} value={form.source} onChange={(event) => set('source')(event.target.value)} data-test-subj="sian-code-source" />
        </EuiFormRow>
        <EuiFormRow fullWidth label={t('sian.codes.valid_to')} helpText={t('sian.codes.valid_to_help', { from: code.valid_from })} isInvalid={field === 'valid_to'}>
          <EuiFieldText fullWidth type="date" min={code.valid_from} value={form.valid_to} onChange={(event) => set('valid_to')(event.target.value)} data-test-subj="sian-code-valid-to" />
        </EuiFormRow>
        {error && <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="sian-code-error" />}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} data-test-subj="sian-code-cancel">{t('sian.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill isLoading={busy} isDisabled={busy || !changes} onClick={save} data-test-subj="sian-code-save">{t('sian.codes.save')}</EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}

// "Codici" of the registry (§9.2 `SianOperationCode`, §9.5; `sian-codes-table`, rows
// `sian-code-row-<id>`): the operation codes of the SIAN guide with their unit, what they need
// (tank, lot, document), their validity and whether they are verified on the specification in
// force (seeded unverified: the `code_unverified` warning). Only the superuser
// (can(user, 'sian.codes')) changes them (`sian-code-edit`): verified, end of validity, source,
// description. `codes` come from the page, `onChanged` reloads them.
// Props: { user, codes, loading, error, onRetry, onChanged }
export default function SianCodesTab({ user, codes, loading, error, onRetry, onChanged }) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(null)
  const [saved, setSaved] = useState('')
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
    { field: 'valid_from', name: t('sian.codes.validity'), render: (from, code) => `${from} → ${code.valid_to ?? '…'}` },
    {
      field: 'verified', name: t('sian.codes.verified'),
      render: (verified, code) => (
        <EuiBadge color={verified ? 'success' : 'warning'} data-test-subj={`sian-code-verified-${code.id}`}>{verified ? t('sian.codes.is_verified') : t('sian.codes.not_verified')}</EuiBadge>
      ),
    },
    { field: 'source', name: t('sian.codes.source'), render: (source) => <EuiText size="xs">{source || '—'}</EuiText> },
    ...(editable ? [{
      name: t('sian.columns.actions'),
      render: (code) => (
        <OnlineOnly showReason={false}>
          <EuiButtonEmpty size="xs" iconType="pencil" onClick={() => { setSaved(''); setEditing(code) }} data-test-subj="sian-code-edit">{t('sian.codes.edit')}</EuiButtonEmpty>
        </OnlineOnly>
      ),
    }] : []),
  ]
  return (
    <>
      <EuiFlexGroup gutterSize="s" alignItems="center" responsive={false}>
        <EuiFlexItem><EuiText size="s" color="subdued"><p>{t('sian.codes.help')}</p></EuiText></EuiFlexItem>
      </EuiFlexGroup>
      {!editable && <><EuiSpacer size="s" /><EuiCallOut size="s" iconType="lock" title={t('sian.codes.read_only')} data-test-subj="sian-codes-readonly" /></>}
      {saved && <><EuiSpacer size="s" /><EuiCallOut size="s" color="success" iconType="check" title={saved} data-test-subj="sian-code-saved" /></>}
      <EuiSpacer size="s" />
      {error && (
        <>
          <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="sian-codes-error">
            <EuiButton size="s" color="danger" onClick={onRetry} data-test-subj="sian-codes-retry">{t('sian.retry')}</EuiButton>
          </EuiCallOut>
          <EuiSpacer size="s" />
        </>
      )}
      <EuiBasicTable
        tableCaption={t('sian.codes.caption')}
        items={codes ?? []}
        itemId="id"
        columns={columns}
        loading={loading}
        rowProps={(code) => ({ 'data-test-subj': `sian-code-row-${code.id}` })}
        noItemsMessage={error ? t('sian.codes.load_failed') : loading ? t('sian.loading') : t('sian.codes.none')}
        data-test-subj="sian-codes-table"
      />
      {editing && (
        <CodeModal code={editing} onClose={() => setEditing(null)}
          onSaved={(code) => { setEditing(null); setSaved(t('sian.codes.saved', { code: code.code })); onChanged?.() }} />
      )}
    </>
  )
}

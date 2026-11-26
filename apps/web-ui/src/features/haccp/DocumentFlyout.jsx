import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldText,
  EuiFilePicker,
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
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { apiFetch } from '../../lib/api'
import { millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DOCUMENTS_PATH, DOCUMENT_KINDS, KIND_REQUIRED, TRAINING_PATH, errorText, formBody, inForce } from './haccpApi'

// What each kind asks besides the title and the validity
const KIND_FIELDS = Object.freeze({
  self_control_plan: ['version', 'responsible'],
  water_analysis: ['issuer', 'document_number'],
  pest_control_contract: ['issuer', 'document_number'],
  moca_declaration: ['supplier', 'material'],
  calibration_certificate: ['issuer', 'document_number'],
  other: ['issuer', 'document_number'],
})
const LIMITS = Object.freeze({ title: 200, issuer: 200, document_number: 60, version: 20, responsible: 120, supplier: 200, material: 200,
  person_name: 120, course: 200 })

// A new compliance document (haccp.write; parere-ondata-g.md §4.2): the kind
// (`haccp-document-kind`), the title, the fields of the kind (`haccp-document-<field>`), the validity
// (`haccp-document-valid-from`, `haccp-document-valid-to`), the document in force it supersedes
// (`haccp-document-supersedes`: it becomes "superseded", never voided, H-1), the notes and the file
// (`haccp-document-file`, multipart, the
// protected archive). `personal`: a training certificate (haccp.training, ADMINS): the person, the
// course, the date and the hours, the expiry, the certificate (personal data).
// Props: { personal, documents (the ones in force, for the supersede), onClose, onSaved(document) }
export default function DocumentFlyout({ personal = false, documents = [], onClose, onSaved }) {
  const { t } = useTranslation()
  const [kind, setKind] = useState(personal ? 'training_certificate' : 'self_control_plan')
  const [form, setForm] = useState({ title: '', issuer: '', document_number: '', version: '', responsible: '', supplier: '', material: '',
    person_name: '', course: '', hours: '', valid_from: '', valid_to: '', notes: '' })
  const [supersedes, setSupersedes] = useState('')
  const [file, setFile] = useState(null)
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const set = (name) => (event) => setForm((previous) => ({ ...previous, [name]: event.target.value }))
  const fields = personal ? ['issuer'] : KIND_FIELDS[kind] ?? []
  const required = personal ? ['person_name', 'course', 'valid_from'] : ['title', ...(KIND_REQUIRED[kind] ?? [])]
  const missing = required.filter((name) => !String(form[name] ?? '').trim())
  const badValidity = form.valid_from && form.valid_to && form.valid_to < form.valid_from
  const futureCourse = personal && form.valid_from && form.valid_from > millToday()
  const badHours = personal && form.hours && !/^\d{1,3}([.,]\d)?$/.test(form.hours.trim())
  const valid = missing.length === 0 && !badValidity && !futureCourse && !badHours
  const candidates = documents.filter((document) => document.kind === kind && inForce(document))

  const save = async (event) => {
    event?.preventDefault?.()
    setSubmitted(true)
    if (!valid || busy) return
    const body = Object.fromEntries(Object.entries(form).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value !== ''))
    if (body.hours) body.hours = body.hours.replace(',', '.')
    if (!personal) body.kind = kind
    if (supersedes) body.supersedes_id = Number(supersedes)
    setBusy(true)
    setError('')
    try {
      const path = personal ? TRAINING_PATH : DOCUMENTS_PATH
      const document = await apiFetch(path, { method: 'POST', body: file ? formBody(body, file, 'file') : body })
      onSaved?.(document)
    } catch (err) {
      setError(errorText(err, 'haccp.documents.save_failed'))
      setBusy(false)
    }
  }

  const row = (name, { area = false } = {}) => {
    const isMissing = submitted && missing.includes(name)
    return (
      <EuiFormRow fullWidth key={name} label={`${t(`haccp.documents.fields.${name}`)}${required.includes(name) ? ' *' : ''}`}
        isInvalid={isMissing} error={isMissing ? t('haccp.entry.required') : undefined}>
        {area
          ? <EuiTextArea fullWidth rows={2} value={form[name]} onChange={set(name)} data-test-subj={`haccp-document-${name.replace('_', '-')}`} />
          : <EuiFieldText fullWidth maxLength={LIMITS[name]} value={form[name]} isInvalid={isMissing} onChange={set(name)}
            data-test-subj={`haccp-document-${name.replace('_', '-')}`} />}
      </EuiFormRow>
    )
  }

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="haccp-document-title-heading" data-test-subj="haccp-document-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m">
          <h2 id="haccp-document-title-heading">{personal ? t('haccp.training.new_title') : t('haccp.documents.new_title')}</h2>
        </EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {personal && (
          <>
            <EuiCallOut size="s" iconType="lock" title={t('haccp.training.personal_notice')} data-test-subj="haccp-training-notice" />
            <EuiSpacer size="m" />
          </>
        )}
        <EuiForm component="form" id="haccp-document-form" onSubmit={save} noValidate>
          {!personal && (
            <EuiFormRow fullWidth label={t('haccp.documents.fields.kind')}>
              <EuiSelect fullWidth value={kind} onChange={(event) => { setKind(event.target.value); setSupersedes('') }} data-test-subj="haccp-document-kind"
                options={DOCUMENT_KINDS.map((value) => ({ value, text: t(`haccp.document_kinds.${value}`) }))} />
            </EuiFormRow>
          )}
          {personal ? (
            <>
              {row('person_name')}
              {row('course')}
              <EuiFormRow fullWidth label={t('haccp.documents.fields.hours')} isInvalid={submitted && badHours}
                error={submitted && badHours ? t('haccp.entry.invalid_number') : undefined}>
                <EuiFieldText fullWidth inputMode="decimal" value={form.hours} onChange={set('hours')} data-test-subj="haccp-document-hours" />
              </EuiFormRow>
            </>
          ) : row('title')}
          {fields.map((name) => row(name))}
          <EuiFlexGroup gutterSize="m">
            <EuiFlexItem>
              <EuiFormRow label={`${t(personal ? 'haccp.documents.fields.course_date' : 'haccp.documents.fields.valid_from')}${required.includes('valid_from') ? ' *' : ''}`}
                isInvalid={submitted && (missing.includes('valid_from') || futureCourse)}
                error={submitted && futureCourse ? t('haccp.errors.future_date') : submitted && missing.includes('valid_from') ? t('haccp.entry.required') : undefined}>
                <EuiFieldText type="date" value={form.valid_from} max={personal ? millToday() : undefined} onChange={set('valid_from')} data-test-subj="haccp-document-valid-from" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem>
              <EuiFormRow label={t('haccp.documents.fields.valid_to')} isInvalid={submitted && Boolean(badValidity)}
                error={submitted && badValidity ? t('haccp.errors.invalid_validity') : undefined}>
                <EuiFieldText type="date" value={form.valid_to} min={form.valid_from || undefined} onChange={set('valid_to')} data-test-subj="haccp-document-valid-to" />
              </EuiFormRow>
            </EuiFlexItem>
          </EuiFlexGroup>
          {candidates.length > 0 && (
            <EuiFormRow fullWidth label={t('haccp.documents.fields.supersedes')} helpText={t('haccp.documents.supersedes_help')}>
              <EuiSelect fullWidth value={supersedes} onChange={(event) => setSupersedes(event.target.value)} data-test-subj="haccp-document-supersedes"
                options={[{ value: '', text: '—' }, ...candidates.map((document) => ({ value: String(document.id),
                  text: personal ? `${document.person_name} · ${document.course}` : `${document.title}${document.version ? ` (${document.version})` : ''}` }))]} />
            </EuiFormRow>
          )}
          {row('notes', { area: true })}
          <EuiFormRow fullWidth label={t('haccp.documents.fields.file')} helpText={t('haccp.entry.attachment_help')}>
            <EuiFilePicker fullWidth accept=".pdf,.png,.jpg,.jpeg,.xml,.p7m,.zip,.txt,.csv" initialPromptText={t('haccp.entry.attachment_prompt')}
              onChange={(files) => setFile(files?.[0] ?? null)} data-test-subj="haccp-document-file" />
          </EuiFormRow>
        </EuiForm>
        {error && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="haccp-document-error" />
          </>
        )}
        <EuiSpacer size="s" />
        <EuiText size="xs" color="subdued"><p>{t('haccp.documents.immutable')}</p></EuiText>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} isDisabled={busy} data-test-subj="haccp-document-cancel">{t('haccp.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton type="submit" form="haccp-document-form" fill isLoading={busy} data-test-subj="haccp-document-save">{t('haccp.documents.save')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

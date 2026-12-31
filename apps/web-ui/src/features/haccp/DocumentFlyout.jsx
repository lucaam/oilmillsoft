import { useCallback, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, FileInput, Group, NativeSelect, Stack, Text, TextInput, Textarea } from '@mantine/core'
import { apiFetch, fetchAll } from '../../lib/api'
import { apiDecimal, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DateField, DecimalInput, ErrorAlert, FormDrawer, Notice } from '../../ui'
import { DOCUMENTS_PATH, DOCUMENT_KINDS, KIND_REQUIRED, TRAINING_PATH, errorText, formBody, inForce, useChoices } from './haccpApi'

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

// A new compliance document (haccp.write): the kind, the title, the fields of the kind, the
// validity, the document in force it supersedes (it becomes "superseded", never voided), the
// notes and the file (multipart, the protected archive). `personal`: a training certificate
// (haccp.training, ADMINS): the person, the course, its date and hours, the expiry.
// Props: { personal, onClose, onSaved(document) }
export default function DocumentFlyout({ personal = false, onClose, onSaved }) {
  const { t } = useTranslation()
  const [kind, setKind] = useState(personal ? 'training_certificate' : 'self_control_plan')
  const [form, setForm] = useState({ title: '', issuer: '', document_number: '', version: '', responsible: '', supplier: '', material: '',
    person_name: '', course: '', hours: '', valid_from: '', valid_to: '', notes: '' })
  const [supersedes, setSupersedes] = useState('')
  const [file, setFile] = useState(null)
  // what a new document may supersede: every one in force, not only the page of the list
  const readInForce = useCallback(() => fetchAll(`${personal ? TRAINING_PATH : DOCUMENTS_PATH}?include_voided=false&include_superseded=false`), [personal])
  const inForceDocuments = useChoices(readInForce)
  // saved before they are read, the new document would leave the one it replaces in force too
  const waiting = inForceDocuments.loading || Boolean(inForceDocuments.error)
  const waitingId = useId()
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const set = (name) => (value) => setForm((previous) => ({ ...previous, [name]: value }))
  const fields = personal ? ['issuer'] : KIND_FIELDS[kind] ?? []
  const required = personal ? ['person_name', 'course', 'valid_from'] : ['title', ...(KIND_REQUIRED[kind] ?? [])]
  const missing = required.filter((name) => !String(form[name] ?? '').trim())
  const badValidity = form.valid_from && form.valid_to && form.valid_to < form.valid_from
  const futureCourse = personal && form.valid_from && form.valid_from > millToday()
  const badHours = personal && form.hours && !/^\d{1,3}([.,]\d)?$/.test(form.hours.trim())
  const valid = missing.length === 0 && !badValidity && !futureCourse && !badHours
  const candidates = inForceDocuments.rows.filter((document) => document.kind === kind && inForce(document))

  const save = async () => {
    if (waiting) return
    setSubmitted(true)
    if (!valid || busy) return
    const body = Object.fromEntries(Object.entries(form).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value !== ''))
    if (body.hours) body.hours = apiDecimal(body.hours)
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

  const missingError = (name) => (submitted && missing.includes(name) ? t('haccp.entry.required') : undefined)
  const row = (name, { area = false } = {}) => {
    const common = {
      key: name,
      label: t(`haccp.documents.fields.${name}`),
      required: required.includes(name),
      value: form[name],
      error: missingError(name),
      onChange: (event) => set(name)(event.currentTarget.value),
      'data-test-subj': `haccp-document-${name.replace('_', '-')}`,
    }
    const { key, ...props } = common
    return area ? <Textarea key={key} autosize minRows={2} {...props} /> : <TextInput key={key} maxLength={LIMITS[name]} {...props} />
  }

  const footer = (
    <Stack gap={4}>
      {waiting && (
        <Text id={waitingId} size="xs" c="dimmed" ta="right" data-test-subj="haccp-document-save-waiting">{t('haccp.documents.save_waits_in_force')}</Text>
      )}
      <Group justify="flex-end" gap="sm">
        <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="haccp-document-cancel">{t('common.cancel')}</Button>
        <OnlineOnly>
          <Button variant="filled" loading={busy} disabled={waiting} aria-describedby={waiting ? waitingId : undefined} onClick={() => save()}
            data-test-subj="haccp-document-save">
            {t('haccp.documents.save')}
          </Button>
        </OnlineOnly>
      </Group>
    </Stack>
  )

  return (
    <FormDrawer title={personal ? t('haccp.training.new_title') : t('haccp.documents.new_title')} size="md" onClose={onClose}
      onSubmit={() => save()} busy={busy} submitDisabled={waiting} footer={footer} data-test-subj="haccp-document-flyout">
      <Stack gap="sm">
        {personal && <Notice tone="info" title={t('haccp.training.personal_notice')} data-test-subj="haccp-training-notice" />}
        {!personal && (
          <NativeSelect label={t('haccp.documents.fields.kind')} value={kind} onChange={(event) => { setKind(event.currentTarget.value); setSupersedes('') }}
            data={DOCUMENT_KINDS.map((value) => ({ value, label: t(`haccp.document_kinds.${value}`) }))} data-test-subj="haccp-document-kind" />
        )}
        {personal ? (
          <>
            {row('person_name')}
            {row('course')}
            <DecimalInput label={t('haccp.documents.fields.hours')} value={form.hours}
              error={submitted && badHours ? t('haccp.entry.invalid_number') : undefined} onChange={set('hours')}
              data-test-subj="haccp-document-hours" />
          </>
        ) : row('title')}
        {fields.map((name) => row(name))}
        <Group grow align="flex-start" gap="sm">
          <DateField label={t(personal ? 'haccp.documents.fields.course_date' : 'haccp.documents.fields.valid_from')} required={required.includes('valid_from')}
            value={form.valid_from} max={personal ? millToday() : undefined} onChange={set('valid_from')}
            error={submitted && futureCourse ? t('haccp.errors.date_in_future') : missingError('valid_from')} data-test-subj="haccp-document-valid-from" />
          <DateField label={t('haccp.documents.fields.valid_to')} value={form.valid_to} min={form.valid_from || undefined} onChange={set('valid_to')}
            error={submitted && badValidity ? t('haccp.errors.invalid_validity') : undefined} data-test-subj="haccp-document-valid-to" />
        </Group>
        {candidates.length > 0 && (
          <NativeSelect label={t('haccp.documents.fields.supersedes')} description={t('haccp.documents.supersedes_help')} value={supersedes}
            onChange={(event) => setSupersedes(event.currentTarget.value)}
            data={[{ value: '', label: '—' }, ...candidates.map((document) => ({ value: String(document.id),
              label: personal ? `${document.person_name} · ${document.course}` : `${document.title}${document.version ? ` (${document.version})` : ''}` }))]}
            data-test-subj="haccp-document-supersedes" />
        )}
        <ErrorAlert error={inForceDocuments.error} title={t('haccp.documents.supersedes_failed')} onRetry={inForceDocuments.retry}
          data-test-subj="haccp-document-supersedes-error" />
        {row('notes', { area: true })}
        <FileInput label={t('haccp.documents.fields.file')} description={t('haccp.entry.attachment_help')} placeholder={t('haccp.entry.attachment_prompt')}
          accept=".pdf,.png,.jpg,.jpeg,.xml,.p7m,.zip,.txt,.csv" clearable value={file} onChange={(next) => setFile(next ?? null)}
          fileInputProps={{ 'data-test-subj': 'haccp-document-file' }} />
        <Text size="xs" c="dimmed">{t('haccp.documents.immutable')}</Text>
      </Stack>
      <ErrorAlert error={error || null} data-test-subj="haccp-document-error" />
    </FormDrawer>
  )
}

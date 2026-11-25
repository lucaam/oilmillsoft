import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldText,
  EuiFilePicker,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiPanel,
  EuiRadioGroup,
  EuiSelect,
  EuiSkeletonText,
  EuiSpacer,
  EuiText,
} from '@elastic/eui'
import { apiFetch, fetchAll } from '../../lib/api'
import OnlineOnly from '../../offline/OnlineOnly'
import { FILE_OUTCOMES, OUTCOMES, OUTCOME_FILE_MAX_BYTES, codeLabel, kgText, litersText, paths, sianErrorText, subjectLabel, useIdempotentSend } from './sianApi'

const NUMBER_REQUIRED = new Set(['accepted', 'accepted_with_errors'])

// The rows of the editor: one per exported line of the submission, "in lavorazione" (no change)
// until the office says otherwise. Only the lines still `exported` are offered.
export const outcomeRows = (lines) => lines.filter((line) => line.status === 'exported').map((line) => ({
  id: line.id, outcome: 'processing', number: '', message: '',
}))

// The JSON body of the editor's outcome, or an error code ('number_required', 'nothing').
export function outcomeBody(rows, fileStatus) {
  const lines = rows.filter((row) => row.outcome !== 'processing')
  if (lines.length === 0) return { error: 'nothing' }
  if (lines.some((row) => NUMBER_REQUIRED.has(row.outcome) && !row.number.trim())) return { error: 'number_required' }
  return {
    body: {
      lines: lines.map((row) => ({
        operation_id: row.id,
        outcome: row.outcome,
        ...(row.number.trim() ? { sian_operation_number: row.number.trim() } : {}),
        ...(row.message.trim() ? { message: row.message.trim() } : {}),
      })),
      ...(fileStatus ? { file_status: fileStatus } : {}),
    },
  }
}

// "Importa esito" of a submission (§9.3 "Invio in due passi", `sian-outcome-import`): the
// adapter's outcome file (`sian-outcome-file`, esiti.csv of provisional_csv_v0, at most 2 MB) or
// the outcome line by line (`sian-outcome-row-<id>` with its outcome, the SIAN operation number,
// required for an accepted line, and the message). POST /sian/submissions/{id}/outcome/ (policy,
// Idempotency-Key), atomic: a line that is not in the file is a 400 and nothing changes; a
// rejected line gets a new draft revision. `onDone(answer)` after the 200.
// Props: { submission, onDone, onCancel }
export default function SianOutcomeModal({ submission, onDone, onCancel }) {
  const { t } = useTranslation()
  const [mode, setMode] = useState('lines')
  const [lines, setLines] = useState(null)
  const [rows, setRows] = useState([])
  const [loadError, setLoadError] = useState('')
  const [file, setFile] = useState(null)
  const [fileStatus, setFileStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const sender = useIdempotentSend()
  const busyRef = useRef(false)

  const load = useCallback(async (signal) => {
    setLoadError('')
    try {
      const data = await fetchAll(`${paths.operations}?submission_id=${submission.id}&ordering=operation_date,registration_seq`, { signal })
      setLines(data)
      setRows(outcomeRows(data))
    } catch (err) {
      if (err?.name === 'AbortError') return
      setLoadError(sianErrorText(err, 'sian.outcome.load_failed'))
    }
  }, [submission.id])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])

  const byId = useMemo(() => new Map((lines ?? []).map((line) => [line.id, line])), [lines])
  const setRow = (id, key) => (event) => {
    const value = event.target.value
    setRows((previous) => previous.map((row) => (row.id === id ? { ...row, [key]: value } : row)))
    setError('')
  }

  const submit = async () => {
    if (busyRef.current) return
    setError('')
    let request
    if (mode === 'file') {
      if (!file) {
        setError(t('sian.outcome.file_required'))
        return
      }
      if (file.size > OUTCOME_FILE_MAX_BYTES) {
        setError(t('sian.outcome.file_too_big'))
        return
      }
      const form = new FormData()
      form.append('file', file)
      if (fileStatus) form.append('file_status', fileStatus)
      request = { name: `outcome:${submission.id}:file:${file.name}:${file.size}:${fileStatus}`, body: form }
    } else {
      const { body, error: problem } = outcomeBody(rows, fileStatus)
      if (problem) {
        setError(t(`sian.outcome.${problem}`))
        return
      }
      request = { name: `outcome:${submission.id}:${JSON.stringify(body)}`, body }
    }
    busyRef.current = true
    setBusy(true)
    try {
      const data = await sender.send(request.name, (idempotencyKey) => apiFetch(paths.submissionOutcome(submission.id), {
        method: 'POST', body: request.body, idempotencyKey,
      }))
      onDone?.(data)
    } catch (err) {
      const line = err?.data?.operation_id
      setError(line ? `${sianErrorText(err, 'sian.outcome.failed')} (#${line})` : sianErrorText(err, 'sian.outcome.failed'))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return (
    <EuiModal onClose={onCancel} maxWidth={900} data-test-subj="sian-outcome-modal">
      <EuiModalHeader><EuiModalHeaderTitle>{t('sian.outcome.title', { id: submission.id })}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        <EuiText size="s"><p>{t('sian.outcome.description')}</p></EuiText>
        <EuiSpacer size="s" />
        <EuiRadioGroup
          name="sian-outcome-mode"
          idSelected={`sian-outcome-mode-${mode}`}
          onChange={(id) => { setMode(id.replace('sian-outcome-mode-', '')); setError('') }}
          options={['lines', 'file'].map((value) => ({ id: `sian-outcome-mode-${value}`, label: t(`sian.outcome.mode_${value}`), 'data-test-subj': `sian-outcome-mode-${value}` }))}
        />
        <EuiSpacer size="m" />
        {mode === 'file' ? (
          <EuiFormRow fullWidth label={t('sian.outcome.file')} helpText={t('sian.outcome.file_help')}>
            <EuiFilePicker fullWidth accept=".csv,text/csv" initialPromptText={t('sian.outcome.file_prompt')}
              onChange={(files) => { setFile(files?.[0] ?? null); setError('') }} data-test-subj="sian-outcome-file" />
          </EuiFormRow>
        ) : (
          <>
            {loadError && (
              <EuiCallOut size="s" color="danger" iconType="error" title={loadError} data-test-subj="sian-outcome-load-error">
                <EuiButton size="s" color="danger" onClick={() => load()} data-test-subj="sian-outcome-retry">{t('sian.retry')}</EuiButton>
              </EuiCallOut>
            )}
            {!lines && !loadError && <EuiSkeletonText lines={4} />}
            {lines && rows.length === 0 && (
              <EuiText size="s" color="subdued" data-test-subj="sian-outcome-none"><p>{t('sian.outcome.none_pending')}</p></EuiText>
            )}
            {rows.map((row) => {
              const line = byId.get(row.id)
              return (
                <EuiPanel key={row.id} hasBorder paddingSize="s" data-test-subj={`sian-outcome-row-${row.id}`}>
                  <EuiText size="s"><p><strong>{codeLabel(line)}</strong> · {subjectLabel(line, t)} · {line.operation_date} · {kgText(line.oil_kg)}{line.oil_liters ? ` · ${litersText(line.oil_liters)}` : ''} · #{row.id}</p></EuiText>
                  <EuiFlexGroup gutterSize="s" wrap responsive={false}>
                    <EuiFlexItem grow={false} css={{ minWidth: 180 }}>
                      <EuiFormRow label={t('sian.outcome.outcome')} display="rowCompressed">
                        <EuiSelect compressed value={row.outcome} onChange={setRow(row.id, 'outcome')}
                          options={OUTCOMES.map((value) => ({ value, text: t(`sian.outcomes.${value}`) }))} data-test-subj={`sian-outcome-row-${row.id}-outcome`} />
                      </EuiFormRow>
                    </EuiFlexItem>
                    <EuiFlexItem grow={false} css={{ minWidth: 180 }}>
                      <EuiFormRow label={t('sian.outcome.number')} display="rowCompressed" isInvalid={NUMBER_REQUIRED.has(row.outcome) && !row.number.trim() && Boolean(error)}>
                        <EuiFieldText compressed maxLength={40} value={row.number} onChange={setRow(row.id, 'number')} data-test-subj={`sian-outcome-row-${row.id}-number`} />
                      </EuiFormRow>
                    </EuiFlexItem>
                    <EuiFlexItem>
                      <EuiFormRow label={t('sian.outcome.message')} display="rowCompressed" fullWidth>
                        <EuiFieldText compressed fullWidth maxLength={500} value={row.message} onChange={setRow(row.id, 'message')} data-test-subj={`sian-outcome-row-${row.id}-message`} />
                      </EuiFormRow>
                    </EuiFlexItem>
                  </EuiFlexGroup>
                </EuiPanel>
              )
            }).reduce((list, item, index) => (index === 0 ? [item] : [...list, <EuiSpacer key={`gap-${index}`} size="xs" />, item]), [])}
          </>
        )}
        <EuiSpacer size="m" />
        <EuiFormRow label={t('sian.outcome.file_status')} helpText={t('sian.outcome.file_status_help')}>
          <EuiSelect value={fileStatus} onChange={(event) => setFileStatus(event.target.value)}
            options={[{ value: '', text: t('sian.outcome.file_status_auto') }, ...FILE_OUTCOMES.map((value) => ({ value, text: t(`sian.file_outcomes.${value}`) }))]}
            data-test-subj="sian-outcome-file-status" />
        </EuiFormRow>
        {error && <><EuiSpacer size="s" /><EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="sian-outcome-error" /></>}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onCancel} data-test-subj="sian-outcome-cancel">{t('sian.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill isLoading={busy} isDisabled={busy} onClick={submit} data-test-subj="sian-outcome-save">{t('sian.outcome.save')}</EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, FileInput, Group, Modal, NativeSelect, Paper, Radio, Skeleton, Stack, Text, TextInput } from '@mantine/core'
import { apiFetch, fetchAll } from '../../lib/api'
import OnlineOnly from '../../offline/OnlineOnly'
import { ErrorAlert } from '../../ui'
import { FILE_OUTCOMES, OUTCOMES, OUTCOME_FILE_MAX_BYTES, codeLabel, kgText, litersText, paths, sianErrorText, subjectLabel, useIdempotentSend } from './sianApi'
import { formatDate } from '../../lib/format'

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

// "Importa esito" of a submission (`sian-outcome-import`): the adapter's outcome file
// (`sian-outcome-file`, at most 2 MB) or the outcome line by line (`sian-outcome-row-<id>` with its
// outcome, the SIAN operation number, required for an accepted line, and the message).
// POST /sian/submissions/{id}/outcome/ (policy, Idempotency-Key), atomic: a line that is not in
// the file is a 400 and nothing changes; a rejected line gets a new draft revision.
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
    <Modal opened onClose={onCancel} size={900} title={t('sian.outcome.title', { id: submission.id })} attributes={{ content: { 'data-test-subj': 'sian-outcome-modal' } }}>
      <Stack gap="sm">
        <Text size="sm">{t('sian.outcome.description')}</Text>
        <Radio.Group value={mode} onChange={(value) => { setMode(value); setError('') }} name="sian-outcome-mode">
          <Group gap="md">
            {['lines', 'file'].map((value) => (
              <Radio key={value} value={value} label={t(`sian.outcome.mode_${value}`)} wrapperProps={{ 'data-test-subj': `sian-outcome-mode-${value}` }} />
            ))}
          </Group>
        </Radio.Group>
        {mode === 'file' ? (
          <FileInput label={t('sian.outcome.file')} description={t('sian.outcome.file_help')} placeholder={t('sian.outcome.file_prompt')} accept=".csv,text/csv"
            clearable value={file} onChange={(value) => { setFile(value ?? null); setError('') }}
            fileInputProps={{ 'data-test-subj': 'sian-outcome-file' }} />
        ) : (
          <>
            {loadError && (
              <ErrorAlert error={loadError} data-test-subj="sian-outcome-load-error">
                <Button size="xs" variant="outline" color="red" mt="xs" onClick={() => load()} data-test-subj="sian-outcome-retry">{t('sian.retry')}</Button>
              </ErrorAlert>
            )}
            {!lines && !loadError && <Stack gap="xs">{[0, 1, 2, 3].map((row) => <Skeleton key={row} height={12} radius="sm" />)}</Stack>}
            {lines && rows.length === 0 && <Text size="sm" c="dimmed" data-test-subj="sian-outcome-none">{t('sian.outcome.none_pending')}</Text>}
            {rows.map((row) => {
              const line = byId.get(row.id)
              return (
                <Paper key={row.id} withBorder p="sm" data-test-subj={`sian-outcome-row-${row.id}`}>
                  <Text size="sm"><strong>{codeLabel(line)}</strong> · {subjectLabel(line, t)} · {formatDate(line.operation_date)} · {kgText(line.oil_kg)}{line.oil_liters ? ` · ${litersText(line.oil_liters)}` : ''} · #{row.id}</Text>
                  <Group gap="sm" wrap="wrap" align="flex-start" mt="xs">
                    <NativeSelect label={t('sian.outcome.outcome')} miw={180} value={row.outcome} onChange={setRow(row.id, 'outcome')}
                      data={OUTCOMES.map((value) => ({ value, label: t(`sian.outcomes.${value}`) }))} data-test-subj={`sian-outcome-row-${row.id}-outcome`} />
                    <TextInput label={t('sian.outcome.number')} miw={180} maxLength={40} value={row.number} onChange={setRow(row.id, 'number')}
                      error={NUMBER_REQUIRED.has(row.outcome) && !row.number.trim() && Boolean(error)} data-test-subj={`sian-outcome-row-${row.id}-number`} />
                    <TextInput label={t('sian.outcome.message')} flex={1} miw={200} maxLength={500} value={row.message} onChange={setRow(row.id, 'message')}
                      data-test-subj={`sian-outcome-row-${row.id}-message`} />
                  </Group>
                </Paper>
              )
            })}
          </>
        )}
        <NativeSelect label={t('sian.outcome.file_status')} description={t('sian.outcome.file_status_help')} value={fileStatus}
          onChange={(event) => setFileStatus(event.currentTarget.value)}
          data={[{ value: '', label: t('sian.outcome.file_status_auto') }, ...FILE_OUTCOMES.map((value) => ({ value, label: t(`sian.file_outcomes.${value}`) }))]}
          data-test-subj="sian-outcome-file-status" />
        <ErrorAlert error={error} data-test-subj="sian-outcome-error" />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onCancel} data-test-subj="sian-outcome-cancel">{t('sian.cancel')}</Button>
          <OnlineOnly>
            <Button variant="filled" loading={busy} disabled={busy} onClick={submit} data-test-subj="sian-outcome-save">{t('sian.outcome.save')}</Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Modal>
  )
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiCheckbox,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiPanel,
  EuiSelect,
  EuiSkeletonText,
  EuiSpacer,
  EuiText,
  EuiTextArea,
} from '@elastic/eui'
import { ApiError, apiFetch } from '../../lib/api'
import OnlineOnly from '../../offline/OnlineOnly'
import { checkDetail, checkLabel } from './SianChecks'
import {
  DEADLINE_REASON_CODES, REASON_MAX, REASON_MIN, codeLabel, failedChecks, paths, reasonState, sianErrorText, subjectLabel, useIdempotentSend,
} from './sianApi'

const lineName = (t, line) => `${codeLabel(line)} · ${subjectLabel(line, t)} · ${line.operation_date ?? ''}`

// What the review of the selected lines says (from the checks, then from a partial answer of the
// confirmation): the lines a block excludes, those waiting for a second user other than this one,
// the ones to confirm, and the warnings of those, by code, to acknowledge.
export function reviewOf(lines, resultsById, username) {
  const blocked = []
  const fourEyes = []
  const candidates = []
  const warnings = new Map()
  for (const line of lines) {
    const failed = failedChecks(resultsById.get(line.id) ?? [])
    const blocks = failed.filter((result) => result.severity === 'block')
    if (line.status === 'awaiting_second' && username && line.confirmed_by === username) {
      fourEyes.push(line)
    } else if (blocks.length > 0) {
      blocked.push({ line, checks: blocks })
    } else {
      candidates.push(line)
      for (const result of failed.filter((item) => item.severity !== 'block')) {
        const entry = warnings.get(result.code) ?? { code: result.code, lines: [], results: [] }
        entry.lines.push(line)
        entry.results.push(result)
        warnings.set(result.code, entry)
      }
    }
  }
  return { blocked, fourEyes, candidates, warnings: [...warnings.values()] }
}

// The confirmation of SIAN lines (§9.3 "Stati e conferma", §9.5): the checks of the selected lines
// first (POST /sian/operations/check/, together, as the register sees them), then a review that
// lists the blocks that exclude lines (`sian-confirm-blocked`), the lines that need a second user
// (`sian-confirm-four-eyes`), the warnings to acknowledge one by one (`sian-confirm-warnings`,
// `sian-confirm-ack-<code>`) and, for a late registration, the reason with its code
// (`sian-confirm-deadline-code`, `sian-confirm-deadline-text`, 10-300 characters). "Conferma"
// (`sian-confirm-submit`) sends POST /sian/operations/confirm/ {ids, acknowledge, deadline_reason?}
// with an Idempotency-Key. A line whose answer is not `confirmed`/`awaiting_second` stays in the
// review with what the server said; `onDone(counts)` when every line went through, or on close.
// The checks run once for the ids of the lines it opened with (and again only with "Riprova"):
// the parent may reload the same lines on every `sian.updated` (a check stores its results and
// publishes it), and a new array of the same lines must never re-run the checks nor reset the
// review and the warnings already ticked (the loop of E2E ADM4-2b).
// Props: { lines, user, policy?, onClose(counts | null), onDone(counts) }
export default function SianConfirmModal({ lines, user, policy, onClose, onDone }) {
  const { t } = useTranslation()
  const [phase, setPhase] = useState('checking') // checking | review | error
  const [pending, setPending] = useState(lines)
  const [results, setResults] = useState(new Map())
  const [acknowledged, setAcknowledged] = useState(new Set())
  const [deadlineCode, setDeadlineCode] = useState(DEADLINE_REASON_CODES[0])
  const [deadlineText, setDeadlineText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [serverFourEyes, setServerFourEyes] = useState(false)
  const [totals, setTotals] = useState({ confirmed: 0, awaiting_second: 0 })
  const sender = useIdempotentSend()
  const busyRef = useRef(false)
  const username = user?.username ?? null
  // the identity of the selection: the ids, never the objects (a reload gives new ones)
  const idsKey = lines.map((line) => line.id).join(',')

  const runChecks = useCallback(async (signal) => {
    setPhase('checking')
    setError('')
    try {
      const ids = idsKey.split(',').filter(Boolean).map(Number)
      const data = await apiFetch(paths.check, { method: 'POST', body: { ids }, signal })
      setResults(new Map((data?.results ?? []).filter((row) => Array.isArray(row.checks)).map((row) => [row.id, row.checks])))
      setPhase('review')
    } catch (err) {
      if (err?.name === 'AbortError') return
      setError(sianErrorText(err, 'sian.confirm.check_failed'))
      setPhase('error')
    }
  }, [idsKey])

  useEffect(() => {
    const controller = new AbortController()
    runChecks(controller.signal)
    return () => controller.abort()
  }, [runChecks])

  // another selection (other ids) is a new review: its lines, read through a ref so that a reload
  // of the same lines changes nothing here
  const linesRef = useRef(lines)
  linesRef.current = lines
  const reviewedIds = useRef(idsKey)
  useEffect(() => {
    if (reviewedIds.current === idsKey) return
    reviewedIds.current = idsKey
    setPending(linesRef.current)
    setResults(new Map())
    setAcknowledged(new Set())
  }, [idsKey])

  const review = useMemo(() => reviewOf(pending, results, username), [pending, results, username])
  const deadline = review.warnings.find((warning) => warning.code === 'deadline')
  const allAcknowledged = review.warnings.every((warning) => acknowledged.has(warning.code))
  const deadlineOk = !deadline || !acknowledged.has('deadline') || reasonState(deadlineText) === 'ok'
  const canSubmit = phase === 'review' && review.candidates.length > 0 && allAcknowledged && deadlineOk && !busy

  const toggle = (code) => (event) => {
    const checked = event.target.checked
    setAcknowledged((previous) => {
      const next = new Set(previous)
      if (checked) next.add(code)
      else next.delete(code)
      return next
    })
  }

  const close = () => onClose?.(totals.confirmed + totals.awaiting_second > 0 ? totals : null)

  const submit = async () => {
    if (busyRef.current || !canSubmit) return
    busyRef.current = true
    setBusy(true)
    setError('')
    setServerFourEyes(false)
    const ids = review.candidates.map((line) => line.id)
    const acknowledge = review.warnings.map((warning) => warning.code).sort()
    const body = { ids, acknowledge }
    if (deadline) body.deadline_reason = { code: deadlineCode, text: deadlineText.trim() }
    try {
      let data
      try {
        data = await sender.send(`confirm:${ids.join(',')}:${acknowledge.join(',')}`, (idempotencyKey) => apiFetch(paths.confirm, {
          method: 'POST', body, idempotencyKey,
        }))
      } catch (err) {
        // 409: every line was the second confirmation of its own first confirmer
        if (err instanceof ApiError && err.status === 409 && err.code === 'four_eyes_same_user' && Array.isArray(err.data?.results)) {
          data = err.data
          setServerFourEyes(true)
        } else {
          throw err
        }
      }
      const rows = data?.results ?? []
      const done = rows.filter((row) => row.outcome === 'confirmed' || row.outcome === 'awaiting_second')
      const next = {
        confirmed: totals.confirmed + done.filter((row) => row.outcome === 'confirmed').length,
        awaiting_second: totals.awaiting_second + done.filter((row) => row.outcome === 'awaiting_second').length,
      }
      setTotals(next)
      const doneIds = new Set(done.map((row) => row.id))
      const outcome = new Map(rows.map((row) => [row.id, row]))
      // what the server said of the others replaces their checks: the new warnings or blocks
      setResults((previous) => {
        const updated = new Map(previous)
        for (const row of rows) {
          if (row.outcome === 'check_failed') updated.set(row.id, row.checks ?? [])
          if (row.outcome === 'confirmation_required') {
            updated.set(row.id, (row.warnings ?? []).map((warning) => ({ ...warning, passed: false, severity: warning.severity ?? 'warn' })))
          }
        }
        return updated
      })
      const remaining = pending.filter((line) => !doneIds.has(line.id) && outcome.get(line.id)?.outcome !== 'not_found'
        && outcome.get(line.id)?.outcome !== 'not_confirmable')
      const sameUser = rows.filter((row) => row.outcome === 'four_eyes_same_user').map((row) => row.id)
      setPending(remaining.map((line) => (sameUser.includes(line.id) ? { ...line, status: 'awaiting_second', confirmed_by: username } : line)))
      // the acknowledgements stay for the codes already accepted; a deadline without a valid reason is asked again
      if (rows.some((row) => (row.warnings ?? []).some((warning) => warning.reason_required))) {
        setError(t('sian.confirm.deadline_reason_required', { min: REASON_MIN, max: REASON_MAX }))
      }
      if (sameUser.length > 0) setServerFourEyes(true)
      if (remaining.length === 0) onDone?.(next)
    } catch (err) {
      setError(sianErrorText(err, 'sian.confirm.failed'))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const doneCount = totals.confirmed + totals.awaiting_second
  return (
    <EuiModal onClose={close} maxWidth={720} data-test-subj="sian-confirm-modal">
      <EuiModalHeader><EuiModalHeaderTitle>{t('sian.confirm.title', { count: lines.length })}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        {phase === 'checking' && <EuiSkeletonText lines={4} data-test-subj="sian-confirm-checking" />}
        {phase === 'error' && (
          <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="sian-confirm-check-error">
            <EuiButton size="s" color="danger" onClick={() => runChecks()} data-test-subj="sian-confirm-retry">{t('sian.retry')}</EuiButton>
          </EuiCallOut>
        )}
        {phase === 'review' && (
          <>
            {doneCount > 0 && (
              <>
                <EuiCallOut size="s" color="success" iconType="check" data-test-subj="sian-confirm-result"
                  title={t('sian.confirm.partial', { confirmed: totals.confirmed, awaiting: totals.awaiting_second })} />
                <EuiSpacer size="s" />
              </>
            )}
            <EuiText size="s" data-test-subj="sian-confirm-summary">
              <p>{t('sian.confirm.summary', { count: review.candidates.length })}</p>
              {policy?.sian_four_eyes && <p>{t('sian.confirm.four_eyes_policy')}</p>}
            </EuiText>
            {review.blocked.length > 0 && (
              <>
                <EuiSpacer size="s" />
                <EuiCallOut size="s" color="danger" iconType="error" title={t('sian.confirm.blocked', { count: review.blocked.length })} data-test-subj="sian-confirm-blocked">
                  <ul>
                    {review.blocked.map(({ line, checks }) => (
                      <li key={line.id} data-test-subj={`sian-confirm-blocked-${line.id}`}>
                        {lineName(t, line)}: {checks.map((result) => checkLabel(t, result.code)).join(', ')}
                      </li>
                    ))}
                  </ul>
                </EuiCallOut>
              </>
            )}
            {(review.fourEyes.length > 0 || serverFourEyes) && (
              <>
                <EuiSpacer size="s" />
                <EuiCallOut size="s" color="warning" iconType="users" title={t('sian.confirm.four_eyes_title')} data-test-subj="sian-confirm-four-eyes">
                  <p>{t('sian.confirm.four_eyes', { count: Math.max(review.fourEyes.length, 1) })}</p>
                  {review.fourEyes.length > 0 && <ul>{review.fourEyes.map((line) => <li key={line.id}>{lineName(t, line)}</li>)}</ul>}
                </EuiCallOut>
              </>
            )}
            {review.warnings.length > 0 && (
              <>
                <EuiSpacer size="m" />
                <EuiPanel hasBorder paddingSize="s" color="warning" data-test-subj="sian-confirm-warnings">
                  <EuiText size="s"><p><strong>{t('sian.confirm.warnings_title')}</strong></p><p>{t('sian.confirm.warnings_help')}</p></EuiText>
                  <EuiSpacer size="s" />
                  {review.warnings.map((warning) => {
                    const details = [...new Set(warning.results.map((result) => checkDetail(t, result)).filter(Boolean))]
                    return (
                      <div key={warning.code}>
                        <EuiCheckbox
                          id={`sian-confirm-ack-${warning.code}`}
                          checked={acknowledged.has(warning.code)}
                          onChange={toggle(warning.code)}
                          label={<><strong>{checkLabel(t, warning.code)}</strong> · {t('sian.confirm.lines', { count: warning.lines.length })}</>}
                          data-test-subj={`sian-confirm-ack-${warning.code}`}
                        />
                        <EuiText size="xs" color="subdued">
                          <p>{t(`sian.check_help.${warning.code}`, { defaultValue: '' })}</p>
                          {details.map((detail) => <p key={detail}>{detail}</p>)}
                        </EuiText>
                        <EuiSpacer size="s" />
                      </div>
                    )
                  })}
                  {deadline && (
                    <>
                      <EuiFormRow fullWidth label={t('sian.confirm.deadline_code')}>
                        <EuiSelect fullWidth value={deadlineCode} onChange={(event) => setDeadlineCode(event.target.value)}
                          options={DEADLINE_REASON_CODES.map((code) => ({ value: code, text: t(`sian.deadline_reasons.${code}`) }))}
                          data-test-subj="sian-confirm-deadline-code" />
                      </EuiFormRow>
                      <EuiFormRow fullWidth label={t('sian.confirm.deadline_text')}
                        helpText={`${t('sian.reason_help', { min: REASON_MIN, max: REASON_MAX })} ${t('sian.no_personal_data')}`}
                        isInvalid={acknowledged.has('deadline') && reasonState(deadlineText) !== 'ok' && deadlineText.length > 0}>
                        <EuiTextArea fullWidth rows={2} maxLength={REASON_MAX} value={deadlineText} onChange={(event) => setDeadlineText(event.target.value)}
                          data-test-subj="sian-confirm-deadline-text" />
                      </EuiFormRow>
                    </>
                  )}
                </EuiPanel>
              </>
            )}
            {review.candidates.length === 0 && (
              <>
                <EuiSpacer size="s" />
                <EuiText size="s" color="subdued" data-test-subj="sian-confirm-nothing"><p>{t('sian.confirm.nothing')}</p></EuiText>
              </>
            )}
            {error && (
              <>
                <EuiSpacer size="s" />
                <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="sian-confirm-error" />
              </>
            )}
          </>
        )}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={close} data-test-subj="sian-confirm-cancel">{doneCount > 0 ? t('sian.close') : t('sian.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill isLoading={busy} isDisabled={!canSubmit} onClick={submit} data-test-subj="sian-confirm-submit">
            {t('sian.confirm.submit', { count: review.candidates.length })}
          </EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}

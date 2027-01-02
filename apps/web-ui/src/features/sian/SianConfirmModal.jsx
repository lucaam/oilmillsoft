import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Checkbox, Group, List, Modal, NativeSelect, Paper, Skeleton, Stack, Text, Textarea } from '@mantine/core'
import { IconCheck, IconCircleX, IconUsers } from '@tabler/icons-react'
import { ApiError, apiFetch } from '../../lib/api'
import OnlineOnly from '../../offline/OnlineOnly'
import { ErrorAlert, Notice, useConfirmation } from '../../ui'
import { CheckInfo, checkDetail, checkLabel } from './SianChecks'
import {
  CONFIRM_DONE_OUTCOMES, DEADLINE_REASON_CODES, REASON_MAX, REASON_MIN, confirmResultText, failedChecks, lineName, paths, reasonState, sianErrorText,
  useIdempotentSend,
} from './sianApi'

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

// The confirmation of SIAN lines: the checks of the selected lines
// first (POST /sian/operations/check/, together, as the register sees them), then a review that
// lists the blocks that exclude lines (`sian-confirm-blocked`), the lines that need a second user
// (`sian-confirm-four-eyes`), the warnings to acknowledge one by one (`sian-confirm-warnings`,
// `sian-confirm-ack-<code>`) and, for a late registration, the reason with its code
// (`sian-confirm-deadline-code`, `sian-confirm-deadline-text`, 10-300 characters). "Conferma"
// (`sian-confirm-submit`) sends POST /sian/operations/confirm/ {ids, acknowledge, deadline_reason?}
// with an Idempotency-Key. A line whose answer is not `confirmed`, `awaiting_second` or `accepted`
// (an entry by hand another user confirms) stays in the review with what the server said;
// `onDone(counts)` when every line went through, or on close.
// The checks run once for the ids of the lines it opened with (and again only with "Riprova"):
// the parent may reload the same lines on every `sian.updated` (a check stores its results and
// publishes it), and a new array of the same lines must never re-run the checks nor reset the
// review and the warnings already ticked.
export default function SianConfirmModal({ lines, user, policy, onClose, onDone }) {
  const { t } = useTranslation()
  const [phase, setPhase] = useState('checking') // checking | review | error
  const [pending, setPending] = useState(lines)
  const [results, setResults] = useState(new Map())
  const [acknowledged, setAcknowledged] = useState(new Set())
  // no default: the malfunction attested by AGEA excludes the liability, the user says it
  const [deadlineCode, setDeadlineCode] = useState('')
  const [deadlineText, setDeadlineText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [serverFourEyes, setServerFourEyes] = useState(false)
  const [totals, setTotals] = useState({ confirmed: 0, awaiting_second: 0, accepted: 0 })
  // the last answer that asked to confirm some lines again: the submit is armed again after it
  const [askedAgain, setAskedAgain] = useState(null)
  const confirmation = useConfirmation(askedAgain)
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

  // another selection (other ids) is a new review of its lines; a reload of the same lines changes
  // nothing here
  const startReview = useEffectEvent(() => {
    setPending(lines)
    setResults(new Map())
    setAcknowledged(new Set())
  })
  const reviewedIds = useRef(idsKey)
  useEffect(() => {
    if (reviewedIds.current === idsKey) return
    reviewedIds.current = idsKey
    startReview()
  }, [idsKey])

  const review = useMemo(() => reviewOf(pending, results, username), [pending, results, username])
  const deadline = review.warnings.find((warning) => warning.code === 'deadline')
  const allAcknowledged = review.warnings.every((warning) => acknowledged.has(warning.code))
  const deadlineOk = !deadline || !acknowledged.has('deadline') || (DEADLINE_REASON_CODES.includes(deadlineCode) && reasonState(deadlineText) === 'ok')
  const canSubmit = phase === 'review' && review.candidates.length > 0 && allAcknowledged && deadlineOk && !busy && (!askedAgain || confirmation.armed)

  const toggle = (code) => (event) => {
    const checked = event.target.checked
    setAcknowledged((previous) => {
      const next = new Set(previous)
      if (checked) next.add(code)
      else next.delete(code)
      return next
    })
  }

  const doneCount = CONFIRM_DONE_OUTCOMES.reduce((sum, outcome) => sum + totals[outcome], 0)
  const close = () => onClose?.(doneCount > 0 ? totals : null)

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
      const done = rows.filter((row) => CONFIRM_DONE_OUTCOMES.includes(row.outcome))
      const next = Object.fromEntries(CONFIRM_DONE_OUTCOMES.map((outcome) => [
        outcome, totals[outcome] + done.filter((row) => row.outcome === outcome).length,
      ]))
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
      setAskedAgain(rows.some((row) => row.outcome === 'confirmation_required') ? rows : null)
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

  return (
    <Modal opened onClose={close} size={720} title={t('sian.confirm.title', { count: lines.length })}
      attributes={{ content: { 'data-test-subj': 'sian-confirm-modal' } }}>
      <Stack gap="sm">
        {phase === 'checking' && (
          <Stack gap="xs" data-test-subj="sian-confirm-checking">
            {[0, 1, 2, 3].map((row) => <Skeleton key={row} height={12} radius="sm" />)}
          </Stack>
        )}
        {phase === 'error' && (
          <ErrorAlert error={error} onRetry={() => runChecks()} retryTestSubj="sian-confirm-retry" data-test-subj="sian-confirm-check-error" />
        )}
        {phase === 'review' && (
          <>
            {doneCount > 0 && (
              <Notice tone="success" icon={<IconCheck size={18} />} data-test-subj="sian-confirm-result"
                title={confirmResultText(t, totals, { partial: true })} />
            )}
            <Stack gap={4} data-test-subj="sian-confirm-summary">
              <Text size="sm">{t('sian.confirm.summary', { count: review.candidates.length })}</Text>
              {policy?.sian_four_eyes && <Text size="sm">{t('sian.confirm.four_eyes_policy')}</Text>}
            </Stack>
            {review.blocked.length > 0 && (
              <ErrorAlert icon={<IconCircleX size={18} />} error={t('sian.confirm.blocked', { count: review.blocked.length })} data-test-subj="sian-confirm-blocked">
                <List size="sm">
                  {review.blocked.map(({ line, checks }) => (
                    <List.Item key={line.id} data-test-subj={`sian-confirm-blocked-${line.id}`}>
                      {lineName(t, line)}: {checks.map((result) => checkLabel(t, result.code)).join(', ')}
                    </List.Item>
                  ))}
                </List>
              </ErrorAlert>
            )}
            {(review.fourEyes.length > 0 || serverFourEyes) && (
              <Notice tone="warning" icon={<IconUsers size={18} />} title={t('sian.confirm.four_eyes_title')} data-test-subj="sian-confirm-four-eyes">
                <Text size="sm">{t('sian.confirm.four_eyes', { count: Math.max(review.fourEyes.length, 1) })}</Text>
                {review.fourEyes.length > 0 && <List size="sm">{review.fourEyes.map((line) => <List.Item key={line.id}>{lineName(t, line)}</List.Item>)}</List>}
              </Notice>
            )}
            {review.warnings.length > 0 && (
              <Paper withBorder p="sm" bg="var(--mantine-color-yellow-light)" data-test-subj="sian-confirm-warnings">
                <Stack gap="sm">
                  <div>
                    <Text size="sm" fw={600}>{t('sian.confirm.warnings_title')}</Text>
                    <Text size="sm">{t('sian.confirm.warnings_help')}</Text>
                  </div>
                  {review.warnings.map((warning) => {
                    const details = [...new Set(warning.results.map((result) => checkDetail(t, result)).filter(Boolean))]
                    return (
                      <div key={warning.code}>
                        <Group gap={4} wrap="nowrap" align="center">
                          <Checkbox
                            checked={acknowledged.has(warning.code)}
                            onChange={toggle(warning.code)}
                            label={<><strong>{checkLabel(t, warning.code)}</strong> · {t('sian.confirm.lines', { count: warning.lines.length })}</>}
                            // on the input: the tests read it checked
                            data-test-subj={`sian-confirm-ack-${warning.code}`}
                          />
                          <CheckInfo code={warning.code} />
                        </Group>
                        {details.length > 0 && (
                          <Stack gap={0} pl={30}>
                            {details.map((detail) => <Text key={detail} size="xs" c="dimmed">{detail}</Text>)}
                          </Stack>
                        )}
                      </div>
                    )
                  })}
                  {deadline && (
                    <>
                      <NativeSelect label={t('sian.confirm.deadline_code')} value={deadlineCode} onChange={(event) => setDeadlineCode(event.currentTarget.value)}
                        data={[{ value: '', label: t('sian.confirm.deadline_code_choose') },
                          ...DEADLINE_REASON_CODES.map((code) => ({ value: code, label: t(`sian.deadline_reasons.${code}`) }))]}
                        data-test-subj="sian-confirm-deadline-code" />
                      <Textarea label={t('sian.confirm.deadline_text')} autosize minRows={2} maxLength={REASON_MAX}
                        description={`${t('sian.reason_help', { min: REASON_MIN, max: REASON_MAX })} ${t('sian.no_personal_data')}`}
                        error={acknowledged.has('deadline') && reasonState(deadlineText) !== 'ok' && deadlineText.length > 0}
                        value={deadlineText} onChange={(event) => setDeadlineText(event.currentTarget.value)} data-test-subj="sian-confirm-deadline-text" />
                    </>
                  )}
                </Stack>
              </Paper>
            )}
            {review.candidates.length === 0 && <Text size="sm" c="dimmed" data-test-subj="sian-confirm-nothing">{t('sian.confirm.nothing')}</Text>}
            <ErrorAlert error={error} data-test-subj="sian-confirm-error" />
          </>
        )}
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={close} data-test-subj="sian-confirm-cancel">{doneCount > 0 ? t('sian.close') : t('sian.cancel')}</Button>
          <OnlineOnly>
            <Button variant="filled" loading={busy} disabled={!canSubmit} onClick={submit} data-test-subj="sian-confirm-submit">
              {t('sian.confirm.submit', { count: review.candidates.length })}
            </Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Modal>
  )
}

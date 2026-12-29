import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Modal, Stack, Text, Textarea } from '@mantine/core'
import { apiFetch } from '../../lib/api'
import { formatDateTime, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DateField, ErrorAlert } from '../../ui'
import { attemptKeys, isLateDate } from '../stock/stockFormat'
import { REASON_MAX, REASON_MIN, bottlingErrorText, reasonValid } from './bottlingModel'

// "Etichettato il <data>": the TL2 of a TL1 lot of a customer (the L2 of an L1 lot of the mill),
// POST /bottling/runs/{id}/labelled/ with its
// Idempotency-Key. The day is today by default, never in the future nor before the TL; past the
// SIAN term (`sian_reg_days` of the bottling policy) a reason. No undo: the line goes to the SIAN
// register. Props: { run, onClose, onDone(answer) }.
export default function LabelledModal({ run, onClose, onDone }) {
  const { t } = useTranslation()
  const today = millToday()
  const first = String(run.performed_on || '').slice(0, 10)
  const [day, setDay] = useState(today)
  const [reason, setReason] = useState('')
  const [term, setTerm] = useState(undefined)
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const keys = useRef(attemptKeys())

  useEffect(() => {
    const controller = new AbortController()
    apiFetch('/admin-policy/bottling/', { signal: controller.signal })
      .then((policy) => { if (Number.isInteger(policy?.sian_reg_days)) setTerm(policy.sian_reg_days) })
      // unknown (offline, an older server): the hint keeps 6 days, the server checks the term anyway
      .catch(() => {})
    return () => controller.abort()
  }, [])

  const future = day > today
  const early = Boolean(first) && day < first
  const late = isLateDate(day, today, term)
  const reasonOk = reasonValid(reason)
  const valid = Boolean(day) && !future && !early && (!late || reasonOk)

  const confirm = async (event) => {
    event?.preventDefault?.()
    setSubmitted(true)
    if (!valid || busy) return
    setBusy(true)
    setError(null)
    const body = { labelled_on: day, ...(late ? { reason: reason.trim() } : {}) }
    try {
      const answer = await apiFetch(`/bottling/runs/${run.id}/labelled/`, { method: 'POST', body, idempotencyKey: keys.current.keyFor(body) })
      keys.current.settle()
      onDone?.(answer)
    } catch (failure) {
      keys.current.settle(failure)
      setError({ code: failure?.code || 'request', message: bottlingErrorText(t, failure, 'bottling.lots.label_failed') })
      setBusy(false)
    }
  }

  let dateError = null
  if (future) dateError = t('bottling.errors.invalid_date')
  else if (early) dateError = t('bottling.lots.label_before_run', { date: formatDateTime(`${first}T12:00:00`, { dateStyle: 'short' }) })
  return (
    <Modal opened onClose={busy ? () => {} : onClose} title={t('bottling.lots.label_title', { lot: run.lot_code, code: run.mill_lot ? 'L2' : 'TL2' })}
      attributes={{ content: { 'data-test-subj': 'bottling-run-labelled-modal' } }}>
      <form onSubmit={confirm} noValidate>
        <Stack gap="md">
          <Text size="sm">{t('bottling.lots.label_text')}</Text>
          <DateField
            label={t('bottling.lots.label_date')}
            min={first || undefined}
            max={today}
            value={day}
            onChange={(value) => { setDay(value); setError(null) }}
            error={dateError}
            description={late ? t('bottling.run.late_help', { days: term ?? 6 }) : t('bottling.lots.label_date_help')}
            disabled={busy}
            data-test-subj="bottling-run-labelled-date"
          />
          {late && (
            <Textarea
              label={t('bottling.run.late_reason')}
              description={t('bottling.reason.help')}
              autosize
              minRows={2}
              maxLength={REASON_MAX}
              value={reason}
              onChange={(event) => setReason(event.currentTarget.value)}
              error={submitted && !reasonOk ? t('bottling.reason.length', { min: REASON_MIN, max: REASON_MAX }) : null}
              disabled={busy}
              data-test-subj="bottling-run-labelled-reason"
            />
          )}
          {error && <ErrorAlert error={error.message} data-code={error.code} data-test-subj="bottling-run-labelled-error" />}
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="bottling-run-labelled-cancel">{t('bottling.close')}</Button>
            <OnlineOnly>
              <Button type="submit" loading={busy} data-test-subj="bottling-run-labelled-confirm">{t('bottling.lots.label_save')}</Button>
            </OnlineOnly>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

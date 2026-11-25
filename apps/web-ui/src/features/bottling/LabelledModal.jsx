import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldText,
  EuiForm,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiSpacer,
  EuiText,
  EuiTextArea,
} from '@elastic/eui'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch } from '../../lib/api'
import { formatDateTime, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { attemptKeys, isLateDate } from '../stock/stockFormat'
import { REASON_MAX, REASON_MIN, bottlingErrorText, reasonValid } from './bottlingModel'

// "Etichettato il <data>": the TL2 of a TL1 lot (guida v6 §8.13.9 p. 80; domain review of wave
// F, M4): POST /bottling/runs/{id}/labelled/ {labelled_on, reason?} with its Idempotency-Key.
// The day is today by default, never in the future nor before the TL; past the SIAN term
// (`sian_reg_days` of the bottling policy) a reason. After it the sign of the lot is no longer
// due. No undo: the TL2 goes to the SIAN register. Subjects `bottling-run-labelled-modal`,
// `-date`, `-reason`, `-error`, `-confirm`, `-cancel`. Props: { run, onClose, onDone(answer) }.
export default function LabelledModal({ run, onClose, onDone }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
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
      .catch(() => {}) // the server checks the term again: without the policy the default 6 days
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

  const dateError = future ? t('bottling.errors.invalid_date') : early ? t('bottling.lots.label_before_run', { date: formatDateTime(`${first}T12:00:00`, { dateStyle: 'short' }) }) : undefined
  return (
    <EuiModal onClose={onClose} aria-labelledby="bottling-run-labelled-title" data-test-subj="bottling-run-labelled-modal">
      <EuiModalHeader>
        <EuiModalHeaderTitle id="bottling-run-labelled-title">{t('bottling.lots.label_title', { lot: run.lot_code })}</EuiModalHeaderTitle>
      </EuiModalHeader>
      <EuiModalBody>
        <EuiText size="s"><p>{t('bottling.lots.label_text')}</p></EuiText>
        <EuiSpacer size="m" />
        <EuiForm component="form" id="bottling-run-labelled-form" onSubmit={confirm} noValidate>
          <EuiFormRow label={t('bottling.lots.label_date')} fullWidth isInvalid={!day || future || early} error={dateError}
            helpText={late ? t('bottling.run.late_help', { days: term ?? 6 }) : t('bottling.lots.label_date_help')}>
            <EuiFieldText fullWidth type="date" min={first || undefined} max={today} value={day} onChange={(event) => { setDay(event.target.value); setError(null) }}
              disabled={busy} data-test-subj="bottling-run-labelled-date" />
          </EuiFormRow>
          {late && (
            <EuiFormRow label={t('bottling.run.late_reason')} fullWidth isInvalid={submitted && !reasonOk}
              error={submitted && !reasonOk ? t('bottling.reason.length', { min: REASON_MIN, max: REASON_MAX }) : undefined} helpText={t('bottling.reason.help')}>
              <EuiTextArea fullWidth rows={2} maxLength={REASON_MAX} value={reason} isInvalid={submitted && !reasonOk}
                onChange={(event) => setReason(event.target.value)} disabled={busy} data-test-subj="bottling-run-labelled-reason" />
            </EuiFormRow>
          )}
        </EuiForm>
        {error && (
          <>
            <EuiSpacer size="s" />
            <EuiCallOut size="s" color="danger" iconType="error" title={error.message} data-test-subj="bottling-run-labelled-error" data-code={error.code} />
          </>
        )}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} isDisabled={busy} css={target} data-test-subj="bottling-run-labelled-cancel">{t('bottling.close')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton type="submit" form="bottling-run-labelled-form" fill isLoading={busy} css={target} data-test-subj="bottling-run-labelled-confirm">
            {t('bottling.lots.label_save')}
          </EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}

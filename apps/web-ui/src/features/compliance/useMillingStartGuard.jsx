import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiDescriptionList,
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
import { formatKg } from '../../lib/format'
import { GUARD_REASON, reasonState } from './complianceModel'

// Starting the milling of a partita whose customer needs a fascicolo (docs/specs/amministrazione-
// sian-pacchetti.md §3.3 "Guardia all'avvio della molitura", §3.5; the contract changed by E0,
// §2 and §12). Owner: ADM-1. The server decides: with the policy `warn` the milling starts with
// `warnings`, with `confirm` it answers 409 `fascicolo_required` until a reason comes along,
// with `block` it answers 409 with `overridable: false`. The queue asks the guard around every
// transition to "milling" from a card ("Avanza…" chooses the partite on the server, which
// leaves a refused one in the queue and lists it in `skipped`).
// Contract: ({ user }) -> { beforeStart(ticket), onStartRefused(ticket, response), element }
//   beforeStart     -> Promise<{ proceed, body }>: always proceeds (the server knows the totals).
//   onStartRefused  -> Promise<{ retry, body }>, when the set-status answered 409
//                   `fascicolo_required`; `response` is that answer's body ({ detail, code,
//                   reason_required, overridable, reason_invalid, total_kg, forecast_kg,
//                   threshold_kg, policy }). It opens `compliance-override-modal`: with
//                   `overridable` the reason (`compliance-override-reason`, 10-200 characters)
//                   and `compliance-override-confirm`, which resolves { retry: true, body:
//                   { override_reason } }; without it only `compliance-blocked-callout` and
//                   "Chiudi". Cancelling or closing resolves { retry: false }: the partita stays
//                   in the queue.
//   element         the modal, rendered by the page (or null).
// The set-status goes through the outbox: a refusal of the guard is never a conflict
// (offline/outbox.js REFUSAL_CODES); one sent later from the outbox fails on its card
// (offline.codes.fascicolo_required) and the operator starts it again.
export default function useMillingStartGuard() {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const [refusal, setRefusal] = useState(null) // { ticket, response }
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const settle = useRef(null)

  const finish = useCallback((answer) => {
    const resolve = settle.current
    settle.current = null
    setRefusal(null)
    resolve?.(answer)
  }, [])

  // a page that goes away leaves no promise pending
  useEffect(() => () => settle.current?.({ retry: false }), [])

  const beforeStart = useCallback(async () => ({ proceed: true }), [])

  const onStartRefused = useCallback((ticket, response) => {
    settle.current?.({ retry: false })
    return new Promise((resolve) => {
      settle.current = resolve
      setReason('')
      setTouched(Boolean(response?.reason_invalid))
      setRefusal({ ticket, response: response || {} })
    })
  }, [])

  const state = reasonState(reason, GUARD_REASON)
  const invalid = touched && state !== 'ok'
  const confirm = () => {
    setTouched(true)
    if (state !== 'ok') return
    finish({ retry: true, body: { override_reason: reason.trim() } })
  }

  let element = null
  if (refusal) {
    const { ticket, response } = refusal
    const overridable = response.overridable !== false
    const totals = [
      { title: t('compliance.loaded_here'), description: formatKg(response.loaded_kg) },
      { title: t('compliance.external'), description: formatKg(response.external_kg) },
      { title: t('compliance.forecast'), description: formatKg(response.forecast_kg) },
      { title: t('compliance.total'), description: formatKg(response.total_kg) },
      { title: t('compliance.threshold'), description: formatKg(response.threshold_kg) },
    ].filter((item) => item.description && !item.description.startsWith('—'))
    element = (
      <EuiModal onClose={() => finish({ retry: false })} aria-labelledby="compliance-override-title"
        data-test-subj="compliance-override-modal">
        <EuiModalHeader>
          <EuiModalHeaderTitle id="compliance-override-title">{t('compliance.guard.title')}</EuiModalHeaderTitle>
        </EuiModalHeader>
        <EuiModalBody>
          <EuiText size="s">
            <p>{t('compliance.guard.partita', { number: ticket?.queue_number ?? '—', customer: ticket?.customer?.customer_number ?? '' })}</p>
            <p>{response.reason_code === 'destination' ? t('compliance.guard.because_destination') : t('compliance.guard.because_threshold')}</p>
          </EuiText>
          {totals.length > 0 && (
            <>
              <EuiSpacer size="s" />
              <EuiDescriptionList type="column" compressed listItems={totals} data-test-subj="compliance-override-totals" />
            </>
          )}
          <EuiSpacer size="m" />
          {overridable ? (
            <EuiFormRow
              label={t('compliance.guard.reason')}
              helpText={t('compliance.no_personal_data')}
              isInvalid={invalid}
              error={invalid ? t(response.reason_invalid && state === 'empty' ? 'compliance.guard.reason_refused' : `compliance.reason_${state === 'empty' ? 'short' : state}`, { min: GUARD_REASON.min, max: GUARD_REASON.max }) : undefined}
              fullWidth
            >
              <EuiTextArea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                onBlur={() => setTouched(true)}
                isInvalid={invalid}
                maxLength={GUARD_REASON.max + 50}
                rows={3}
                fullWidth
                autoFocus
                data-test-subj="compliance-override-reason"
              />
            </EuiFormRow>
          ) : (
            <EuiCallOut color="danger" iconType="lock" title={t('compliance.guard.blocked_title')} data-test-subj="compliance-blocked-callout">
              <p>{t('compliance.guard.blocked_body')}</p>
            </EuiCallOut>
          )}
        </EuiModalBody>
        <EuiModalFooter>
          <EuiButtonEmpty onClick={() => finish({ retry: false })} css={target} data-test-subj="compliance-override-cancel">
            {overridable ? t('compliance.guard.cancel') : t('compliance.guard.close')}
          </EuiButtonEmpty>
          {overridable && (
            <EuiButton fill color="warning" onClick={confirm} css={target} data-test-subj="compliance-override-confirm">
              {t('compliance.guard.confirm')}
            </EuiButton>
          )}
        </EuiModalFooter>
      </EuiModal>
    )
  }

  return { beforeStart, onStartRefused, element }
}

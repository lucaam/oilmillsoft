import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiSpacer,
  EuiText,
} from '@elastic/eui'
import { formatKg } from '../../lib/format'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
// F1 slot (fase-2-funzioni-competitor.md §5.5): OilQuantityField { ticket, batch, value, unit,
// onChange({ value, unit }), isInvalid, error, autoFocus } renders the field and its unit; this
// dialog sends oil_kg or oil_liters for the unit it reports.
import OilQuantityField from '../../features/oil/OilQuantityField'
import { readOilUnit } from '../../features/oil/oilSettings'
// ADM-2 slot (amministrazione-sian-pacchetti.md §2 E0, §4.5), "Completa" only:
// MillingDestinationField { ticket, value: { destination, tank_id }, onChange(value), user,
// isInvalid, error } chooses T0A or T0B and the tank; the dialog hands the value to onSubmit and
// the page sends it in the same set-status body as the oil (null fields are left out).
import MillingDestinationField from '../../features/stock/MillingDestinationField'
import { partitaOwnerText } from '../../features/purchases/purchasesModel'
import { decimalText, isDecimalText } from './queueModel'

const NO_DESTINATION = Object.freeze({ destination: null, tank_id: null })

// The recorded quantity in the unit it was measured in (a correction starts from it).
function recorded(batch) {
  if (batch?.oil_measured_unit === 'kg' && batch.oil_kg != null) return { value: String(batch.oil_kg), unit: 'kg' }
  if (batch?.oil_liters != null && Number(batch.oil_liters) > 0) return { value: String(batch.oil_liters), unit: 'l' }
  return { value: '', unit: readOilUnit() }
}

// "Completa" (`queue-complete-dialog`): the partita and its oil in ONE request, set-status with
// oil_liters or oil_kg as a decimal string (one operation, one undo, one item in the outbox).
// "Modifica litri" (`mode="edit"`) reuses it for a recorded batch: the PATCH with If-Match,
// `queue-batch-save` / `queue-batch-cancel`. The field takes the focus: the operator opened the
// dialog to type the oil. onSubmit(oil | null, destination): `destination` is the value of the
// MillingDestinationField slot ("Completa" only); a refusal about it (`destinationError`) shows
// on that field instead of the callout.
export default function CompleteDialog({ mode = 'complete', ticket, user = null, busy = false, error = null, destinationError = null, onSubmit, onClose }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  // a correction starts from the oil still waiting on this device, else from the recorded one
  const [oil, setOil] = useState(() => {
    if (mode !== 'edit') return { value: '', unit: readOilUnit() }
    if (ticket.pendingOil) return { value: String(ticket.pendingOil.value), unit: ticket.pendingOil.unit }
    return recorded(ticket.batch)
  })
  const [invalid, setInvalid] = useState(null)
  const [destination, setDestination] = useState(NO_DESTINATION)
  const edit = mode === 'edit'
  const target = touch ? TOUCH_TARGET : undefined
  const number = ticket.queue_number != null ? ticket.queue_number : '—'

  const submit = (withOil = true) => {
    if (busy) return
    if (!withOil) {
      onSubmit?.(null, destination)
      return
    }
    const value = decimalText(oil.value)
    if (value === '') {
      setInvalid(t(oil.unit === 'kg' ? 'queue.board.oil_required_kg' : 'queue.board.oil_required'))
      return
    }
    if (!isDecimalText(value)) {
      setInvalid(t('queue.board.oil_invalid'))
      return
    }
    setInvalid(null)
    onSubmit?.({ value, unit: oil.unit }, destination)
  }

  return (
    <EuiModal onClose={onClose} data-test-subj={edit ? 'queue-edit-oil-dialog' : 'queue-complete-dialog'} css={{ maxWidth: 560 }}>
      <EuiModalHeader>
        <EuiModalHeaderTitle>{t(edit ? 'queue.board.edit_oil_title' : 'queue.board.complete_title', { number })}</EuiModalHeaderTitle>
      </EuiModalHeader>
      <EuiModalBody>
        <EuiText size="s" color="subdued">
          <p>{t('queue.board.complete_subtitle', { customer: partitaOwnerText(t, ticket), kg: formatKg(ticket.olives_kg) })}</p>
        </EuiText>
        <EuiSpacer size="s" />
        <OilQuantityField
          ticket={ticket}
          batch={ticket.batch}
          value={oil.value}
          unit={oil.unit}
          onChange={(next) => {
            setOil(next)
            setInvalid(null)
          }}
          isInvalid={Boolean(invalid)}
          error={invalid}
          autoFocus
          onSubmit={() => submit(true)}
        />
        {!edit && (
          <MillingDestinationField
            ticket={ticket}
            value={destination}
            onChange={(next) => setDestination({ ...NO_DESTINATION, ...next })}
            user={user}
            isInvalid={Boolean(destinationError)}
            error={destinationError}
          />
        )}
        {error && (
          <>
            <EuiSpacer size="s" />
            <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="queue-dialog-error" />
          </>
        )}
      </EuiModalBody>
      <EuiModalFooter>
        {edit ? (
          <>
            <EuiButtonEmpty data-test-subj="queue-batch-cancel" onClick={onClose} isDisabled={busy} css={target}>{t('common.cancel')}</EuiButtonEmpty>
            <EuiButton fill data-test-subj="queue-batch-save" isLoading={busy} onClick={() => submit(true)} css={target}>{t('queue.board.save_oil')}</EuiButton>
          </>
        ) : (
          <>
            <EuiButtonEmpty data-test-subj="queue-complete-cancel" onClick={onClose} isDisabled={busy} css={target}>{t('common.cancel')}</EuiButtonEmpty>
            <EuiButton data-test-subj="queue-complete-skip" isDisabled={busy} onClick={() => submit(false)} css={target}>{t('queue.board.complete_skip')}</EuiButton>
            <EuiButton fill color="success" data-test-subj="queue-complete-submit" isLoading={busy} onClick={() => submit(true)} css={target}>{t('queue.board.complete_submit')}</EuiButton>
          </>
        )}
      </EuiModalFooter>
    </EuiModal>
  )
}

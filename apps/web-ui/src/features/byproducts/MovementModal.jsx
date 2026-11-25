import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldText,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiSelect,
  EuiText,
  EuiTextArea,
} from '@elastic/eui'
import { ApiError, apiFetch } from '../../lib/api'
import { formatKg, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { newIdempotencyKey } from '../credits/creditsApi'
import { ADJUSTMENT_KINDS, REASON_MIN, errorText, kgOf, movementsPath, parseUnits } from './byproductsApi'

// A movement of the bags of an article (docs/specs/amministrazione-sian-pacchetti.md §10.3): a
// production (byproducts.write) or an adjustment in or out (stock.adjust: the policy
// stock_adjustment_roles), with a reason for the adjustments and an optional past day. The
// server keeps the stock from going below zero (409 stock_negative). Movements are immutable:
// a mistake is reversed from the table.
// Props: { product, kind ('production' | 'adjustment_in' | 'adjustment_out'), canAdjust, onClose,
// onSaved(movement) }
export default function MovementModal({ product, kind: initialKind = 'production', canAdjust = false, onClose, onSaved }) {
  const { t } = useTranslation()
  const kinds = canAdjust ? ['production', ...ADJUSTMENT_KINDS] : ['production']
  const [kind, setKind] = useState(kinds.includes(initialKind) ? initialKind : 'production')
  const [units, setUnits] = useState('')
  const [day, setDay] = useState(millToday())
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const keyRef = useRef(null)
  const unitsValue = parseUnits(units)
  const adjustment = ADJUSTMENT_KINDS.includes(kind)
  const reasonShort = adjustment && reason.trim().length < REASON_MIN
  const kg = unitsValue ? kgOf(unitsValue, product.unit_weight_kg) : null // as the server computes them

  // A changed field is another request: a new Idempotency-Key (as SaleFlyout). The key survives
  // only a retry of the same body after a network failure, so the server never answers a new
  // movement with the stored answer of the previous one.
  const changed = (setter) => (value) => {
    setter(value)
    keyRef.current = null
  }

  const save = async () => {
    if (!unitsValue || reasonShort) {
      setError(!unitsValue ? t('byproducts.movement.invalid_units') : t('byproducts.reason_short', { min: REASON_MIN }))
      return
    }
    const body = { kind, units: unitsValue, ...(day !== millToday() ? { occurred_at: day } : {}), ...(reason.trim() ? { reason: reason.trim() } : {}) }
    keyRef.current = keyRef.current ?? newIdempotencyKey()
    setBusy(true)
    setError('')
    try {
      const movement = await apiFetch(movementsPath(product.id), { method: 'POST', body, idempotencyKey: keyRef.current })
      keyRef.current = null
      onSaved?.(movement)
    } catch (err) {
      if (err instanceof ApiError) keyRef.current = null
      setError(errorText(err, 'byproducts.movement.save_failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <EuiModal onClose={onClose} data-test-subj="byprod-movement-modal">
      <EuiModalHeader>
        <EuiModalHeaderTitle>{t('byproducts.movement.title', { code: product.code })}</EuiModalHeaderTitle>
      </EuiModalHeader>
      <EuiModalBody>
        <EuiFormRow label={t('byproducts.movement.kind')}>
          <EuiSelect options={kinds.map((value) => ({ value, text: t(`byproducts.movement_kinds.${value}`) }))} value={kind}
            onChange={(event) => changed(setKind)(event.target.value)} data-test-subj="byprod-movement-kind" />
        </EuiFormRow>
        <EuiFormRow label={t('byproducts.movement.units')} helpText={kg ? formatKg(kg) : t('byproducts.movement.units_help', { kg: formatKg(product.unit_weight_kg, 3) })}
          isInvalid={units !== '' && !unitsValue}>
          <EuiFieldText value={units} inputMode="numeric" isInvalid={units !== '' && !unitsValue} append={t('byproducts.units_label')}
            onChange={(event) => changed(setUnits)(event.target.value)} data-test-subj="byprod-movement-units" />
        </EuiFormRow>
        <EuiFormRow label={t('byproducts.movement.date')}>
          <EuiFieldText type="date" value={day} max={millToday()} onChange={(event) => changed(setDay)(event.target.value)} data-test-subj="byprod-movement-date" />
        </EuiFormRow>
        <EuiFormRow label={t('byproducts.movement.reason')}
          helpText={`${adjustment ? t('byproducts.reason_min', { min: REASON_MIN }) : t('byproducts.optional')} ${t('credits.no_personal_data')}`}>
          <EuiTextArea rows={2} maxLength={200} value={reason} onChange={(event) => changed(setReason)(event.target.value)} data-test-subj="byprod-movement-reason" />
        </EuiFormRow>
        {kind === 'adjustment_out' && (
          <EuiText size="xs" color="subdued"><p>{t('byproducts.movement.available', { units: product.stock_units })}</p></EuiText>
        )}
        {error && <EuiCallOut color="danger" size="s" title={error} data-test-subj="byprod-movement-error" />}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} data-test-subj="byprod-movement-cancel">{t('byproducts.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill isLoading={busy} isDisabled={!unitsValue || reasonShort} onClick={save} data-test-subj="byprod-movement-save">
            {t('byproducts.movement.save')}
          </EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}

import { useTranslation } from 'react-i18next'
import { EuiFieldNumber, EuiFormRow } from '@elastic/eui'
import { oilYieldText } from './oilYield'

// The oil of a partita being recorded (docs/specs/fase-2-funzioni-competitor.md F1 and §5.5),
// on the queue card and in the board's "Completa" dialog. Owner: WP-OLIO.
// Contract: { ticket, batch, value, unit: 'l' | 'kg', onChange({ value, unit }), isInvalid,
//   error, autoFocus }: the field shows `value` in `unit`; the caller sends `oil_kg` or
//   `oil_liters` according to the unit it gets back.
// For the card's inline editor (WP0-FE, optional): onSubmit() on Enter, onCancel() on Escape,
//   onFocus(), and `append`, the controls after the unit (the card's save and cancel).
// Today (WP0): liters only, exactly the card's editor before Phase 2 (`queue-batch-liters`).
export default function OilQuantityField({
  ticket,
  batch,
  value,
  onChange,
  isInvalid = false,
  error,
  autoFocus = false,
  onSubmit,
  onCancel,
  onFocus,
  append = [],
}) {
  const { t } = useTranslation()
  const helpText = oilYieldText(t, value, ticket, batch)

  // the label points at the field through the id EuiFormRow gives it
  return (
    <EuiFormRow label={t('queue.oil_liters')} display="rowCompressed" isInvalid={isInvalid} error={error} helpText={helpText} fullWidth>
      <EuiFieldNumber
        data-test-subj="queue-batch-liters"
        compressed
        fullWidth
        step={0.01}
        min={0}
        isInvalid={isInvalid}
        value={value}
        onChange={(event) => onChange?.({ value: event.target.value, unit: 'l' })}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && onSubmit) {
            event.preventDefault()
            onSubmit()
          } else if (event.key === 'Escape' && onCancel) {
            onCancel()
          }
        }}
        placeholder={t('queue.liters_placeholder')}
        autoFocus={autoFocus}
        onFocus={onFocus}
        append={[<span key="unit">L</span>, ...append]}
      />
    </EuiFormRow>
  )
}

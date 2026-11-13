import { useTranslation } from 'react-i18next'
import { EuiButtonGroup, EuiFieldNumber, EuiFormRow } from '@elastic/eui'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { bothUnits, densityText, kilosText, litersText, percentText, yieldPercent } from './oilYield'
import { useOilSettings, writeOilUnit } from './oilSettings'

const TOUCH_FIELD = { '.euiFormControlLayout, .euiFieldNumber': { height: 48 } }

// The oil of a partita being recorded (docs/specs/fase-2-funzioni-competitor.md F1 and §5.5), in
// the board's "Completa" and "Modifica litri" dialogs and in "Avanza…". Owner: WP-OLIO.
// Contract: { ticket, batch, value, unit: 'l' | 'kg', onChange({ value, unit }), isInvalid,
//   error, autoFocus }: the field shows `value` in `unit`; the caller sends `oil_kg` or
//   `oil_liters` according to the unit it gets back (never both). Optional: onSubmit() on
//   Enter, onCancel() on Escape, onFocus(), `append` (controls after the unit).
// The unit toggle (`oil-unit-toggle`: L or kg) keeps the number typed and changes its unit, and
// remembers the choice on this device (`oilmill-oil-unit`, see readOilUnit). The help text
// gives the other unit and the yield % on the partita's olives, with the density in force
// (an estimate, "≈", where the role cannot read the settings: the server converts with its own).
export default function OilQuantityField({
  ticket,
  batch,
  value,
  unit = 'l',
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
  const { touch } = useLayoutMode()
  const settings = useOilSettings()
  const kilos = unit === 'kg'
  // the configured density; without it, the one of this batch's last recording, else the default
  const density = settings.densityKnown ? settings.density : (Number(batch?.oil_density_kg_per_l) || settings.density)
  const estimated = !settings.densityKnown
  const both = bothUnits(value, unit, density)
  const percent = both ? yieldPercent(both.kg, ticket?.olives_kg) : null
  const parts = []
  if (both && (both.kg > 0 || both.liters > 0)) {
    parts.push(t(estimated ? 'oil.equivalent_estimated' : 'oil.equivalent', {
      value: kilos ? litersText(both.liters) : kilosText(both.kg),
      density: densityText(density),
    }))
  }
  if (percent !== null) parts.push(t('oil.yield_percent', { value: percentText(percent) }))
  const helpText = parts.length > 0 ? parts.join(' · ') : t('oil.help_empty')

  const setUnit = (next) => {
    if (next === unit) return
    writeOilUnit(next)
    onChange?.({ value, unit: next })
  }

  const toggle = (
    <EuiButtonGroup
      legend={t('oil.unit_legend')}
      data-test-subj="oil-unit-toggle"
      buttonSize={touch ? 'm' : 'compressed'}
      isFullWidth={false}
      idSelected={unit}
      onChange={setUnit}
      css={touch ? { '.euiButtonGroupButton': TOUCH_TARGET } : undefined}
      options={[
        { id: 'l', label: t('oil.unit_liters'), 'data-test-subj': 'oil-unit-l' },
        { id: 'kg', label: t('oil.unit_kg'), 'data-test-subj': 'oil-unit-kg' },
      ]}
    />
  )

  return (
    <EuiFormRow
      label={kilos ? t('oil.field_kg') : t('oil.field_liters')}
      labelAppend={toggle}
      isInvalid={isInvalid}
      error={error}
      helpText={<span data-test-subj="oil-help">{helpText}</span>}
      fullWidth
      // EUI gives the field and its layout a fixed 40 px height: 48 px on touch
      css={touch ? TOUCH_FIELD : undefined}
    >
      <EuiFieldNumber
        key={unit}
        data-test-subj={kilos ? 'queue-batch-kg' : 'queue-batch-liters'}
        compressed={!touch}
        fullWidth
        step={0.01}
        min={0}
        inputMode="decimal"
        isInvalid={isInvalid}
        value={value ?? ''}
        onChange={(event) => onChange?.({ value: event.target.value, unit })}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && onSubmit) {
            event.preventDefault()
            onSubmit()
          } else if (event.key === 'Escape' && onCancel) {
            onCancel()
          }
        }}
        placeholder={kilos ? t('oil.placeholder_kg') : t('oil.placeholder_liters')}
        autoFocus={autoFocus}
        onFocus={onFocus}
        append={[<span key="unit">{kilos ? 'kg' : 'L'}</span>, ...append]}
      />
    </EuiFormRow>
  )
}

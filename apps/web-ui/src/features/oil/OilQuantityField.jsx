import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group } from '@mantine/core'
import { formatPercent } from '../../lib/format'
import { DecimalInput } from '../../ui'
import { bothUnits, densityText, kilosText, litersText, yieldPercent } from './oilYield'
import { useOilSettings, writeOilUnit } from './oilSettings'

const UNITS = ['l', 'kg']

// The oil of a partita being recorded, in litres or kilos: the caller sends `oil_kg` or
// `oil_liters` by the unit it gets back from onChange({ value, unit }), never both. The help
// gives the other unit and the yield with the density in force: an estimate ("circa") where the
// role cannot read the settings, since the server converts with its own. Enter and Escape go to
// onSubmit and onCancel; `append` are controls after the unit toggle.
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
  const id = useId()
  const settings = useOilSettings()
  const kilos = unit === 'kg'
  // the configured density; without it, the one of this batch's last recording, else the default
  const density = settings.densityKnown ? settings.density : (Number(batch?.oil_density_kg_per_l) || settings.density)
  const both = bothUnits(value, unit, density)
  const percent = both ? yieldPercent(both.kg, ticket?.olives_kg) : null
  const parts = []
  if (both && (both.kg > 0 || both.liters > 0)) {
    parts.push(t(settings.densityKnown ? 'oil.equivalent' : 'oil.equivalent_estimated', {
      value: kilos ? litersText(both.liters) : kilosText(both.kg),
      density: densityText(density),
    }))
  }
  if (percent !== null) parts.push(t('oil.yield_percent', { value: formatPercent(percent, 2) }))
  const helpText = parts.length > 0 ? parts.join(' · ') : t('oil.help_empty')

  const setUnit = (next) => {
    if (next === unit) return
    writeOilUnit(next)
    onChange?.({ value, unit: next })
  }

  const toggle = (
    <Button.Group role="group" aria-label={t('oil.unit_legend')} data-test-subj="oil-unit-toggle">
      {UNITS.map((option) => (
        <Button
          key={option}
          variant={option === unit ? 'light' : 'default'}
          aria-pressed={option === unit}
          onClick={() => setUnit(option)}
          data-test-subj={`oil-unit-${option}`}
        >
          {t(option === 'kg' ? 'oil.unit_kg' : 'oil.unit_liters')}
        </Button>
      ))}
    </Button.Group>
  )

  return (
    <DecimalInput
      id={id}
      label={kilos ? t('oil.field_kg') : t('oil.field_liters')}
      description={<span data-test-subj="oil-help">{helpText}</span>}
      inputWrapperOrder={['label', 'input', 'description', 'error']}
      error={isInvalid ? (error || true) : undefined}
      unit={kilos ? 'kg' : 'L'}
      value={value}
      onChange={(text) => onChange?.({ value: text, unit })}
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
      inputContainer={(input) => (
        <Group gap="xs" wrap="nowrap" align="flex-start">
          <Box flex={1} miw={0}>{input}</Box>
          {toggle}
          {append}
        </Group>
      )}
      data-test-subj={kilos ? 'queue-batch-kg' : 'queue-batch-liters'}
    />
  )
}

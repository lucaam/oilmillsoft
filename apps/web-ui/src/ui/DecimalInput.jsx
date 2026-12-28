import { TextInput } from '@mantine/core'

const DECIMAL = /^\d*[.,]?\d*$/
const SIGNED_DECIMAL = /^-?\d*[.,]?\d*$/

// Kilograms, litres, euro, percentages: the text as typed ("12,5"), never a float. The value
// goes to the API through apiDecimal() of lib/format.js. Keys other than digits and one decimal
// separator are ignored.
export default function DecimalInput({ value, onChange, unit, allowNegative = false, ...rest }) {
  const pattern = allowNegative ? SIGNED_DECIMAL : DECIMAL
  return (
    <TextInput
      inputMode="decimal"
      autoComplete="off"
      value={value ?? ''}
      onChange={(event) => {
        const text = event.currentTarget.value.trim()
        if (pattern.test(text)) onChange(text)
      }}
      rightSection={unit}
      rightSectionWidth={unit ? Math.max(36, unit.length * 9 + 16) : undefined}
      styles={{ input: { fontVariantNumeric: 'tabular-nums' }, section: { color: 'var(--mantine-color-dimmed)' } }}
      {...rest}
    />
  )
}

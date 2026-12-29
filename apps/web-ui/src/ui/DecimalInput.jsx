import { TextInput } from '@mantine/core'
import { useTranslation } from 'react-i18next'

const DECIMAL = /^\d*[.,]?\d*$/
const SIGNED_DECIMAL = /^-?\d*[.,]?\d*$/

const apiForm = (text) => text.replace(',', '.')

// A number pasted from a spreadsheet or a bank statement ("1.234,56", "1 234,56"): the spaces
// go and, with more than one separator, the last one is the decimal one, the others group
// thousands ("1.234.567" has none). A single separator is the decimal one, as when typing.
export function pastedDecimal(text) {
  const compact = String(text ?? '').replace(/\s/g, '')
  const separators = compact.match(/[.,]/g) ?? []
  if (separators.length < 2) return compact
  if (new Set(separators).size === 1) return compact.replace(/[.,]/g, '')
  const last = Math.max(compact.lastIndexOf('.'), compact.lastIndexOf(','))
  return `${compact.slice(0, last).replace(/[.,]/g, '')}.${compact.slice(last + 1)}`
}

// Kilograms, litres, euro, percentages: a decimal string, never a float. The field shows the
// decimal separator of the language ("5,500" in Italian, no thousands separator) and takes a
// comma or a dot; onChange gets the API form with a dot ("5.500", "5." while typing "5,").
// Keys other than digits and one decimal separator are ignored.
export default function DecimalInput({ value, onChange, onPaste, unit, allowNegative = false, ...rest }) {
  const { i18n } = useTranslation()
  const separator = i18n.language?.startsWith('en') ? '.' : ','
  const pattern = allowNegative ? SIGNED_DECIMAL : DECIMAL
  const shown = String(value ?? '').replace(/[.,]/, separator)

  const change = (event) => {
    const input = event.currentTarget
    const text = input.value.trim()
    if (!pattern.test(text)) return
    // the other separator, typed, becomes this one where it is: a re-render would move the caret to the end
    const display = text.replace(/[.,]/, separator)
    if (display !== input.value) {
      const { selectionStart, selectionEnd } = input
      input.value = display
      input.setSelectionRange(selectionStart, selectionEnd)
    }
    onChange(apiForm(text))
  }

  const paste = (event) => {
    onPaste?.(event)
    const pasted = event.clipboardData?.getData('text') ?? ''
    const clean = pastedDecimal(pasted)
    if (event.defaultPrevented || clean === pasted) return
    event.preventDefault()
    const input = event.currentTarget
    const start = input.selectionStart ?? input.value.length
    const end = input.selectionEnd ?? input.value.length
    const text = `${input.value.slice(0, start)}${clean}${input.value.slice(end)}`
    if (pattern.test(text)) onChange(apiForm(text))
  }

  return (
    <TextInput
      inputMode="decimal"
      autoComplete="off"
      value={shown}
      onChange={change}
      onPaste={paste}
      rightSection={unit}
      rightSectionWidth={unit ? Math.max(36, unit.length * 9 + 16) : undefined}
      styles={{ input: { fontVariantNumeric: 'tabular-nums' }, section: { color: 'var(--mantine-color-dimmed)' } }}
      {...rest}
    />
  )
}

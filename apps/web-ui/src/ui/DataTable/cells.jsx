import { Checkbox, Text, Tooltip } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { fieldValue } from './query'
import classes from './TableView.module.css'

// The attributes a page puts on a row (or on its card): data-test-subj, onClick, style...
export function rowAttributes(rowProps, row) {
  const given = typeof rowProps === 'function' ? rowProps(row) : rowProps
  if (!given || typeof given !== 'object') return {}
  return { ...given }
}

// the mark of the row a page points at, spread after the page's own attributes so they cannot undo it
export const highlightAttributes = (highlighted, ref) => (highlighted ? { ref, bg: 'var(--app-selection)', 'data-highlighted': true } : null)

const hasField = (column) => typeof column.field === 'string' && column.field !== ''

// A column with a field renders render(value, row), one without render(row).
export function cellContent(column, row) {
  if (typeof column.render === 'function') {
    return hasField(column) ? column.render(fieldValue(row, column.field), row) : column.render(row)
  }
  if (!hasField(column)) return null
  const value = fieldValue(row, column.field)
  if (value === null || value === undefined || value === '') return null
  if (Array.isArray(value)) return value.join(', ')
  return typeof value === 'object' ? null : String(value)
}

export const isEmptyContent = (content) => content === null || content === undefined || content === false || content === ''

export const columnAlign = (column) => column.align ?? (column.dataType === 'number' ? 'right' : undefined)

// "37,79 kg" or "29/12/26, 14:41" broken over two lines reads as two values
export const keepsWhole = (column) => columnAlign(column) === 'right' || ['number', 'date'].includes(column.dataType)

// truncateText: true (one line) or { lines }; the width caps the text, else 16rem.
export function truncated(column, content) {
  const truncate = column.truncateText
  if (!truncate || isEmptyContent(content)) return content
  const maw = column.width ?? '16rem'
  if (typeof truncate === 'object' && truncate.lines > 1) {
    return <Text component="div" inherit lineClamp={truncate.lines} maw={maw}>{content}</Text>
  }
  return <Text component="div" inherit truncate="end" maw={maw}>{content}</Text>
}

export const canSelectRow = (selection, row) => !selection?.canSelect || Boolean(selection.canSelect(row))

// The checkbox of a row (`checkboxSelectRow-<id>`); a row the page cannot select is disabled, with
// why in a tooltip (on a span: a disabled input gets no hover).
export function RowCheckbox({ selection, row, id }) {
  const { t } = useTranslation()
  const allowed = canSelectRow(selection, row)
  // the label around the box is the target: 48 px in touch mode
  const box = (
    <label className={classes.checkTarget}>
      <Checkbox
        aria-label={t('table.select_row')}
        checked={selection.selected.has(id)}
        disabled={!allowed}
        onChange={() => selection.onToggle(id)}
        data-test-subj={`checkboxSelectRow-${id}`}
      />
    </label>
  )
  if (allowed || !selection.notSelectableLabel) return box
  return <Tooltip label={selection.notSelectableLabel}><span>{box}</span></Tooltip>
}

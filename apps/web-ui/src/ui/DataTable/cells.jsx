import { Text } from '@mantine/core'
import { fieldValue } from './query'

const EUI_ROW_PROPS = ['isSelected', 'isSelectable', 'isExpandable', 'isExpanded', 'hasActions']

// The attributes a page puts on a row (or on its card): data-test-subj, onClick, style...
export function rowAttributes(rowProps, row) {
  const given = typeof rowProps === 'function' ? rowProps(row) : rowProps
  if (!given || typeof given !== 'object') return {}
  const attributes = { ...given }
  EUI_ROW_PROPS.forEach((key) => delete attributes[key])
  return attributes
}

const hasField = (column) => typeof column.field === 'string' && column.field !== ''

// EUI's semantics: a column with a field renders render(value, row), one without render(row).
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

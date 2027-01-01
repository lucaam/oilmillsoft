import { Fragment, useEffect, useState } from 'react'
import { Checkbox, Flex, Group, Skeleton, Table, UnstyledButton, VisuallyHidden } from '@mantine/core'
import { IconArrowDown, IconArrowUp, IconSelector } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { columnKey } from './columns'
import { RowCheckbox, canSelectRow, cellContent, columnAlign, highlightAttributes, keepsWhole, rowAttributes, truncated } from './cells'
import RowActions, { PrimaryActionButton } from './RowActions'
import classes from './TableView.module.css'

const SELECTED_BG = 'var(--app-selection)'
// the app's header height, which the shell's main sets
const HEADER_HEIGHT = 'var(--app-header-height, 0px)'
const stop = (event) => event.stopPropagation()

// The table takes the width of its box and long texts wrap. One that still does not fit (a
// narrow screen, a drawer) scrolls sideways in its box, with the row actions kept in view: the
// box is then at most as tall as the window and the header sticks inside it (a sticky header
// cannot follow the page out of a box that scrolls). A table that fits keeps its header under
// the app's header.
function useWide(container, table) {
  const [wide, setWide] = useState(false)
  useEffect(() => {
    if (!container || !table || typeof ResizeObserver === 'undefined') return undefined
    const measure = () => setWide(table.offsetWidth > container.clientWidth + 1)
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    observer.observe(table)
    measure()
    return () => observer.disconnect()
  }, [container, table])
  return wide
}

// While a table wider than its box is not scrolled to its end, the columns slide under the row
// actions kept in view: they then show a line and a shadow on that side.
function useCovered(container, wide) {
  const [covered, setCovered] = useState(false)
  useEffect(() => {
    if (!container || !wide) {
      setCovered(false)
      return undefined
    }
    const measure = () => setCovered(container.scrollLeft + container.clientWidth < container.scrollWidth - 1)
    container.addEventListener('scroll', measure, { passive: true })
    measure()
    return () => container.removeEventListener('scroll', measure)
  }, [container, wide])
  return covered
}

function SortHeader({ column, sort, onSort }) {
  const key = columnKey(column)
  const active = sort?.field === key
  const Icon = active ? (sort.direction === 'desc' ? IconArrowDown : IconArrowUp) : IconSelector
  return (
    <UnstyledButton
      fw={600}
      fz="sm"
      mih="var(--app-touch-target)"
      onClick={() => onSort(column)}
      data-test-subj={`data-table-sort-${key}`}
    >
      <Flex component="span" gap={4} align="center" wrap="nowrap">
        <span>{column.name}</span>
        <Icon size={14} stroke={1.75} aria-hidden opacity={active ? 1 : 0.45} />
      </Flex>
    </UnstyledButton>
  )
}

export default function TableView({
  columns,
  rows,
  idOf,
  rowHeader,
  caption,
  stickyHeader,
  sort,
  canSort,
  onSort,
  selection,
  primaryAction,
  actions,
  rowProps,
  expandedRows,
  highlightKey,
  highlightRef,
  skeletonRows = 0,
  touch,
}) {
  const { t } = useTranslation()
  const [container, setContainer] = useState(null)
  const [table, setTable] = useState(null)
  const wide = useWide(container, table)
  const covered = useCovered(container, wide)
  const hasActions = actions?.length > 0
  // the primary action and the ⋯ share the last column, which stays in view when the table scrolls
  const hasEnd = Boolean(primaryAction) || hasActions
  const endClass = wide ? classes.end : undefined
  const width = columns.length + (selection ? 1 : 0) + (hasEnd ? 1 : 0)
  const pageIds = rows.filter((row) => canSelectRow(selection, row)).map(idOf)
  const selectedOnPage = selection ? pageIds.filter((id) => selection.selected.has(id)).length : 0
  const skeleton = skeletonRows > 0

  const sortable = (column) => !skeleton && Boolean(canSort?.(column))
  const sortOf = (column) => {
    if (!sortable(column)) return undefined
    if (sort?.field !== columnKey(column)) return undefined
    return sort.direction === 'desc' ? 'descending' : 'ascending'
  }

  const head = (
    <Table.Thead className={classes.head}>
      <Table.Tr>
        {selection && (
          <Table.Th w={40}>
            <label className={classes.checkTarget}>
              <Checkbox
                aria-label={t('table.select_all')}
                checked={pageIds.length > 0 && selectedOnPage === pageIds.length}
                indeterminate={selectedOnPage > 0 && selectedOnPage < pageIds.length}
                disabled={pageIds.length === 0}
                onChange={() => selection.onTogglePage(pageIds)}
                data-test-subj="checkboxSelectAll"
              />
            </label>
          </Table.Th>
        )}
        {columns.map((column, index) => (
          <Table.Th
            key={`${index}-${columnKey(column)}`}
            w={column.width ?? (column.isExpander ? '1%' : undefined)}
            ta={columnAlign(column)}
            aria-sort={sortOf(column)}
            data-test-subj={column['data-test-subj']}
          >
            {column.isExpander && <VisuallyHidden>{column.name}</VisuallyHidden>}
            {!column.isExpander && (sortable(column) ? <SortHeader column={column} sort={sort} onSort={onSort} /> : column.name)}
          </Table.Th>
        ))}
        {hasEnd && <Table.Th className={endClass}><VisuallyHidden>{t('common.actions')}</VisuallyHidden></Table.Th>}
      </Table.Tr>
    </Table.Thead>
  )

  const skeletonBody = (
    <Table.Tbody>
      {Array.from({ length: skeletonRows }, (_, row) => (
        <Table.Tr key={row}>
          {Array.from({ length: width }, (__, cell) => (
            <Table.Td key={cell}><Skeleton height={12} radius="sm" /></Table.Td>
          ))}
        </Table.Tr>
      ))}
    </Table.Tbody>
  )

  const body = (
    <Table.Tbody>
      {rows.map((row) => {
        const id = idOf(row)
        const selected = selection?.selected.has(id) ?? false
        const primary = primaryAction ? primaryAction(row) : null
        const expanded = expandedRows?.[id]
        const highlighted = highlightKey != null && String(id) === highlightKey
        return (
          <Fragment key={id}>
            <Table.Tr
              bg={selected ? SELECTED_BG : undefined}
              data-selected={selected || undefined}
              {...rowAttributes(rowProps, row)}
              {...highlightAttributes(highlighted, highlightRef)}
            >
              {selection && (
                <Table.Td onClick={stop}><RowCheckbox selection={selection} row={row} id={id} /></Table.Td>
              )}
              {columns.map((column, index) => {
                const isHeader = Boolean(rowHeader) && column.field === rowHeader
                const Cell = isHeader ? Table.Th : Table.Td
                return (
                  <Cell
                    key={`${index}-${columnKey(column)}`}
                    scope={isHeader ? 'row' : undefined}
                    fw={isHeader ? 500 : undefined}
                    ta={columnAlign(column)}
                    className={keepsWhole(column) ? classes.whole : undefined}
                  >
                    {truncated(column, cellContent(column, row))}
                  </Cell>
                )
              })}
              {hasEnd && (
                <Table.Td className={endClass}>
                  <Group gap={4} wrap="nowrap" justify="flex-end">
                    {primary && <PrimaryActionButton action={primary} row={row} touch={touch} />}
                    {hasActions && <RowActions actions={actions} row={row} touch={touch} />}
                  </Group>
                </Table.Td>
              )}
            </Table.Tr>
            {expanded !== undefined && expanded !== null && (
              <Table.Tr>
                <Table.Td colSpan={width}>{expanded}</Table.Td>
              </Table.Tr>
            )}
          </Fragment>
        )
      })}
    </Table.Tbody>
  )

  return (
    <Table.ScrollContainer
      ref={setContainer}
      className={covered ? classes.covered : undefined}
      data-covered={covered || undefined}
      type="native"
      minWidth={0}
      style={wide ? { overflowX: 'auto', maxHeight: `calc(100dvh - ${HEADER_HEIGHT})` } : { overflowX: 'visible' }}
      data-test-subj={skeleton ? 'data-table-loading' : undefined}
      aria-busy={skeleton || undefined}
    >
      <Table
        ref={setTable}
        stickyHeader={stickyHeader}
        stickyHeaderOffset={wide ? 0 : `calc(${HEADER_HEIGHT})`}
        highlightOnHover={!skeleton}
        tabularNums
        verticalSpacing="xs"
      >
        {caption && <caption><VisuallyHidden>{caption}</VisuallyHidden></caption>}
        {head}
        {skeleton ? skeletonBody : body}
      </Table>
    </Table.ScrollContainer>
  )
}

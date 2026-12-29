import { Fragment, useEffect, useState } from 'react'
import { Checkbox, Flex, Skeleton, Table, UnstyledButton, VisuallyHidden } from '@mantine/core'
import { IconArrowDown, IconArrowUp, IconSelector } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { columnKey } from './columns'
import { cellContent, columnAlign, rowAttributes, truncated } from './cells'
import RowActions, { PrimaryActionButton } from './RowActions'

const SELECTED_BG = 'var(--mantine-primary-color-light)'
// the app's header height; EUI's fixed header sets the second while pages still use it
const HEADER_HEIGHT = 'var(--app-header-height, var(--euiFixedHeadersOffset, 0px))'
const stop = (event) => event.stopPropagation()

// A table wider than its box scrolls sideways in it: the box is then at most as tall as the
// window and the header sticks inside it (a sticky header cannot follow the page out of a
// box that scrolls). A table that fits keeps its header under the app's header.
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

function SortHeader({ column, sort, onSort }) {
  const key = columnKey(column)
  const active = sort?.field === key
  const Icon = active ? (sort.direction === 'desc' ? IconArrowDown : IconArrowUp) : IconSelector
  return (
    <UnstyledButton
      fw={600}
      fz="sm"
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
  skeletonRows = 0,
  touch,
}) {
  const { t } = useTranslation()
  const [container, setContainer] = useState(null)
  const [table, setTable] = useState(null)
  const wide = useWide(container, table)
  const hasActions = actions?.length > 0
  const width = columns.length + (selection ? 1 : 0) + (primaryAction ? 1 : 0) + (hasActions ? 1 : 0)
  const pageIds = rows.map(idOf)
  const selectedOnPage = selection ? pageIds.filter((id) => selection.selected.has(id)).length : 0
  const skeleton = skeletonRows > 0

  const sortable = (column) => !skeleton && Boolean(canSort?.(column))
  const sortOf = (column) => {
    if (!sortable(column)) return undefined
    if (sort?.field !== columnKey(column)) return undefined
    return sort.direction === 'desc' ? 'descending' : 'ascending'
  }

  const head = (
    <Table.Thead>
      <Table.Tr>
        {selection && (
          <Table.Th w={40}>
            <Checkbox
              aria-label={t('table.select_all')}
              checked={pageIds.length > 0 && selectedOnPage === pageIds.length}
              indeterminate={selectedOnPage > 0 && selectedOnPage < pageIds.length}
              disabled={skeleton}
              onChange={() => selection.onTogglePage(pageIds)}
              data-test-subj="checkboxSelectAll"
            />
          </Table.Th>
        )}
        {columns.map((column, index) => (
          <Table.Th
            key={`${index}-${columnKey(column)}`}
            w={column.width}
            ta={columnAlign(column)}
            aria-sort={sortOf(column)}
            data-test-subj={column['data-test-subj']}
          >
            {sortable(column) ? <SortHeader column={column} sort={sort} onSort={onSort} /> : column.name}
          </Table.Th>
        ))}
        {primaryAction && <Table.Th><VisuallyHidden>{t('table.primary_action')}</VisuallyHidden></Table.Th>}
        {hasActions && <Table.Th><VisuallyHidden>{t('common.actions')}</VisuallyHidden></Table.Th>}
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
        return (
          <Fragment key={id}>
            <Table.Tr bg={selected ? SELECTED_BG : undefined} {...rowAttributes(rowProps, row)}>
              {selection && (
                <Table.Td onClick={stop}>
                  <Checkbox
                    aria-label={t('table.select_row')}
                    checked={selected}
                    onChange={() => selection.onToggle(id)}
                    data-test-subj={`checkboxSelectRow-${id}`}
                  />
                </Table.Td>
              )}
              {columns.map((column, index) => {
                const isHeader = Boolean(rowHeader) && column.field === rowHeader
                const Cell = isHeader ? Table.Th : Table.Td
                return (
                  <Cell key={`${index}-${columnKey(column)}`} scope={isHeader ? 'row' : undefined} fw={isHeader ? 500 : undefined} ta={columnAlign(column)}>
                    {truncated(column, cellContent(column, row))}
                  </Cell>
                )
              })}
              {primaryAction && (
                <Table.Td>{primary && <PrimaryActionButton action={primary} row={row} touch={touch} />}</Table.Td>
              )}
              {hasActions && <Table.Td><RowActions actions={actions} row={row} touch={touch} /></Table.Td>}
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
        style={{ width: 'max-content', minWidth: '100%' }}
      >
        {caption && <caption><VisuallyHidden>{caption}</VisuallyHidden></caption>}
        {head}
        {skeleton ? skeletonBody : body}
      </Table>
    </Table.ScrollContainer>
  )
}

import { Box, Checkbox, Flex, Group, NativeSelect, Pagination, Progress, Skeleton, Stack, Table, Text, Tooltip, UnstyledButton, VisuallyHidden } from '@mantine/core'
import { IconArrowDown, IconArrowUp, IconSelector } from '@tabler/icons-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

const SKELETON_ROWS = 5

const cell = (column, row) => {
  if (typeof column.render === 'function') return column.field ? column.render(row[column.field], row) : column.render(row)
  const value = column.field ? row[column.field] : null
  return value === null || value === undefined || value === '' ? null : String(value)
}

function SortHeader({ column, sort, onSort }) {
  const active = sort?.field === column.field
  const Icon = active ? (sort.direction === 'desc' ? IconArrowDown : IconArrowUp) : IconSelector
  const next = active && sort.direction === 'asc' ? 'desc' : 'asc'
  return (
    <UnstyledButton fw={600} fz="sm" onClick={() => onSort(column.field, next)}>
      <Flex component="span" gap={4} align="center" wrap="nowrap">
        <span>{column.name}</span>
        <Icon size={14} stroke={1.75} aria-hidden opacity={active ? 1 : 0.45} />
      </Flex>
    </UnstyledButton>
  )
}

// A list paginated and ordered by the server (the shared DataTable pages and sorts the rows it
// has): the page and its size, the order and the selection are the caller's. Columns take
// DataTable's shape: { field?, name, render(value, row) | render(row), align, width, sortable }.
// selection: { selected: Set of ids, onChange(Set), selectable?(row), notSelectable? (tooltip) }
export default function ServerTable({
  items,
  total,
  columns,
  page,
  pageSize,
  pageSizes,
  onPage,
  sort,
  onSort,
  selection,
  loading = false,
  noItemsMessage,
  caption,
  rowProps,
  'data-test-subj': testSubj,
}) {
  const { t } = useTranslation()
  const sizeId = useId()
  const pageCount = Math.max(1, Math.ceil((total ?? 0) / pageSize))
  const selectable = (row) => (selection?.selectable ? selection.selectable(row) : true)
  const pageIds = selection ? items.filter(selectable).map((row) => row.id) : []
  const selectedOnPage = selection ? pageIds.filter((id) => selection.selected.has(id)).length : 0
  const width = columns.length + (selection ? 1 : 0)
  const toggle = (id) => {
    const next = new Set(selection.selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    selection.onChange(next)
  }
  const togglePage = () => {
    const all = pageIds.length > 0 && selectedOnPage === pageIds.length
    const next = new Set(selection.selected)
    pageIds.forEach((id) => (all ? next.delete(id) : next.add(id)))
    selection.onChange(next)
  }
  const skeleton = loading && items.length === 0

  let body
  if (skeleton) {
    body = Array.from({ length: SKELETON_ROWS }, (_row, index) => (
      <Table.Tr key={index}>{Array.from({ length: width }, (_cell, column) => <Table.Td key={column}><Skeleton height={12} radius="sm" /></Table.Td>)}</Table.Tr>
    ))
  } else if (items.length === 0) {
    body = (
      <Table.Tr>
        <Table.Td colSpan={width}>
          {typeof noItemsMessage === 'string' || !noItemsMessage
            ? <Text size="sm" c="dimmed" ta="center" py="md">{noItemsMessage ?? t('common.no_items')}</Text>
            : noItemsMessage}
        </Table.Td>
      </Table.Tr>
    )
  } else {
    body = items.map((row) => {
      const attributes = rowProps ? rowProps(row) : {}
      const checked = selection?.selected.has(row.id) ?? false
      const allowed = selection ? selectable(row) : false
      const box = selection && (
        // on the input, as EUI and the shared DataTable put it: the E2E check() it
        <Checkbox
          aria-label={t('table.select_row')}
          checked={checked}
          disabled={!allowed}
          onChange={() => toggle(row.id)}
          data-test-subj={`checkboxSelectRow-${row.id}`}
        />
      )
      return (
        <Table.Tr key={row.id} bg={checked ? 'var(--mantine-primary-color-light)' : undefined} {...attributes}>
          {selection && (
            <Table.Td w={40}>
              {allowed || !selection.notSelectable ? box : <Tooltip label={selection.notSelectable}><span>{box}</span></Tooltip>}
            </Table.Td>
          )}
          {columns.map((column, index) => (
            <Table.Td key={column.field ?? index} ta={column.align} w={column.width}>{cell(column, row)}</Table.Td>
          ))}
        </Table.Tr>
      )
    })
  }

  return (
    <Stack gap="xs" data-test-subj={testSubj}>
      {loading && items.length > 0 && <Progress size={3} value={100} striped animated aria-label={t('table.refreshing')} />}
      <Table.ScrollContainer minWidth={0} type="native">
        <Table highlightOnHover verticalSpacing="xs" tabularNums aria-busy={skeleton || undefined}>
          {caption && <caption><VisuallyHidden>{caption}</VisuallyHidden></caption>}
          <Table.Thead>
            <Table.Tr>
              {selection && (
                <Table.Th w={40}>
                  <Checkbox
                    aria-label={t('table.select_all')}
                    checked={pageIds.length > 0 && selectedOnPage === pageIds.length}
                    indeterminate={selectedOnPage > 0 && selectedOnPage < pageIds.length}
                    disabled={pageIds.length === 0}
                    onChange={togglePage}
                    data-test-subj="checkboxSelectAll"
                  />
                </Table.Th>
              )}
              {columns.map((column, index) => (
                <Table.Th key={column.field ?? index} ta={column.align} w={column.width}
                  aria-sort={column.sortable && sort?.field === column.field ? (sort.direction === 'desc' ? 'descending' : 'ascending') : undefined}>
                  {column.sortable && onSort ? <SortHeader column={column} sort={sort} onSort={onSort} /> : column.name}
                </Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>{body}</Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      {(pageCount > 1 || pageSizes) && total > 0 && (
        <Group justify="space-between" gap="sm" wrap="wrap" component="nav" aria-label={t('table.pagination')}>
          {pageSizes ? (
            <Group gap="xs" wrap="nowrap">
              <Text component="label" htmlFor={sizeId} size="sm" c="dimmed">{t('table.rows_per_page')}</Text>
              <NativeSelect id={sizeId} value={String(pageSize)} onChange={(event) => onPage(0, Number(event.currentTarget.value))}
                data={pageSizes.map((size) => String(size))} />
            </Group>
          ) : <Box />}
          {pageCount > 1 && (
            <Pagination
              total={pageCount}
              value={Math.min(page, pageCount - 1) + 1}
              onChange={(next) => onPage(next - 1, pageSize)}
              getItemProps={(number) => ({ 'aria-label': t('table.page', { page: number }) })}
              getControlProps={(control) => (control === 'next' || control === 'previous'
                ? { 'aria-label': t(control === 'next' ? 'table.next_page' : 'table.previous_page') }
                : {})}
            />
          )}
        </Group>
      )}
    </Stack>
  )
}

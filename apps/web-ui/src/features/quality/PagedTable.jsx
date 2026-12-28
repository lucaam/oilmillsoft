import { Box, Group, NativeSelect, Pagination, Progress, Table, Text, VisuallyHidden } from '@mantine/core'
import { useTranslation } from 'react-i18next'

export const PAGE_SIZES = Object.freeze([25, 50, 100])

// EUI's semantics: a column with a field renders render(value, row), one without render(row)
function cell(column, row) {
  if (!column.render) return column.field ? row[column.field] : null
  return column.field ? column.render(row[column.field], row) : column.render(row)
}

// A list the server pages (`?page=&page_size=`, `count`): one page of rows and the pager under
// it. The shared DataTable pages in the browser, so it cannot show the millings of every
// campaign. Columns take the DataTable's shape: { field?, name, width?, align?, render }.
export default function PagedTable({ items, columns, loading = false, caption, rowProps, page, pageSize, total, onPage, onPageSize, 'data-test-subj': testSubj }) {
  const { t } = useTranslation()
  const pages = Math.max(1, Math.ceil((total ?? 0) / pageSize))
  return (
    <Box data-test-subj={testSubj} aria-busy={loading || undefined}>
      {loading && <Progress size={3} value={100} striped animated aria-label={t('table.refreshing')} />}
      <Table.ScrollContainer minWidth={720} type="native">
        <Table verticalSpacing="xs" highlightOnHover tabularNums>
          {caption && <caption><VisuallyHidden>{caption}</VisuallyHidden></caption>}
          <Table.Thead>
            <Table.Tr>
              {columns.map((column) => <Table.Th key={column.name} w={column.width} ta={column.align}>{column.name}</Table.Th>)}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {items.map((row) => (
              <Table.Tr key={row.id ?? row.batch_id ?? row.tank?.id} {...(rowProps?.(row) ?? {})}>
                {columns.map((column) => <Table.Td key={column.name} ta={column.align}>{cell(column, row)}</Table.Td>)}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      {total > 0 && (
        <Group justify="space-between" mt="xs" gap="sm" wrap="wrap">
          <Group gap="xs" wrap="nowrap">
            <Text size="sm" c="dimmed">{t('table.rows_per_page')}</Text>
            <NativeSelect
              aria-label={t('table.rows_per_page')}
              value={String(pageSize)}
              onChange={(event) => onPageSize(Number(event.currentTarget.value))}
              data={PAGE_SIZES.map((size) => String(size))}
              data-test-subj={testSubj ? `${testSubj}-page-size` : undefined}
            />
          </Group>
          <Pagination
            total={pages}
            value={page + 1}
            onChange={(next) => onPage(next - 1)}
            getItemProps={(number) => ({ 'aria-label': t('table.page', { page: number }) })}
            getControlProps={(control) => ({ 'aria-label': t(control === 'next' ? 'table.next_page' : 'table.previous_page') })}
            data-test-subj={testSubj ? `${testSubj}-pages` : undefined}
          />
        </Group>
      )}
    </Box>
  )
}

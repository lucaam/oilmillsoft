import { useId } from 'react'
import { Flex, Group, NativeSelect, Pagination, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
const AUTO = 'auto'

// Pages of a list and the rows per page; with `fittedSize`, "auto" too: the rows that fit the window.
// The page buttons are `data-table-page-<n>`, `-previous` and `-next`, or `<testSubj>-…`.
export default function Pager({ pageIndex, pageCount, pageSize, sizes, fittedSize, onPage, onPageSize, testSubj }) {
  const { t } = useTranslation()
  const subj = (part) => (testSubj ? `${testSubj}-${part}` : `data-table-page-${part}`)
  const selectId = useId()
  return (
    <Flex component="nav" justify="space-between" align="center" gap="sm" wrap="wrap" aria-label={t('table.pagination')} data-test-subj="data-table-pagination">
      <Group gap="xs" wrap="nowrap">
        <Text component="label" htmlFor={selectId} size="sm" c="dimmed">{t('table.rows_per_page')}</Text>
        <NativeSelect
          id={selectId}
          value={pageSize ? String(pageSize) : AUTO}
          onChange={(event) => onPageSize(event.currentTarget.value === AUTO ? null : Number(event.currentTarget.value))}
          data={[
            ...(fittedSize ? [{ value: AUTO, label: t('table.page_size_auto', { rows: fittedSize }) }] : []),
            ...sizes.map((size) => ({ value: String(size), label: String(size) })),
          ]}
          data-test-subj="data-table-page-size"
        />
      </Group>
      <Pagination
        total={pageCount}
        value={pageIndex + 1}
        onChange={(page) => onPage(page - 1)}
        getItemProps={(page) => ({ 'aria-label': t('table.page', { page }), 'data-test-subj': subj(page) })}
        getControlProps={(control) => ({
          'aria-label': t(control === 'next' ? 'table.next_page' : 'table.previous_page'),
          'data-test-subj': subj(control),
        })}
      />
    </Flex>
  )
}

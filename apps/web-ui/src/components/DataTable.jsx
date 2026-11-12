import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiButton, EuiInMemoryTable, EuiSkeletonText, EuiSpacer, useEuiTheme } from '@elastic/eui'

const PAGE_SIZES = [25, 50, 100]

// Placeholder rows that keep the real table columns while data is loading.
export function skeletonTable(columns, rows = 8, itemId = 'id') {
  return {
    items: Array.from({ length: rows }, (_, index) => ({ [itemId]: `skeleton-${index}` })),
    columns: columns.map(({ actions, render, field, sortable, dataType, truncateText, ...column }) => ({
      ...column,
      render: () => <EuiSkeletonText lines={1} size="s" />,
    })),
  }
}

// App-wide EuiInMemoryTable defaults: search, sorting, selection with bulk actions, pagination.
export default function DataTable({
  items,
  columns,
  actions,
  bulkActions = [],
  selectable = true,
  itemId = 'id',
  rowHeader,
  caption,
  searchPlaceholder,
  searchable = true,
  filters,
  initialSort,
  noItemsMessage,
  toolbar,
  loading = false,
  skeletonRows = 8,
  onTableChange,
  stickyHeader = true,
  ...rest
}) {
  const { t } = useTranslation()
  const { euiTheme } = useEuiTheme()
  const searchText = searchPlaceholder ?? t('common.search')
  const [selectedIds, setSelectedIds] = useState([])
  // Controlled pagination: EuiInMemoryTable resets to page 1 whenever `items` changes
  // identity (every poll), unless the current page index is passed back in.
  const [pageIndex, setPageIndex] = useState(0)
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0])
  const lastPageIndex = Math.max(0, Math.ceil(items.length / pageSize) - 1)
  const safePageIndex = Math.min(pageIndex, lastPageIndex)
  const selectedItems = items.filter((item) => selectedIds.includes(item[itemId]))
  const clearSelection = () => setSelectedIds([])

  const allColumns = actions?.length ? [...columns, { name: t('common.actions'), width: '7rem', actions }] : columns

  if (loading && items.length === 0) {
    const skeleton = skeletonTable(allColumns, skeletonRows, itemId)
    return (
      <>
        {toolbar && (<>{toolbar}<EuiSpacer size="s" /></>)}
        <EuiInMemoryTable
          items={skeleton.items}
          columns={skeleton.columns}
          itemId={itemId}
          tableCaption={caption}
          responsiveBreakpoint={false}
          scrollableInline
          search={searchable ? { box: { placeholder: searchText, disabled: true } } : undefined}
          loading
        />
      </>
    )
  }

  const bulkButtons = selectedItems.length > 0 && bulkActions.length > 0
    ? bulkActions.map((bulk) => (
      <EuiButton key={bulk.name} color={bulk.color || 'primary'} iconType={bulk.icon} data-test-subj={bulk['data-test-subj'] || 'data-table-bulk-action'} onClick={() => bulk.onClick(selectedItems, clearSelection)}>
        {bulk.name} ({selectedItems.length})
      </EuiButton>
    ))
    : undefined

  // Fixed header (lost in the EUI migration with TableShell): the table scrolls inside a box
  // as tall as the window, and its header rows stick to the top of that box.
  const stickyBox = {
    maxHeight: 'calc(100vh - 220px)',
    overflow: 'auto',
    '& thead th, & thead td': { position: 'sticky', top: 0, zIndex: 1, background: euiTheme.colors.backgroundBasePlain },
  }

  return (
    <>
      {toolbar && (<>{toolbar}<EuiSpacer size="s" /></>)}
      <div css={stickyHeader ? stickyBox : undefined} data-test-subj="data-table-scroll">
      <EuiInMemoryTable
        items={items}
        columns={allColumns}
        itemId={itemId}
        rowHeader={rowHeader}
        tableCaption={caption}
        responsiveBreakpoint={false}
        scrollableInline={!stickyHeader}
        search={searchable ? {
          box: { incremental: true, placeholder: searchText },
          filters,
          toolsLeft: bulkButtons,
          onChange: () => { setPageIndex(0); return true },
        } : undefined}
        sorting={{ enableAllColumns: true, sort: initialSort }}
        pagination={{ pageIndex: safePageIndex, pageSize, pageSizeOptions: PAGE_SIZES }}
        onTableChange={(criteria) => {
          if (criteria?.page) {
            setPageIndex(criteria.page.index)
            setPageSize(criteria.page.size)
          }
          onTableChange?.(criteria)
        }}
        selection={selectable ? { selected: selectedItems, onSelectionChange: (selection) => setSelectedIds(selection.map((item) => item[itemId])) } : undefined}
        childrenBetween={!searchable && bulkButtons ? <>{bulkButtons}<EuiSpacer size="s" /></> : undefined}
        noItemsMessage={noItemsMessage ?? t('common.no_items')}
        loading={loading}
        {...rest}
      />
      </div>
    </>
  )
}

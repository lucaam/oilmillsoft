import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiButton, EuiButtonEmpty, EuiInMemoryTable, EuiPopover, EuiSelectable, EuiSkeletonText, EuiSpacer, useEuiTheme } from '@elastic/eui'

const PAGE_SIZES = [25, 50, 100, 150]
const ROW_HEIGHT_PX = 45
const CHROME_PX = 320 // header, toolbar and pagination around the table

// Rows that fit the window without scrolling: the default page size ("auto").
export const autoPageSize = (height = typeof window === 'undefined' ? 900 : window.innerHeight) => (
  Math.max(10, Math.floor((height - CHROME_PX) / ROW_HEIGHT_PX))
)

// Stable id of a column for the chooser and the saved preferences.
export const columnKey = (column) => column.id || column.field || (typeof column.name === 'string' ? column.name : null)

// Free text of the search bar, without the filter clauses (status_key:validated, ...): what
// a page can send to the server's ?search=.
export function freeText(query, queryText = '') {
  try {
    const terms = query?.ast?.getTermClauses?.()
    // excluded words (-foo) are not something to look for on the server
    if (Array.isArray(terms)) return terms.filter((clause) => clause.match !== 'must_not').map((clause) => clause.value).join(' ')
  } catch {
    // not a parsed query: fall back to the raw text
  }
  return queryText
}

// Table preferences are a display choice (no personal data): kept per table on this device.
const storageKey = (tableId) => `oilmill-table:${tableId}`
function readPreferences(tableId) {
  if (!tableId) return {}
  try {
    return JSON.parse(window.localStorage.getItem(storageKey(tableId)) || '{}') || {}
  } catch {
    return {}
  }
}
function writePreferences(tableId, preferences) {
  if (!tableId) return
  try {
    window.localStorage.setItem(storageKey(tableId), JSON.stringify(preferences))
  } catch {
    // not remembered, still applied
  }
}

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

// App-wide EuiInMemoryTable defaults: search, sorting, selection with bulk actions,
// pagination (page size fitted to the window, or 25/50/100/150) and, with a `tableId`,
// a column chooser whose choice is remembered on this device.
// Columns: `hideable: false` keeps one always visible, `defaultHidden: true` starts it hidden.
// `searchQuery` sets the search from outside (e.g. "show me this customer"); `onSearchChange`
// lets a page search the server too when it shows only part of the records.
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
  searchQuery,
  onSearchChange,
  filters,
  initialSort,
  noItemsMessage,
  toolbar,
  loading = false,
  skeletonRows = 8,
  onTableChange,
  stickyHeader = true,
  tableId,
  ...rest
}) {
  const { t } = useTranslation()
  const { euiTheme } = useEuiTheme()
  const searchText = searchPlaceholder ?? t('common.search')
  const [preferences, setPreferences] = useState(() => readPreferences(tableId))
  const [selectedIds, setSelectedIds] = useState([])
  const [columnsOpen, setColumnsOpen] = useState(false)
  // The search box stays EUI's own (uncontrolled): fed back as a controlled query, text that is
  // not valid query syntax (an apostrophe, a comma: D'Amico, "Rossi, Mario") threw while
  // parsing and took the whole app down. A search set from outside remounts the table with it.
  const [searchKey, setSearchKey] = useState(0)
  useEffect(() => {
    if (searchQuery !== undefined) setSearchKey((key) => key + 1)
  }, [searchQuery])
  // Controlled pagination: EuiInMemoryTable resets to page 1 whenever `items` changes
  // identity (every poll), unless the current page index is passed back in.
  const [pageIndex, setPageIndex] = useState(0)
  const [fittedSize] = useState(() => autoPageSize())
  const pageSize = preferences.pageSize || fittedSize
  const pageSizeOptions = [...new Set([fittedSize, ...PAGE_SIZES])].sort((a, b) => a - b)
  const lastPageIndex = Math.max(0, Math.ceil(items.length / pageSize) - 1)
  const safePageIndex = Math.min(pageIndex, lastPageIndex)
  const selectedItems = items.filter((item) => selectedIds.includes(item[itemId]))
  const clearSelection = () => setSelectedIds([])

  const updatePreferences = (change) => {
    setPreferences((previous) => {
      const next = { ...previous, ...change }
      writePreferences(tableId, next)
      return next
    })
  }

  // columns hidden by choice, plus the ones hidden by default that this device has not seen
  // yet (a column added later starts hidden for everybody, saved choice or not)
  const seenColumns = preferences.seenColumns ?? []
  const hiddenColumns = [
    ...(preferences.hiddenColumns ?? []),
    ...columns.filter((column) => column.defaultHidden && !seenColumns.includes(columnKey(column))).map(columnKey).filter(Boolean),
  ]
  const choosable = tableId ? columns.filter((column) => column.hideable !== false && columnKey(column)) : []
  const visibleColumns = columns
    .filter((column) => !hiddenColumns.includes(columnKey(column)) || column.hideable === false)
    .map(({ defaultHidden, hideable, id, ...column }) => column) // eslint-disable-line no-unused-vars
  const allColumns = actions?.length ? [...visibleColumns, { name: t('common.actions'), width: '7rem', actions }] : visibleColumns

  const columnChooser = choosable.length > 1 ? (
    <EuiPopover
      key="columns"
      isOpen={columnsOpen}
      closePopover={() => setColumnsOpen(false)}
      panelPaddingSize="none"
      anchorPosition="downRight"
      button={(
        <EuiButtonEmpty size="s" iconType="tableDensityNormal" onClick={() => setColumnsOpen((open) => !open)} data-test-subj="data-table-columns">
          {t('table.columns')}
        </EuiButtonEmpty>
      )}
    >
      <EuiSelectable
        aria-label={t('table.choose_columns')}
        data-test-subj="data-table-columns-list"
        options={choosable.map((column) => ({
          key: columnKey(column),
          label: typeof column.name === 'string' ? column.name : columnKey(column),
          checked: hiddenColumns.includes(columnKey(column)) ? undefined : 'on',
          'data-test-subj': `data-table-column-${columnKey(column)}`,
        }))}
        onChange={(options) => updatePreferences({
          hiddenColumns: options.filter((option) => option.checked !== 'on').map((option) => option.key),
          seenColumns: options.map((option) => option.key),
        })}
        listProps={{ bordered: false, isVirtualized: false }}
      >
        {(list) => list}
      </EuiSelectable>
    </EuiPopover>
  ) : null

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
    // rows scrolled into view (keyboard, a highlighted search result) stop below the sticky
    // header instead of under it
    scrollPaddingTop: '3rem',
    // many columns: the table grows wider than the box and scrolls sideways inside it, each
    // column at its natural width (a fixed 100% layout squeezed them until they overlapped)
    '& table': { width: 'max-content', minWidth: '100%' },
    '& thead th, & thead td': { position: 'sticky', top: 0, zIndex: 1, background: euiTheme.colors.backgroundBasePlain },
  }

  return (
    <>
      {toolbar && (<>{toolbar}<EuiSpacer size="s" /></>)}
      {!searchable && columnChooser && (<>{columnChooser}<EuiSpacer size="s" /></>)}
      <div css={stickyHeader ? stickyBox : undefined} data-test-subj="data-table-scroll">
      <EuiInMemoryTable
        key={searchKey}
        items={items}
        columns={allColumns}
        itemId={itemId}
        rowHeader={rowHeader}
        tableCaption={caption}
        responsiveBreakpoint={false}
        scrollableInline={!stickyHeader}
        tableLayout="auto"
        search={searchable ? {
          box: { incremental: true, placeholder: searchText, 'data-test-subj': 'data-table-search' },
          defaultQuery: searchQuery ?? '',
          filters,
          toolsLeft: bulkButtons,
          toolsRight: columnChooser || undefined,
          onChange: ({ query: parsed, queryText, error }) => {
            setPageIndex(0)
            // half-typed syntax (an open quote): EUI shows the box as invalid, nothing is sent
            if (!error) onSearchChange?.(freeText(parsed, queryText))
            return true
          },
        } : undefined}
        sorting={{ enableAllColumns: true, sort: initialSort }}
        pagination={{ pageIndex: safePageIndex, pageSize, pageSizeOptions }}
        onTableChange={(criteria) => {
          if (criteria?.page) {
            setPageIndex(criteria.page.index)
            if (criteria.page.size !== pageSize) updatePreferences({ pageSize: criteria.page.size })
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

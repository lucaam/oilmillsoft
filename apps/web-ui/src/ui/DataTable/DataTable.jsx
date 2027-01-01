import { isValidElement, useCallback, useEffect, useEffectEvent, useId, useMemo, useRef, useState } from 'react'
import { useInRouterContext, useLocation, useNavigate } from 'react-router-dom'
import { Box, Button, Collapse, Group, Progress, Stack } from '@mantine/core'
import { IconAdjustmentsHorizontal, IconSearchOff } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import useLayoutMode from '../../hooks/useLayoutMode'
import EmptyState from '../EmptyState'
import ErrorAlert from '../ErrorAlert'
import CardList from './CardList'
import { PAGE_SIZES, autoPageSize, columnKey, hiddenColumnKeys, readPreferences, savedPageSize, sortAccessor, sortColumnFor, sortRows, writePreferences } from './columns'
import Pager from './Pager'
import {
  activeFilterFields,
  chipMatches,
  clearFilter,
  filterMatches,
  haystackOf,
  isQueryEmpty,
  parseClause,
  parseWords,
  querySignature,
  textMatches,
  toggleChip,
  toggleFilterValue,
} from './query'
import Summary from './Summary'
import TableView from './TableView'
import { ColumnChooser, FilterButton, QuickFilters, SearchBox } from './Toolbar'
import { readUrlState, sameSort, urlSignature, writeUrlState } from './urlState'

const QUERY_DEBOUNCE_MS = 300 // onQueryChange (server and external searches)
const URL_DEBOUNCE_MS = 300 // the list state into the address
const HIGHLIGHT_MS = 6000 // how long the row a page points at stays marked
const NONE = Object.freeze([])

const queryFrom = (state, text, withText) => ({
  text: withText && state?.text !== undefined ? state.text : (text ?? ''),
  chips: state?.chips ?? [],
  filters: state?.filters ?? {},
})

function DataTableView({
  items: givenItems,
  columns,
  itemId = 'id',
  tableId,
  quickFilters = NONE,
  quickFiltersMulti = false,
  filters: filterDefs = NONE,
  searchable = true,
  searchPlaceholder,
  searchProps,
  searchQuery,
  searchMode = 'local',
  searchFields,
  onQueryChange,
  onSearchChange,
  initialSort,
  primaryAction,
  actions,
  cardAction,
  bulkActions = NONE,
  selectable,
  selection: chosen,
  toolbar,
  loading = false,
  skeletonRows = 8,
  error,
  onRetry,
  stale,
  noItemsMessage,
  caption,
  rowHeader,
  stickyHeader = true,
  cards: cardsChoice,
  rowProps,
  itemIdToExpandedRowMap,
  onTableChange,
  pagination,
  sort: sortProp,
  onSortChange,
  url,
  highlightId,
  onHighlightEnd,
  'data-test-subj': testSubj = 'data-table',
}) {
  const { t } = useTranslation()
  const layout = useLayoutMode()
  const cards = typeof cardsChoice === 'boolean' ? cardsChoice : layout.cards
  const { touch } = layout
  const phone = layout.layout === 'phone'
  const [filtersOpen, setFiltersOpen] = useState(false)
  const filtersId = useId()
  const items = givenItems ?? NONE
  const idOf = useCallback((row) => (typeof itemId === 'function' ? itemId(row) : row?.[itemId]), [itemId])
  const urlText = Boolean(url?.withText)
  // `pagination`: the server pages, `items` are one page. Filtering, sorting or slicing them
  // here would hide rows of the other pages, so the rows are shown as they come.
  const serverPages = Boolean(pagination)
  // `onSortChange`: the page sorts (the server's ordering); the headers only ask for it
  const serverSort = typeof onSortChange === 'function'
  const rowSearchMode = serverPages && searchMode === 'local' ? 'server' : searchMode
  const external = useRef({})
  external.current = { pagination, onSortChange }

  // --- what the user chose: text, chips and filters; the sort and the page ---
  const defaults = useRef(null)
  if (defaults.current === null) defaults.current = { text: searchQuery ?? '', sort: initialSort ?? (serverSort ? sortProp : null) ?? null }
  const [query, setQuery] = useState(() => queryFrom(url?.state, defaults.current.text, urlText))
  const [sort, setSort] = useState(() => (url?.state.sort !== undefined ? url.state.sort : defaults.current.sort))
  // the page is kept across new `items` arrays (polling): only a new query or sort resets it
  const [pageIndex, setPageIndex] = useState(() => url?.state.page ?? 0)
  const [preferences, setPreferences] = useState(() => readPreferences(tableId))
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [fittedSize] = useState(() => autoPageSize())
  // the row a page points at: whether the list went to its page and whether its time is over
  const highlightKey = highlightId === null || highlightId === undefined ? null : String(highlightId)
  const [highlight, setHighlight] = useState({ key: null, paged: false, over: false })
  let pointed = highlight
  if (pointed.key !== highlightKey) {
    pointed = { key: highlightKey, paged: false, over: false }
    setHighlight(pointed)
  }

  const changeQuery = useCallback((update) => {
    setQuery((previous) => (typeof update === 'function' ? update(previous) : update))
    setPageIndex(0)
    const paging = external.current.pagination
    if (paging && paging.pageIndex !== 0) paging.onChange?.({ pageIndex: 0, pageSize: paging.pageSize })
  }, [])

  // a search set from outside after the first render ("show me this customer"): it replaces
  // the chips and filters too, or they could hide the row asked for
  const lastSearchQuery = useRef(searchQuery)
  useEffect(() => {
    if (searchQuery === lastSearchQuery.current) return
    lastSearchQuery.current = searchQuery
    if (searchQuery !== undefined) changeQuery({ text: searchQuery, chips: [], filters: {} })
  }, [searchQuery, changeQuery])

  // --- the rows ---
  const chipsKey = JSON.stringify(quickFilters.map((chip) => [chip.id, chip.clause ?? null]))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const parsedChips = useMemo(() => quickFilters.map((chip) => ({ id: chip.id, parsed: parseClause(chip.clause) })), [chipsKey])
  const activeChips = parsedChips.filter((chip) => chip.parsed.type !== 'all' && query.chips.includes(chip.id))
  const activeChipsKey = activeChips.map((chip) => chip.id).join(',')
  // an old link may name chips or filters this list does not have: only its own ones apply
  const declaredKey = filterDefs.map((filter) => filter?.field).filter(Boolean).join('|')
  const applied = useMemo(() => {
    const declared = declaredKey.split('|')
    return {
      text: query.text,
      chips: activeChipsKey ? activeChipsKey.split(',') : [],
      filters: Object.fromEntries(activeFilterFields(query.filters).filter((field) => declared.includes(field)).map((field) => [field, query.filters[field]])),
    }
  }, [query.text, query.filters, activeChipsKey, declaredKey])
  const multiOf = (field) => filterDefs.find((filter) => filter?.field === field)?.multiSelect
  const filterModesKey = filterDefs.map((filter) => `${filter?.field}:${filter?.multiSelect}`).join('|')
  const columnFieldsKey = columns.map((column) => (typeof column.field === 'string' ? column.field : '')).join('|')
  const searchFieldsKey = Array.isArray(searchFields) ? searchFields.join('|') : null
  const words = useMemo(() => parseWords(rowSearchMode === 'local' ? query.text : ''), [query.text, rowSearchMode])

  const matching = useMemo(() => {
    let rows = items
    if (serverPages) return rows
    if (activeChips.length) rows = rows.filter((row) => activeChips.every((chip) => chipMatches(chip.parsed, row)))
    for (const field of activeFilterFields(applied.filters)) {
      rows = rows.filter((row) => filterMatches(row, field, applied.filters[field], multiOf(field)))
    }
    if (words.include.length || words.exclude.length) {
      const fields = searchFieldsKey === null ? null : searchFieldsKey.split('|')
      const columnFields = columnFieldsKey.split('|').filter(Boolean)
      rows = rows.filter((row) => textMatches(haystackOf(row, fields, columnFields), words))
    }
    return rows
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, serverPages, activeChipsKey, applied.filters, filterModesKey, words, searchFieldsKey, columnFieldsKey])

  const currentSort = serverSort ? (sortProp ?? null) : sort
  const sortsLocally = !serverPages && !serverSort
  const sortColumn = sortColumnFor(columns, currentSort)
  const sorted = useMemo(() => (
    sortsLocally ? sortRows(matching, sortColumn, currentSort?.direction) : matching
  ), [sortsLocally, matching, sortColumn, currentSort?.direction])
  // a server sorts only on what it knows: there a column sorts when it says `sortable`
  const canSort = (column) => {
    if (serverSort) return Boolean(column.sortable) && Boolean(columnKey(column))
    return sortsLocally && sortAccessor(column) !== null
  }

  const initialLoading = loading && items.length === 0
  const errorOnly = Boolean(error) && items.length === 0
  // no rows yet: the page and the address wait for them (a link to page 3 stays on page 3)
  const waiting = initialLoading || errorOnly
  const pageSize = serverPages ? pagination.pageSize : (savedPageSize(preferences) ?? fittedSize)
  const currentPage = serverPages ? (pagination.pageIndex ?? 0) : pageIndex
  const rowCount = serverPages ? (pagination.total ?? 0) : sorted.length
  const pageCount = Math.max(1, Math.ceil(rowCount / pageSize))
  const safePage = Math.min(currentPage, pageCount - 1)
  // once, while marked, the page of the row: the user can still page away (a server-paged list: its page only)
  if (pointed.key !== null && !pointed.paged && !pointed.over && !serverPages) {
    const index = sorted.findIndex((row) => String(idOf(row)) === pointed.key)
    if (index >= 0) {
      setHighlight({ ...pointed, paged: true })
      setPageIndex(Math.floor(index / pageSize))
    }
  }
  const pageRows = serverPages ? items : sorted.slice(safePage * pageSize, (safePage + 1) * pageSize)
  const goToPage = useCallback((index, size) => {
    const paging = external.current.pagination
    if (!paging) {
      setPageIndex(index)
      return
    }
    const nextSize = size ?? paging.pageSize
    if (index !== paging.pageIndex || nextSize !== paging.pageSize) paging.onChange?.({ pageIndex: index, pageSize: nextSize })
  }, [])
  const markedKey = pointed.key !== null && !pointed.over ? pointed.key : null
  const markedRow = useRef(null)
  const markedOnPage = markedKey !== null && pageRows.some((row) => String(idOf(row)) === markedKey)
  useEffect(() => {
    if (markedOnPage) markedRow.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
  }, [markedOnPage, markedKey, safePage])
  const endHighlight = useEffectEvent(() => onHighlightEnd?.(highlightId))
  useEffect(() => {
    if (highlightKey === null) return undefined
    const timer = window.setTimeout(() => {
      setHighlight((previous) => (previous.key === highlightKey ? { ...previous, over: true } : previous))
      endHighlight()
    }, HIGHLIGHT_MS)
    return () => window.clearTimeout(timer)
  }, [highlightKey])
  // rows went away (a delete, a poll): back to the last page there is, once the rows are in
  useEffect(() => {
    if (!waiting && !(serverPages && loading) && currentPage !== safePage) goToPage(safePage)
  }, [waiting, serverPages, loading, currentPage, safePage, goToPage])
  // a server-paged list starts from the address and from the rows per page saved on this device
  useEffect(() => {
    const { pagination: paging, onSortChange: sortChange } = external.current
    if (sortChange && url?.state.sort !== undefined && !sameSort(url.state.sort, sortProp)) sortChange(url.state.sort)
    if (paging) goToPage(url?.state.page ?? paging.pageIndex ?? 0, savedPageSize(preferences) ?? paging.pageSize)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // --- selection: the page's (`selection`), or the table's for its bulk actions, of the rows the filters show ---
  const selectionEnabled = Boolean(chosen) || ((selectable ?? true) && bulkActions.length > 0)
  const chosenIds = chosen ? chosen.selected : selectedIds
  const selectedItems = useMemo(() => (
    !chosen && selectionEnabled && selectedIds.size ? sorted.filter((row) => selectedIds.has(idOf(row))) : NONE
  ), [chosen, selectionEnabled, sorted, selectedIds, idOf])
  const clearSelection = useCallback(() => setSelectedIds(new Set()), [])
  const changeSelection = (change) => (chosen ? chosen.onChange(change(chosen.selected)) : setSelectedIds(change))
  const selection = selectionEnabled ? {
    selected: chosenIds,
    canSelect: chosen?.isSelectable ?? null,
    notSelectableLabel: chosen?.notSelectableLabel ?? null,
    onToggle: (id) => changeSelection((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    }),
    onTogglePage: (ids) => changeSelection((previous) => {
      const next = new Set(previous)
      const all = ids.every((id) => next.has(id))
      ids.forEach((id) => (all ? next.delete(id) : next.add(id)))
      return next
    }),
  } : null

  // --- the page is told about the query ---
  const callbacks = useRef({})
  callbacks.current = { onQueryChange, onSearchChange }
  const latestQuery = useRef(applied)
  latestQuery.current = applied
  const notified = useRef(null)
  const queryTimer = useRef(null)
  const signature = querySignature(applied)
  useEffect(() => {
    const current = latestQuery.current
    const previous = notified.current
    if (previous?.signature === signature) return
    notified.current = { signature, text: current.text }
    const describe = () => ({ text: current.text, chips: [...current.chips], filters: { ...current.filters } })
    if (!previous) {
      if (isQueryEmpty(current)) return
      if (current.text) callbacks.current.onSearchChange?.(current.text)
      callbacks.current.onQueryChange?.(describe())
      return
    }
    if (previous.text !== current.text) callbacks.current.onSearchChange?.(current.text)
    window.clearTimeout(queryTimer.current)
    queryTimer.current = window.setTimeout(() => callbacks.current.onQueryChange?.(describe()), QUERY_DEBOUNCE_MS)
  }, [signature])
  useEffect(() => () => window.clearTimeout(queryTimer.current), [])

  // --- the address (urlState) ---
  const syncedSignature = useRef(url?.signature)
  // the address changed for this list without the list writing it (back/forward, a link)
  useEffect(() => {
    if (!url || url.signature === syncedSignature.current) return
    syncedSignature.current = url.signature
    setQuery(queryFrom(url.state, defaults.current.text, urlText))
    const nextSort = url.state.sort !== undefined ? url.state.sort : defaults.current.sort
    const sortChange = external.current.onSortChange
    if (!sortChange) setSort(nextSort)
    else if (!sameSort(nextSort, sortProp)) sortChange(nextSort)
    goToPage(url.state.page ?? 0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url?.signature])
  // the list's state into the address, once there are rows to page through
  const writeUrl = url?.write
  const readSearch = url?.read
  useEffect(() => {
    if (!writeUrl || waiting) return undefined
    const timer = window.setTimeout(() => {
      const search = readSearch()
      const next = writeUrlState(search, tableId, { ...query, sort: currentSort, page: serverPages ? currentPage : safePage }, { defaults: defaults.current, withText: urlText })
      const nextSignature = urlSignature(next, tableId)
      // nothing of this list changed: the page's own parameters are not even re-encoded
      if (nextSignature === urlSignature(search, tableId)) return
      syncedSignature.current = nextSignature
      writeUrl(next)
    }, URL_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [writeUrl, readSearch, waiting, query, currentSort, serverPages, currentPage, safePage, tableId, urlText])

  // --- columns ---
  const updatePreferences = (change) => setPreferences((previous) => {
    const next = { ...previous, ...(typeof change === 'function' ? change(previous) : change) }
    writePreferences(tableId, next)
    return next
  })
  const hidden = hiddenColumnKeys(columns, preferences)
  const choosable = tableId ? columns.filter((column) => column.hideable !== false && !column.isExpander && columnKey(column)) : []
  const choosableKeys = choosable.map(columnKey)
  const toggleColumn = (key) => updatePreferences((previous) => {
    const next = hiddenColumnKeys(columns, previous)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return { hiddenColumns: choosableKeys.filter((candidate) => next.has(candidate)), seenColumns: choosableKeys }
  })
  const visibleColumns = columns.filter((column) => column.hideable === false || !hidden.has(columnKey(column)))
  const tableColumns = visibleColumns.filter((column) => column.mobileOptions?.only !== true)

  // --- sort and pages ---
  const changeSort = (column) => {
    const key = columnKey(column)
    const same = Boolean(sortColumn) && columnKey(sortColumn) === key
    const next = { field: key, direction: same && currentSort.direction === 'asc' ? 'desc' : 'asc' }
    if (serverSort) onSortChange(next)
    else setSort(next)
    goToPage(0)
    onTableChange?.({ page: { index: 0, size: pageSize }, sort: next })
  }
  const changePage = (index) => {
    goToPage(index)
    onTableChange?.({ page: { index, size: pageSize }, sort: currentSort ?? undefined })
  }
  const changePageSize = (size) => {
    updatePreferences({ pageSize: size ?? undefined })
    goToPage(0, size ?? undefined)
    onTableChange?.({ page: { index: 0, size: size ?? fittedSize }, sort: currentSort ?? undefined })
  }

  // --- toolbar ---
  const chips = quickFilters.map((chip, index) => ({ ...chip, parsed: parsedChips[index]?.parsed ?? parseClause(chip.clause) }))
  const localCounts = useMemo(() => (
    rowSearchMode === 'local'
      ? parsedChips.map((chip) => (chip.parsed.type === 'all' ? items.length : items.filter((row) => chipMatches(chip.parsed, row)).length))
      : NONE
  ), [parsedChips, items, rowSearchMode])
  const chipActive = (chip) => (chip.parsed.type === 'all' ? activeChips.length === 0 : query.chips.includes(chip.id))
  const chipCount = (chip) => (chip.count === undefined ? localCounts[chips.indexOf(chip)] : chip.count)
  const selectionFilters = filterDefs.filter((filter) => filter?.field && (filter.type ?? 'field_value_selection') === 'field_value_selection')
  const placeholder = searchProps?.placeholder ?? searchPlaceholder ?? t('common.search')
  // the hidden columns hide in the cards too: the chooser stays wherever the list is
  const columnChooser = choosable.length > 1 ? (
    <ColumnChooser
      columns={choosable.map((column) => ({ key: columnKey(column), label: typeof column.name === 'string' ? column.name : columnKey(column) }))}
      hidden={hidden}
      onToggle={toggleColumn}
    />
  ) : null
  const hasToolbar = chips.length > 0 || searchable || selectionFilters.length > 0 || Boolean(columnChooser)
  const search = searchable ? (
    <SearchBox
      value={query.text}
      onChange={(text) => changeQuery((previous) => ({ ...previous, text }))}
      placeholder={placeholder}
      ariaLabel={searchProps?.['aria-label'] ?? placeholder}
      testSubj={searchProps?.['data-test-subj'] ?? 'data-table-search'}
    />
  ) : <Box flex={1} />
  const quickFilterChips = chips.length > 0 ? (
    <QuickFilters
      chips={chips}
      isActive={chipActive}
      countOf={chipCount}
      onToggle={(id) => changeQuery((previous) => toggleChip(previous, chips, id, quickFiltersMulti))}
    />
  ) : null
  const filterButtons = selectionFilters.map((filter) => (
    <FilterButton
      key={filter.field}
      filter={filter}
      values={query.filters[filter.field] ?? NONE}
      onToggle={(value) => changeQuery((previous) => toggleFilterValue(previous, chips, filter, value))}
    />
  ))
  const chosenFilters = activeChips.length + selectionFilters.reduce((count, filter) => count + (query.filters[filter.field]?.length ?? 0), 0)
  let toolbarRow = null
  if (phone && (chips.length > 0 || selectionFilters.length > 0 || Boolean(columnChooser))) {
    // on a phone the chips, the filters and the columns wait behind «Filtri (n)», which counts the
    // chosen chips and filter values: the first row stays in view
    toolbarRow = (
      <Stack gap="xs" data-test-subj="data-table-toolbar">
        <Group gap="xs" wrap="nowrap" align="center">
          {search}
          <Button
            variant={chosenFilters ? 'light' : 'default'}
            leftSection={<IconAdjustmentsHorizontal size={16} />}
            aria-expanded={filtersOpen}
            aria-controls={filtersId}
            onClick={() => setFiltersOpen((open) => !open)}
            data-test-subj="data-table-filters-toggle"
          >
            {t('table.filters_toggle', { count: chosenFilters })}
          </Button>
        </Group>
        <Collapse expanded={filtersOpen}>
          <Group id={filtersId} gap="xs" wrap="wrap" align="center" data-test-subj="data-table-filters">
            {quickFilterChips}
            {filterButtons}
            {columnChooser}
          </Group>
        </Collapse>
      </Stack>
    )
  } else if (hasToolbar) {
    toolbarRow = (
      <Group gap="xs" wrap="wrap" align="center" data-test-subj="data-table-toolbar">
        {quickFilterChips}
        {search}
        {filterButtons}
        {columnChooser}
      </Group>
    )
  }

  // --- summary ---
  const filtered = !isQueryEmpty(applied)
  const reset = () => changeQuery({ text: '', chips: [], filters: {} })
  const showCount = (searchable || chips.length > 0 || filterDefs.length > 0) && !waiting
  const pills = showCount ? [
    ...activeChips.map((chip) => {
      const label = quickFilters.find((candidate) => candidate.id === chip.id)?.label ?? chip.id
      return {
        key: `chip-${chip.id}`,
        label,
        text: typeof label === 'string' ? label : chip.id,
        testSubj: `data-table-clause-${chip.id}`,
        onRemove: () => changeQuery((previous) => ({ ...previous, chips: previous.chips.filter((id) => id !== chip.id) })),
      }
    }),
    ...activeFilterFields(applied.filters).map((field) => {
      const filter = filterDefs.find((candidate) => candidate?.field === field)
      const names = applied.filters[field].map((value) => {
        const name = filter.options?.find?.((candidate) => String(candidate.value) === value)?.name
        return typeof name === 'string' ? name : value
      }).join(', ')
      const title = typeof filter.name === 'string' ? filter.name : null
      return {
        key: `filter-${field}`,
        label: title ? `${title}: ${names}` : <>{filter.name}: {names}</>,
        text: title ? `${title}: ${names}` : names,
        testSubj: `data-table-clause-${field}`,
        onRemove: () => changeQuery((previous) => clearFilter(previous, field)),
      }
    }),
  ] : NONE
  const showSummary = showCount || stale || selectedItems.length > 0
  const summary = showSummary ? (
    <Summary
      count={showCount ? (serverPages ? { filtered: false, total: rowCount } : { filtered, shown: sorted.length, total: items.length }) : null}
      pills={pills}
      onReset={showCount && filtered ? reset : null}
      stale={stale}
      bulkActions={bulkActions}
      selected={selectedItems}
      clearSelection={clearSelection}
      touch={touch}
    />
  ) : null

  // --- the rows, or why there are none ---
  let errorAlert = null
  if (error) {
    const fallback = t('table.load_error')
    const node = isValidElement(error)
    errorAlert = (
      <ErrorAlert error={error === true || node ? fallback : error} fallback={fallback} onRetry={onRetry} retryTestSubj="data-table-retry" data-test-subj="data-table-error">
        {node && error}
      </ErrorAlert>
    )
  }

  const view = {
    columns: cards ? visibleColumns : tableColumns,
    idOf,
    rowHeader,
    caption,
    selection,
    primaryAction,
    actions,
    cardAction: cards ? cardAction : undefined,
    rowProps,
    expandedRows: itemIdToExpandedRowMap,
    highlightKey: markedKey,
    highlightRef: markedRow,
    touch,
  }
  const Rows = cards ? CardList : TableView
  let body = null
  if (initialLoading) {
    body = <Rows {...view} rows={NONE} skeletonRows={skeletonRows} stickyHeader={false} />
  } else if (!errorOnly && sorted.length === 0) {
    const noResults = filtered && (items.length > 0 || rowSearchMode !== 'local')
    body = noResults ? (
      <EmptyState
        compact
        icon={<IconSearchOff size={28} stroke={1.5} aria-hidden />}
        title={t('table.no_results')}
        action={<Button variant="light" onClick={reset} data-test-subj="data-table-empty-reset">{t('table.reset')}</Button>}
        data-test-subj="data-table-no-results"
      />
    ) : (
      noItemsMessage === undefined || typeof noItemsMessage === 'string'
        ? <EmptyState compact title={noItemsMessage ?? t('common.no_items')} data-test-subj="data-table-empty" />
        : <Box data-test-subj="data-table-empty">{noItemsMessage}</Box>
    )
  } else if (!errorOnly) {
    body = (
      <Rows
        {...view}
        rows={pageRows}
        sort={sortColumn ? { field: columnKey(sortColumn), direction: currentSort.direction } : null}
        canSort={canSort}
        onSort={changeSort}
        stickyHeader={stickyHeader && !cards}
      />
    )
  }

  return (
    <Stack gap="xs" data-test-subj={testSubj}>
      {toolbar}
      {toolbarRow}
      {summary}
      {errorAlert}
      {loading && items.length > 0 && (
        <Progress size={3} value={100} striped animated aria-label={t('table.refreshing')} data-test-subj="data-table-refreshing" />
      )}
      {body}
      {!initialLoading && rowCount > pageSize && (
        <Pager
          pageIndex={safePage}
          pageCount={pageCount}
          pageSize={serverPages ? pageSize : savedPageSize(preferences)}
          sizes={serverPages ? [...new Set([...PAGE_SIZES, pageSize])].sort((a, b) => a - b) : PAGE_SIZES}
          fittedSize={serverPages ? null : fittedSize}
          onPage={changePage}
          onPageSize={changePageSize}
          testSubj={pagination?.testSubj}
        />
      )}
    </Stack>
  )
}

// urlState: the list reads and writes its part of the address through the router, so the
// page's own parameters and navigation stay the router's.
function RoutedDataTable({ urlText, ...props }) {
  const location = useLocation()
  const navigate = useNavigate()
  const { tableId } = props
  const latest = useRef(location)
  latest.current = location
  const signature = urlSignature(location.search, tableId)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const state = useMemo(() => readUrlState(location.search, tableId, { withText: urlText }), [signature, tableId, urlText])
  const read = useCallback(() => latest.current.search, [])
  const write = useCallback((search) => {
    const current = latest.current
    navigate({ pathname: current.pathname, search, hash: current.hash }, { replace: true, state: current.state, preventScrollReset: true })
  }, [navigate])
  const url = useMemo(() => ({ state, signature, read, write, withText: urlText }), [state, signature, read, write, urlText])
  return <DataTableView {...props} url={url} />
}

// The shared list of the app: quick filters (chips), search, filters and columns in one row;
// "n of m" with the active filters as removable pills; sorting, pagination that survives
// polling, selection only with bulk actions; compact cards on a phone; loading, error, empty
// and "no results" states that never look alike. Columns are { field, name, render, align,
// width }, the toggle of an expanded row { name, isExpander: true, render } (its name is read
// out, not shown); actions { name, icon, color, onClick, available, enabled, disabledReason }; onQueryChange
// gets { text, chips, filters }. cardAction { name, onClick(row), data-test-subj }: on the cards,
// a tap or Enter anywhere on a card runs it (the table keeps its own actions).
// A list the server pages: pagination={{ total, pageIndex, pageSize, onChange({ pageIndex,
// pageSize }), testSubj? (the page buttons' prefix, data-table-page) }} with `items` the current
// page, and `sort` with onSortChange(sort) when the server sorts (only the columns with
// `sortable` then sort).
// selection={{ selected (a Set of ids), onChange(Set), isSelectable(row), notSelectableLabel }}:
// the page keeps the chosen rows for actions of its own (no bulkActions); a row isSelectable
// refuses is shown disabled, with the label in a tooltip.
// highlightId: the row a page points at (a notification's). The list goes once to its page, marks
// it (data-highlighted, the selection's background) and scrolls it into view; 6 s later the mark
// ends and onHighlightEnd(highlightId) tells the page. A list the server pages marks it on its page.
// urlState: true (chips, filters, sort and page in the address) or { text: true } (the free
// text too: never on lists with personal data). `data-test-subj` names the root (data-table).
export default function DataTable({ urlState = false, ...props }) {
  const inRouter = useInRouterContext()
  if (urlState && props.tableId && inRouter) return <RoutedDataTable {...props} urlText={urlState?.text === true} />
  return <DataTableView {...props} />
}

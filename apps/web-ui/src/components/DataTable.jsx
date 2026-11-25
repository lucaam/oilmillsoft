import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useInRouterContext, useLocation, useNavigate } from 'react-router-dom'
import {
  Ast,
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiEmptyPrompt,
  EuiFieldSearch,
  EuiFilterButton,
  EuiFilterGroup,
  EuiFlexGroup,
  EuiFlexItem,
  EuiInMemoryTable,
  EuiPopover,
  EuiScreenReaderOnly,
  EuiSearchBarFilters,
  EuiSelectable,
  EuiSkeletonText,
  EuiSpacer,
  EuiText,
  Query,
} from '@elastic/eui'
import useLayoutMode from '../hooks/useLayoutMode'
import { formatTime, toNumber } from '../lib/format'
import { listStateSignature, readListState, writeListState } from '../lib/listState'

const PAGE_SIZES = [25, 50, 100, 150]
const ROW_HEIGHT_PX = 45
const CHROME_PX = 320 // header, toolbar and pagination around the table
const QUERY_DEBOUNCE_MS = 300 // onQueryChange (server and external searches)
const URL_DEBOUNCE_MS = 300 // the list state into the address
const TOUCH_TARGET = { minHeight: 48 }
const SEARCH = { minWidth: '12rem' }
// EUI gives the box and its layout a fixed 40 px height: in touch mode both are 48 px
const TOUCH_SEARCH = { ...SEARCH, '.euiFormControlLayout, .euiFieldSearch': { height: 48 } }
const NO_ITEMS = []
// the sticky header stops below the app's fixed header
const STICKY_OFFSET = { '--euiTableStickyHeaderOffsetTop': 'var(--euiFixedHeadersOffset, 0px)' }
// many columns: each keeps its natural width and the table scrolls sideways in its own box
// (squeezed into the page width they wrapped or overlapped)
const WIDE_TABLE = { ...STICKY_OFFSET, '& table': { width: 'max-content', minWidth: '100%' } }
const IN_MEMORY_QUERY_OFF = { enabled: false } // the DataTable filters, EuiInMemoryTable only sorts and pages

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

const hasOpenQuote = (text) => (text.match(/"/g) || []).length % 2 === 1

// The query of the search box. Text that is not query syntax (D'Amico, "Rossi, Mario") is
// searched as typed: the words that parse keep their meaning (status_key:validated), the others
// are plain words. With `fields` (the table's columns and filters), a field clause on any other
// name is a plain word too: "10:30" is a time, not field "10" equal to 30. Half-typed syntax
// (an open quote) gives null: the rest is still coming.
export function parseSearchText(text = '', fields = null) {
  const value = typeof text === 'string' ? text : String(text ?? '')
  const known = (clause) => clause.type !== 'field' || !fields || fields.has(clause.field)
  try {
    const parsed = Query.parse(value)
    if (parsed.ast.clauses.every(known)) return parsed
  } catch {
    if (hasOpenQuote(value)) return null
  }
  const clauses = []
  // a word is a run of characters and quoted parts: name:"Botte 7" stays one
  for (const token of value.match(/(?:[^\s"]|"[^"]*")+/g) || []) {
    let parsed = null
    try {
      parsed = Query.parse(token).ast.clauses
    } catch {
      // not query syntax: a plain word
    }
    if (parsed && parsed.every(known)) {
      clauses.push(...parsed)
    } else {
      const negated = token.length > 1 && token.startsWith('-')
      const word = (negated ? token.slice(1) : token).replace(/"/g, '')
      if (word) clauses.push(negated ? Ast.Term.mustNot(word) : Ast.Term.must(word))
    }
  }
  return new Query(Ast.create(clauses), undefined, value)
}

// A query from the address or from the page: never null, never throws.
const queryFrom = (text, fields) => parseSearchText(text ?? '', fields) ?? parseSearchText(String(text).replace(/"/g, ''), fields)

// The address keeps the clauses (chips, filters) and the free text only when the table opted in.
const queryForUrl = (text, fields, withText) => {
  const parsed = queryFrom(text, fields)
  return withText ? parsed : withoutTerms(parsed)
}
const textForUrl = (query, withText) => (withText ? query.text : withoutTerms(query).text)

// The field names a clause may filter on: the columns', the filters' and the chips'.
const knownFieldsKey = (columns, filters, quickFilters) => JSON.stringify([...new Set([
  ...columns.map((column) => column.field),
  ...(filters || []).map((filter) => filter.field),
  ...quickFilters.map((chip) => clauseFrom(chip.clause)).filter((clause) => clause?.type === 'field').map((clause) => clause.field),
].filter((field) => typeof field === 'string' && field))].sort())

const sameValue = (a, b) => (Array.isArray(a) || Array.isArray(b) ? JSON.stringify(a) === JSON.stringify(b) : a === b)

export function sameClause(a, b) {
  if (!a || !b || a.type !== b.type || a.match !== b.match) return false
  if (a.type === 'is') return a.flag === b.flag
  if (a.type === 'field') return a.field === b.field && (a.operator ?? 'eq') === (b.operator ?? 'eq') && sameValue(a.value, b.value)
  if (a.type === 'term') return sameValue(a.value, b.value)
  return JSON.stringify(a) === JSON.stringify(b)
}

const clauseFrom = (text) => {
  if (!text) return null
  try {
    return Query.parse(text).ast.clauses[0] ?? null
  } catch {
    return null
  }
}

const queryWith = (query, clauses) => new Query(Ast.create(clauses), query.syntax)
const clauseText = (clause) => new Query(Ast.create([clause])).text
const isFilterClause = (clause) => clause.type !== 'term'

// What the page gets in onQueryChange: the free text for the server, the other clauses
// (chips and filters, as EUI AST clauses), and the query itself.
const describeQuery = (query) => ({ text: freeText(query, query.text), clauses: query.ast.clauses.filter(isFilterClause), query })

// Turning a quick filter on or off. Chips are mutually exclusive unless `multi`; a chip on a
// field replaces the other values of that field (as a single-choice filter does); the chip
// without a clause ("All") turns the others off.
export function toggleQuickFilter(query, quickFilters, id, multi = false) {
  const chips = quickFilters.map((chip) => ({ ...chip, parsed: clauseFrom(chip.clause) }))
  const chip = chips.find((candidate) => candidate.id === id)
  if (!chip) return query
  const chipClauses = chips.map((candidate) => candidate.parsed).filter(Boolean)
  const isChipClause = (clause) => chipClauses.some((candidate) => sameClause(candidate, clause))
  let clauses = query.ast.clauses
  if (!chip.parsed) return queryWith(query, clauses.filter((clause) => !isChipClause(clause)))
  if (clauses.some((clause) => sameClause(clause, chip.parsed))) {
    return queryWith(query, clauses.filter((clause) => !sameClause(clause, chip.parsed)))
  }
  if (!multi) clauses = clauses.filter((clause) => !isChipClause(clause))
  if (chip.parsed.type === 'field') {
    clauses = clauses.filter((clause) => clause.type !== 'field' || clause.field !== chip.parsed.field || Array.isArray(clause.value))
  }
  return queryWith(query, [...clauses, chip.parsed])
}

// Server and external searches: the text goes to the page, the clauses still filter here.
const withoutTerms = (query) => queryWith(query, query.ast.clauses.filter(isFilterClause))

// Chips and selection filters choose among fixed values, so on their fields a value matches
// exactly: EUI's field match on text is "contains", and status_key:validated also matched
// "unvalidated" (province:BA matched BAT).
export function exactOnFields(query, fields) {
  if (!fields.size) return query
  let changed = false
  const clauses = query.ast.clauses.map((clause) => {
    if (clause.type !== 'field' || !fields.has(clause.field) || clause.operator !== 'eq') return clause
    changed = true
    return { ...clause, operator: 'exact' }
  })
  return changed ? queryWith(query, clauses) : query
}

const exactFieldsOf = (filters, chipClauses) => new Set([
  ...(filters || []).filter((filter) => filter.type === 'field_value_selection' && filter.field).map((filter) => filter.field),
  ...chipClauses.filter((clause) => clause?.type === 'field').map((clause) => clause.field),
])

// Every data column sorts unless it says `sortable: false` (EuiInMemoryTable does not pass
// `sorting.enableAllColumns` on to EuiBasicTable, so it never did). Numbers and dates sort by
// value: the API sends decimals as strings ("999.500" sorted above "1000.000" as text) and
// EUI's comparator ignores `dataType`.
const fieldValue = (row, field) => field.split('.').reduce((value, key) => (value == null ? value : value[key]), row)
const dateValue = (value) => {
  if (value === null || value === undefined || value === '') return null
  const time = value instanceof Date ? value.getTime() : Date.parse(value)
  return Number.isNaN(time) ? null : time
}
// A computed column (no field) sorts only by a function: EUI's types reject a boolean there
// (the dev console's "Invalid prop columns[n]"), and without a field it never sorted anyway.
export function withSorting(column) {
  if (!column.field || typeof column.field !== 'string') {
    if (column.sortable === undefined || typeof column.sortable === 'function') return column
    // eslint-disable-next-line no-unused-vars
    const { sortable, ...computed } = column
    return computed
  }
  if (column.sortable !== undefined && column.sortable !== true) return column
  const { field } = column
  if (column.dataType === 'number') return { ...column, sortable: (row) => toNumber(fieldValue(row, field)) }
  if (column.dataType === 'date') return { ...column, sortable: (row) => dateValue(fieldValue(row, field)) }
  return { ...column, sortable: true }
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
    // eslint-disable-next-line no-unused-vars
    columns: columns.map(({ actions, render, field, sortable, dataType, truncateText, ...column }) => ({
      ...column,
      render: () => <EuiSkeletonText lines={1} size="s" />,
    })),
  }
}

// Label of an active clause in the summary: the chip's, the filter's option, or the clause text.
function clauseLabel(clause, chips, filters) {
  const chip = chips.find((candidate) => candidate.parsed && sameClause(candidate.parsed, clause))
  if (chip) return chip.label
  if (clause.type === 'field') {
    const filter = (filters || []).find((candidate) => candidate.field === clause.field && Array.isArray(candidate.options))
    const option = filter?.options.find((candidate) => sameValue(candidate.value, clause.value))
    if (filter && option) return `${filter.name}: ${option.name ?? String(option.value)}`
  }
  return clauseText(clause)
}

const clauseTestSubj = (clause, chips) => {
  const chip = chips.find((candidate) => candidate.parsed && sameClause(candidate.parsed, clause))
  if (chip) return `data-table-clause-${chip.id}`
  return `data-table-clause-${clause.field || clause.flag || clause.type}`
}

// The shared list of the app (docs/specs/fase-2-ux-offline.md §2.3): quick filters (chips),
// search, filters and columns in one row; "n of m" with the active filters and "Reset
// filters"; sorting, pagination that survives polling, selection only with bulk actions;
// cards on a phone; loading, error, empty and stale states that never look alike.
//
// One query holds the search text and every chip and filter clause, so the box, the address
// (`urlState`) and the rows always agree. The rows are filtered here; EuiInMemoryTable only
// sorts and pages them.
//
// Props (all optional but `items` and `columns`):
//   tableId            column and page-size preferences (localStorage), key of the URL state
//   quickFilters       [{ id, label, clause: 'status_key:unvalidated' | 'is:missing_email' | null,
//                      count? }]: chips left of the search, one at a time (quickFiltersMulti: any
//                      number). The count is computed on the items in local mode when not given;
//                      `count: null` shows none. data-test-subj data-table-chip-<id>
//   filters            EuiSearchBar filters (field_value_selection), right of the search
//   searchMode         'local' (default) | 'server' | 'external': with server or external the
//                      free text is not applied to the items (the page searches), the chips and
//                      filters still are
//   onQueryChange      ({ text, clauses, query }) => void, 300 ms after the last change (at
//                      once on mount when the query is not empty)
//   onSearchChange     (freeText) => void at every change (Phase 1 API)
//   searchQuery        the search set from outside ("show me this customer")
//   searchProps        { placeholder, 'data-test-subj' (data-table-search), 'aria-label' }
//   urlState           true: keep chips, filters, sort and page in ?<tableId>.q=… (replace).
//                      The free text goes in only with { text: true }: it ends up in the browser
//                      history and in the server logs, so lists of customers or anything else
//                      with personal data (names, CF, P.IVA, phones) must never opt in
//   primaryAction      (row) => { name, icon, onClick(row), color, isDisabled, isLoading,
//                      'data-test-subj' } | null: the one visible action of the row, full width
//                      in a card; the others go in `actions` (collapsed in ⋯ by EUI)
//   actions, bulkActions, selectable (default: bulkActions.length > 0, never without them).
//                      A bulk action: { name, icon, color, onClick(selected, clearSelection),
//                      'data-test-subj', enabled | disabled (boolean, or (selected) => boolean),
//                      disabledReason (text, or (selected) => text) }: a disabled one keeps its
//                      data-test-subj and writes the reason under it (<subj>-disabled-reason),
//                      readable on a touch screen too (e.g. "Non disponibile offline")
//   columns            EUI columns plus id, hideable: false, defaultHidden: true; mobileOptions
//                      (header, enlarge, only, show) for the card. Data columns sort unless
//                      `sortable: false`; on the fields of chips and filters a value matches
//                      exactly (status_key:validated is not "unvalidated")
//   cards              true/false forces the card mode; default useLayoutMode().cards
//   loading            skeleton rows while there are no items yet
//   error, onRetry     a load failure: callout with "Retry", never "no items"
//   stale              time of the data shown (Date, ISO text): badge "Data of hh:mm"
//   toolbar, initialSort, noItemsMessage, caption, rowHeader, stickyHeader, onTableChange and
//   EuiInMemoryTable props (rowProps, itemIdToExpandedRowMap, …)
// { disabled, reason } of a bulk action for the selected rows (`enabled` and `disabled` take a
// boolean or a function of the selection; a failing function never disables).
export function bulkActionState(bulk, selected) {
  const read = (value, fallback) => {
    if (typeof value !== 'function') return value === undefined ? fallback : value
    try {
      return value(selected)
    } catch (error) {
      console.error(error)
      return fallback
    }
  }
  const disabled = Boolean(read(bulk.disabled, false)) || !read(bulk.enabled, true)
  const reason = disabled ? (read(bulk.disabledReason, null) || null) : null
  return { disabled, reason }
}

function DataTableView({
  items: givenItems,
  columns,
  actions,
  primaryAction,
  bulkActions = NO_ITEMS,
  selectable,
  itemId = 'id',
  rowHeader,
  caption,
  searchPlaceholder,
  searchProps,
  searchable = true,
  searchQuery,
  onSearchChange,
  onQueryChange,
  searchMode = 'local',
  filters,
  quickFilters = NO_ITEMS,
  quickFiltersMulti = false,
  initialSort,
  noItemsMessage,
  toolbar,
  loading = false,
  skeletonRows = 8,
  error,
  onRetry,
  stale,
  onTableChange,
  stickyHeader = true,
  tableId,
  cards: cardsChoice,
  executeQueryOptions,
  urlListState,
  urlSignature,
  urlSearch,
  urlText = false,
  onUrlSearchChange,
  ...rest
}) {
  const { t } = useTranslation()
  const layout = useLayoutMode()
  const cards = typeof cardsChoice === 'boolean' ? cardsChoice : layout.cards
  const touch = layout.touch
  const items = givenItems ?? NO_ITEMS
  const urlEnabled = Boolean(onUrlSearchChange && tableId)
  const placeholder = searchProps?.placeholder ?? searchPlaceholder ?? t('common.search')

  // field clauses only on the table's own fields ("10:30" is text)
  const fieldsKey = knownFieldsKey(columns, filters, quickFilters)
  const knownFields = useMemo(() => new Set(JSON.parse(fieldsKey)), [fieldsKey])
  const fieldsRef = useRef(knownFields)
  fieldsRef.current = knownFields

  // --- one query for the box, the chips, the filters and the address ---
  const [search, setSearch] = useState(() => {
    // the free text never comes from the address unless the table opted in (urlState.text)
    const query = urlListState?.q !== undefined ? queryForUrl(urlListState.q, knownFields, urlText) : queryFrom(searchQuery ?? '', knownFields)
    return { query, text: query.text, invalid: false }
  })
  const [sort, setSort] = useState(() => (urlListState?.sort !== undefined ? urlListState.sort : (initialSort ?? null)))
  // Controlled pagination: EuiInMemoryTable resets to page 1 whenever `items` changes
  // identity (every poll), unless the current page index is passed back in.
  const [pageIndex, setPageIndex] = useState(() => urlListState?.page ?? 0)
  const [preferences, setPreferences] = useState(() => readPreferences(tableId))
  const [selectedIds, setSelectedIds] = useState([])
  const [columnsOpen, setColumnsOpen] = useState(false)
  const [fittedSize] = useState(() => autoPageSize())
  const query = search.query

  const applyQuery = useCallback((next) => {
    setSearch({ query: next, text: next.text, invalid: false })
    setPageIndex(0)
  }, [])

  // Every input event applies the text (typing, paste, dictation, autofill): waiting for the
  // key-up or the blur let a click on a row land while the rows were being re-filtered, and
  // lost it.
  const onBoxChange = (event) => {
    const text = event.target.value
    const parsed = parseSearchText(text, knownFields)
    setSearch((previous) => (parsed ? { query: parsed, text, invalid: false } : { ...previous, text, invalid: true }))
    if (parsed) setPageIndex(0)
  }

  // a search set from outside after the first render
  const searchQueryMounted = useRef(false)
  useEffect(() => {
    if (!searchQueryMounted.current) {
      searchQueryMounted.current = true
      return
    }
    if (searchQuery !== undefined) applyQuery(queryFrom(searchQuery, fieldsRef.current))
  }, [searchQuery, applyQuery])

  // --- the clauses of the quick filters, and the fields that match exactly ---
  const chipsKey = JSON.stringify(quickFilters.map((chip) => [chip.id, chip.clause ?? null]))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const chipClauses = useMemo(() => quickFilters.map((chip) => clauseFrom(chip.clause)), [chipsKey])
  const filterFieldsKey = (filters || []).map((filter) => `${filter.type}:${filter.field}`).join('|')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const exactFields = useMemo(() => exactFieldsOf(filters, chipClauses), [filterFieldsKey, chipClauses])

  // --- the rows: filtered here, sorted and paged by EuiInMemoryTable ---
  const localQuery = useMemo(() => (
    exactOnFields(searchMode === 'local' ? query : withoutTerms(query), exactFields)
  ), [query, searchMode, exactFields])
  const matchingItems = useMemo(() => (
    localQuery.ast.clauses.length ? Query.execute(localQuery, items, executeQueryOptions) : items
  ), [items, localQuery, executeQueryOptions])
  const filtered = query.ast.clauses.length > 0
  const initialLoading = loading && items.length === 0

  const pageSize = preferences.pageSize || fittedSize
  const pageSizeOptions = [...new Set([fittedSize, ...PAGE_SIZES])].sort((a, b) => a - b)
  const lastPageIndex = Math.max(0, Math.ceil(matchingItems.length / pageSize) - 1)
  const safePageIndex = Math.min(pageIndex, lastPageIndex)

  // Selection only with bulk actions, and only of rows the filter shows: a bulk delete never
  // reaches rows hidden by the search.
  const selectionEnabled = (selectable ?? true) && bulkActions.length > 0
  const selectedItems = useMemo(() => (
    selectionEnabled ? matchingItems.filter((item) => selectedIds.includes(item[itemId])) : NO_ITEMS
  ), [selectionEnabled, matchingItems, selectedIds, itemId])
  const clearSelection = () => setSelectedIds([])

  // --- the page is told about the query ---
  const callbacks = useRef({})
  callbacks.current = { onSearchChange, onQueryChange }
  const notifiedText = useRef(null)
  const queryTimer = useRef(null)
  useEffect(() => {
    const first = notifiedText.current === null
    if (!first && query.text === notifiedText.current) return
    notifiedText.current = query.text
    if (first && !query.text) return
    callbacks.current.onSearchChange?.(freeText(query, query.text))
    window.clearTimeout(queryTimer.current)
    const send = () => callbacks.current.onQueryChange?.(describeQuery(query))
    if (first) send()
    else queryTimer.current = window.setTimeout(send, QUERY_DEBOUNCE_MS)
  }, [query])
  useEffect(() => () => window.clearTimeout(queryTimer.current), [])

  // --- the address (urlState) ---
  const syncedSignature = useRef(urlSignature)
  const defaultsRef = useRef(null)
  if (defaultsRef.current === null) {
    defaultsRef.current = { q: textForUrl(queryFrom(searchQuery ?? '', knownFields), urlText), sort: initialSort ?? null, query: searchQuery ?? '' }
  }
  // the address changed for this table without the table writing it (back/forward, a link)
  useEffect(() => {
    if (!urlEnabled || urlSignature === syncedSignature.current) return
    syncedSignature.current = urlSignature
    const fields = fieldsRef.current
    const next = urlListState?.q !== undefined ? queryForUrl(urlListState.q, fields, urlText) : queryFrom(defaultsRef.current.query, fields)
    setSearch({ query: next, text: next.text, invalid: false })
    setSort(urlListState?.sort !== undefined ? urlListState.sort : defaultsRef.current.sort)
    setPageIndex(urlListState?.page ?? 0)
  }, [urlEnabled, urlSignature, urlListState, urlText])
  // the table's state into the address, once there are rows to page through
  useEffect(() => {
    if (!urlEnabled || initialLoading) return undefined
    const timer = window.setTimeout(() => {
      const next = writeListState(urlSearch.current, tableId, { q: textForUrl(query, urlText), sort, page: safePageIndex }, defaultsRef.current)
      const signature = listStateSignature(next, tableId)
      // nothing of this table changed: the page's own parameters are not even re-encoded
      if (signature === listStateSignature(urlSearch.current, tableId)) return
      syncedSignature.current = signature
      onUrlSearchChange(next)
    }, URL_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [urlEnabled, initialLoading, query, sort, safePageIndex, tableId, urlSearch, urlText, onUrlSearchChange])

  // --- columns ---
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
    // eslint-disable-next-line no-unused-vars
    .map(({ defaultHidden, hideable, id, ...column }) => withSorting(column))

  const renderPrimaryAction = (item) => {
    const action = primaryAction(item)
    if (!action) return null
    return (
      <EuiButton
        size={touch ? 'm' : 's'}
        fullWidth={cards}
        iconType={action.icon}
        color={action.color ?? 'primary'}
        isDisabled={action.isDisabled}
        isLoading={action.isLoading}
        onClick={() => action.onClick(item)}
        data-test-subj={action['data-test-subj'] ?? 'data-table-primary-action'}
        css={touch ? TOUCH_TARGET : undefined}
      >
        {action.name}
      </EuiButton>
    )
  }
  const allColumns = [
    ...visibleColumns,
    ...(primaryAction ? [{
      name: <EuiScreenReaderOnly><span>{t('table.primary_action')}</span></EuiScreenReaderOnly>,
      mobileOptions: { header: false, width: '100%' },
      render: renderPrimaryAction,
    }] : []),
    ...(actions?.length ? [{ name: t('common.actions'), width: '7rem', actions }] : []),
  ]

  const columnChooser = choosable.length > 1 ? (
    <EuiPopover
      isOpen={columnsOpen}
      closePopover={() => setColumnsOpen(false)}
      panelPaddingSize="none"
      anchorPosition="downRight"
      button={(
        <EuiButtonEmpty
          size={touch ? 'm' : 's'}
          iconType="tableDensityNormal"
          onClick={() => setColumnsOpen((open) => !open)}
          data-test-subj="data-table-columns"
          css={touch ? TOUCH_TARGET : undefined}
        >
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

  // --- quick filters ---
  const chips = quickFilters.map((chip, index) => ({ ...chip, parsed: chipClauses[index] }))
  const localCounts = useMemo(() => chipClauses.map((clause) => {
    if (searchMode !== 'local') return undefined
    if (!clause) return items.length
    return Query.execute(exactOnFields(new Query(Ast.create([clause])), exactFields), items, executeQueryOptions).length
  }), [chipClauses, items, searchMode, exactFields, executeQueryOptions])
  const anyChipActive = chips.some((chip) => chip.parsed && query.ast.clauses.some((clause) => sameClause(clause, chip.parsed)))
  const chipIsActive = (chip) => (chip.parsed ? query.ast.clauses.some((clause) => sameClause(clause, chip.parsed)) : !anyChipActive)

  const quickFilterGroup = chips.length ? (
    <EuiFilterGroup
      role="group"
      aria-label={t('table.quick_filters')}
      data-test-subj="data-table-quick-filters"
      // EUI fixes the height of the chips and of their wrappers: both grow to the touch target
      css={touch ? { '.euiFilterButton__wrapper': TOUCH_TARGET } : undefined}
    >
      {chips.map((chip, index) => {
        const active = chipIsActive(chip)
        const count = chip.count === undefined ? localCounts[index] : (chip.count ?? undefined)
        return (
          <EuiFilterButton
            key={chip.id}
            isToggle
            isSelected={active}
            hasActiveFilters={active}
            numFilters={count}
            onClick={() => applyQuery(toggleQuickFilter(query, quickFilters, chip.id, quickFiltersMulti))}
            data-test-subj={`data-table-chip-${chip.id}`}
            css={touch ? TOUCH_TARGET : undefined}
          >
            {chip.label}
          </EuiFilterButton>
        )
      })}
    </EuiFilterGroup>
  ) : null

  const searchBox = searchable ? (
    <EuiFieldSearch
      fullWidth
      value={search.text}
      onChange={onBoxChange}
      isInvalid={search.invalid}
      placeholder={placeholder}
      aria-label={searchProps?.['aria-label'] ?? placeholder}
      data-test-subj={searchProps?.['data-test-subj'] ?? 'data-table-search'}
    />
  ) : null

  const filterGroup = filters?.length ? (
    <EuiSearchBarFilters filters={filters} query={query} onChange={applyQuery} />
  ) : null

  const searchRow = (quickFilterGroup || searchBox || filterGroup || columnChooser) ? (
    <EuiFlexGroup gutterSize="s" alignItems="center" wrap responsive={false} data-test-subj="data-table-toolbar">
      {quickFilterGroup && <EuiFlexItem grow={false}>{quickFilterGroup}</EuiFlexItem>}
      {searchBox && <EuiFlexItem grow css={touch ? TOUCH_SEARCH : SEARCH}>{searchBox}</EuiFlexItem>}
      {!searchBox && <EuiFlexItem grow />}
      {filterGroup && <EuiFlexItem grow={false}>{filterGroup}</EuiFlexItem>}
      {columnChooser && <EuiFlexItem grow={false}>{columnChooser}</EuiFlexItem>}
    </EuiFlexGroup>
  ) : null

  // --- summary: n of m, the active filters, reset, stale data, bulk actions ---
  const activeClauses = query.ast.clauses.filter(isFilterClause)
  const removeClause = (removed) => applyQuery(queryWith(query, query.ast.clauses.filter((clause) => clause !== removed)))
  const reset = () => applyQuery(Query.parse(''))
  const bulkButtons = selectedItems.length > 0
    ? bulkActions.map((bulk) => {
      const { disabled, reason } = bulkActionState(bulk, selectedItems)
      const subject = bulk['data-test-subj'] || 'data-table-bulk-action'
      const button = (
        <EuiButton
          size={touch ? 'm' : 's'}
          color={bulk.color || 'primary'}
          iconType={bulk.icon}
          data-test-subj={subject}
          isDisabled={disabled}
          title={disabled && reason ? reason : undefined}
          onClick={() => {
            if (!disabled) bulk.onClick(selectedItems, clearSelection)
          }}
          css={touch ? TOUCH_TARGET : undefined}
        >
          {bulk.name} ({selectedItems.length})
        </EuiButton>
      )
      return (
        <EuiFlexItem grow={false} key={bulk.name}>
          {disabled && reason ? (
            <span css={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
              {button}
              <EuiText size="xs" color="subdued" data-test-subj={`${subject}-disabled-reason`}>{reason}</EuiText>
            </span>
          ) : button}
        </EuiFlexItem>
      )
    })
    : null
  const staleBadge = stale ? (
    <EuiBadge color="warning" iconType="clock" data-test-subj="data-table-stale">{t('table.stale', { time: formatTime(stale) })}</EuiBadge>
  ) : null
  const showSummary = (searchable || chips.length > 0 || filters?.length > 0) && !initialLoading && !(error && items.length === 0)
  const summary = (showSummary || staleBadge || bulkButtons) ? (
    <EuiFlexGroup gutterSize="s" alignItems="center" wrap responsive={false} data-test-subj="data-table-summary">
      {showSummary && (
        <EuiFlexItem grow={false}>
          <EuiText size="s" color="subdued" data-test-subj="data-table-count" aria-live="polite">
            {filtered
              ? t('table.count_filtered', { shown: matchingItems.length, total: items.length })
              : t('table.count', { count: items.length })}
          </EuiText>
        </EuiFlexItem>
      )}
      {showSummary && activeClauses.map((clause, index) => {
        const label = clauseLabel(clause, chips, filters)
        return (
          <EuiFlexItem grow={false} key={`${clauseText(clause)}-${index}`}>
            <EuiBadge
              color="hollow"
              iconType="cross"
              iconSide="right"
              iconOnClick={() => removeClause(clause)}
              iconOnClickAriaLabel={t('table.remove_filter', { filter: typeof label === 'string' ? label : clauseText(clause) })}
              data-test-subj={clauseTestSubj(clause, chips)}
            >
              {label}
            </EuiBadge>
          </EuiFlexItem>
        )
      })}
      {showSummary && filtered && (
        <EuiFlexItem grow={false}>
          <EuiButtonEmpty size="xs" iconType="eraser" onClick={reset} data-test-subj="data-table-reset" css={touch ? TOUCH_TARGET : undefined}>
            {t('table.reset')}
          </EuiButtonEmpty>
        </EuiFlexItem>
      )}
      {staleBadge && <EuiFlexItem grow={false}>{staleBadge}</EuiFlexItem>}
      <EuiFlexItem />
      {bulkButtons}
    </EuiFlexGroup>
  ) : null

  // --- the table: skeleton, error, rows, "no items" or "no results with these filters" ---
  const errorText = error === true ? t('table.load_error') : (error instanceof Error ? error.message : error)
  const errorCallout = error ? (
    <EuiCallOut color="danger" iconType="error" title={errorText} data-test-subj="data-table-error">
      {onRetry && (
        <EuiButton size="s" color="danger" iconType="refresh" onClick={onRetry} data-test-subj="data-table-retry" css={touch ? TOUCH_TARGET : undefined}>
          {t('table.retry')}
        </EuiButton>
      )}
    </EuiCallOut>
  ) : null
  const noResults = filtered && matchingItems.length === 0 && (items.length > 0 || searchMode !== 'local')
  const emptyMessage = noResults ? (
    <EuiEmptyPrompt
      iconType="search"
      titleSize="xs"
      title={<h3>{t('table.no_results')}</h3>}
      actions={(
        <EuiButton size="s" onClick={reset} data-test-subj="data-table-empty-reset" css={touch ? TOUCH_TARGET : undefined}>
          {t('table.reset')}
        </EuiButton>
      )}
      data-test-subj="data-table-no-results"
    />
  ) : (
    <div data-test-subj="data-table-empty">
      {/* a page's own prompt (an EuiEmptyPrompt with its icon) is shown as it is */}
      {noItemsMessage === undefined || typeof noItemsMessage === 'string'
        ? <EuiEmptyPrompt paddingSize="s" titleSize="xs" title={<h3>{noItemsMessage ?? t('common.no_items')}</h3>} />
        : noItemsMessage}
    </div>
  )

  const tableLayoutProps = {
    responsiveBreakpoint: cards,
    tableLayout: 'auto',
    // wide tables scroll sideways in their own box; the page scrolls vertically, only once
    scrollableInline: !cards,
  }
  let table = null
  if (initialLoading) {
    const skeleton = skeletonTable(allColumns, skeletonRows, itemId)
    table = (
      <EuiInMemoryTable
        key="skeleton"
        items={skeleton.items}
        columns={skeleton.columns}
        itemId={itemId}
        tableCaption={caption}
        executeQueryOptions={IN_MEMORY_QUERY_OFF}
        loading
        data-test-subj="data-table-loading"
        {...tableLayoutProps}
      />
    )
  } else if (!(error && items.length === 0)) {
    table = (
      <EuiInMemoryTable
        key="table"
        items={matchingItems}
        columns={allColumns}
        itemId={itemId}
        rowHeader={rowHeader}
        tableCaption={caption}
        executeQueryOptions={IN_MEMORY_QUERY_OFF}
        stickyHeader={stickyHeader && !cards}
        stickyScrollbar={!cards}
        // `true` while nothing is sorted: EUI's types want `sort` in an object (the dev console's
        // "Invalid prop sorting" with `sort: undefined`); enableAllColumns never reached EuiBasicTable
        sorting={sort ? { sort } : true}
        pagination={{ pageIndex: safePageIndex, pageSize, pageSizeOptions }}
        onTableChange={(criteria) => {
          if (criteria?.page) {
            setPageIndex(criteria.page.index)
            if (criteria.page.size !== pageSize) updatePreferences({ pageSize: criteria.page.size })
          }
          if (criteria && 'sort' in criteria) {
            const field = criteria.sort?.field
            setSort(typeof field === 'string' && field ? { field, direction: criteria.sort.direction === 'desc' ? 'desc' : 'asc' } : null)
          }
          onTableChange?.(criteria)
        }}
        selection={selectionEnabled ? { selected: selectedItems, onSelectionChange: (selection) => setSelectedIds(selection.map((item) => item[itemId])) } : undefined}
        noItemsMessage={emptyMessage}
        loading={loading}
        {...tableLayoutProps}
        {...rest}
      />
    )
  }

  return (
    <>
      {toolbar && (<>{toolbar}<EuiSpacer size="s" /></>)}
      {searchRow && (<>{searchRow}<EuiSpacer size="s" /></>)}
      {summary && (<>{summary}<EuiSpacer size="s" /></>)}
      {errorCallout && (<>{errorCallout}<EuiSpacer size="s" /></>)}
      <div css={cards ? STICKY_OFFSET : WIDE_TABLE} data-test-subj="data-table">
        {table}
      </div>
    </>
  )
}

// urlState: the table reads and writes its part of the address through the router, so the
// page's own parameters and navigation stay the router's.
function RoutedDataTable(props) {
  const location = useLocation()
  const navigate = useNavigate()
  const { tableId } = props
  const latest = useRef(location)
  latest.current = location
  const urlSearch = useRef(location.search)
  urlSearch.current = location.search
  const signature = listStateSignature(location.search, tableId)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const urlListState = useMemo(() => readListState(location.search, tableId), [signature, tableId])
  const replaceSearch = useCallback((search) => {
    const current = latest.current
    navigate({ pathname: current.pathname, search, hash: current.hash }, { replace: true, state: current.state, preventScrollReset: true })
  }, [navigate])
  return (
    <DataTableView
      {...props}
      urlListState={urlListState}
      urlSignature={signature}
      urlSearch={urlSearch}
      onUrlSearchChange={replaceSearch}
    />
  )
}

// urlState: true (chips, filters, sort, page) or { text: true } (the free text too, never on
// lists with personal data).
export default function DataTable({ urlState = false, ...props }) {
  const inRouter = useInRouterContext()
  if (urlState && props.tableId && inRouter) return <RoutedDataTable {...props} urlText={urlState?.text === true} />
  return <DataTableView {...props} />
}

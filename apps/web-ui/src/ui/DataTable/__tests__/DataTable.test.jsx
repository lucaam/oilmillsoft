import { useState } from 'react'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useLocation, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IconPencil } from '@tabler/icons-react'
import i18n from '../../../i18n'
import { renderUi } from '../../../test/renderUi'
import { DataTable } from '../..'

const columns = [{ field: 'name', name: 'Nome' }]
const rowProps = (row) => ({ 'data-test-subj': `row-${row.id}` })
// ids of the rows (or cards) on the current page, in the order shown
const shownIds = () => screen.queryAllByTestId(/^row-\d+$/).map((row) => Number(row.getAttribute('data-test-subj').slice(4)))
const box = () => screen.getByTestId('data-table-search')
const type = (text) => fireEvent.change(box(), { target: { value: text } })
// longer than the 300 ms the list waits before it writes the address
const pastTheDebounce = () => act(() => new Promise((resolve) => { setTimeout(resolve, 350) }))
const pressed = (id) => screen.getByTestId(`data-table-chip-${id}`).getAttribute('aria-pressed')

const renderTable = (props, options) => renderUi(<DataTable columns={columns} rowProps={rowProps} {...props} />, options)

afterEach(async () => {
  cleanup() // before the language changes, or the tables still mounted re-render
  vi.useRealTimers()
  await i18n.changeLanguage('it')
  window.localStorage.clear()
})

const customers = [
  { id: 1, name: 'Rossi Mario', province: 'BA', missing_fiscal: false, missing_email: false, status: 'active' },
  { id: 2, name: "D'Amico Anna", province: 'BAT', missing_fiscal: true, missing_email: false, status: 'active' },
  { id: 3, name: 'Bianchi Luca', province: 'BA', missing_fiscal: false, missing_email: true, status: 'blocked' },
  { id: 4, name: 'Verdi Sara', province: 'FG', missing_fiscal: true, missing_email: true, status: 'active' },
  { id: 5, name: 'Zoë Ünal', province: 'BA', missing_fiscal: true, missing_email: false, status: 'blocked' },
]
const qualityChips = [
  { id: 'all', label: 'Tutti', clause: null },
  { id: 'missing_fiscal', label: 'Senza CF/P.IVA', clause: 'is:missing_fiscal' },
  { id: 'missing_email', label: 'Senza email', clause: 'is:missing_email' },
  { id: 'blocked', label: 'Bloccati', clause: 'status:blocked' },
]
const provinceFilter = {
  type: 'field_value_selection',
  field: 'province',
  name: 'Provincia',
  multiSelect: false,
  options: [{ value: 'BA' }, { value: 'BAT' }, { value: 'FG', name: 'Foggia' }],
}

describe('DataTable texts', () => {
  it('shows its default texts in the current language and the ones a page passes', async () => {
    const { unmount } = renderTable({ items: [] })
    expect(screen.getByTestId('data-table-empty')).toHaveTextContent('Nessun elemento')
    expect(box()).toHaveAttribute('placeholder', 'Cerca...')
    unmount()

    await i18n.changeLanguage('en')
    const second = renderTable({ items: [] })
    expect(screen.getByTestId('data-table-empty')).toHaveTextContent('No items')
    second.unmount()

    renderTable({ items: customers, searchProps: { placeholder: 'Find customers', 'aria-label': 'Customers search', 'data-test-subj': 'customers-search' } })
    expect(screen.getByTestId('customers-search')).toHaveAttribute('placeholder', 'Find customers')
    expect(screen.getByRole('textbox', { name: 'Customers search' })).toBe(screen.getByTestId('customers-search'))
    expect(screen.getByTestId('data-table-count')).toHaveTextContent('5 items')
  })
})

describe('DataTable quick filters', () => {
  it('show one chip at a time, with "All" on when no other is', () => {
    renderTable({ items: customers, quickFilters: qualityChips })
    expect(pressed('all')).toBe('true')
    fireEvent.click(screen.getByTestId('data-table-chip-missing_fiscal'))
    expect(shownIds()).toEqual([2, 4, 5])
    expect(pressed('all')).toBe('false')
    fireEvent.click(screen.getByTestId('data-table-chip-missing_email'))
    expect(shownIds()).toEqual([3, 4])
    expect(pressed('missing_fiscal')).toBe('false')
    expect(pressed('missing_email')).toBe('true')
    fireEvent.click(screen.getByTestId('data-table-chip-all'))
    expect(shownIds()).toEqual([1, 2, 3, 4, 5])
    expect(pressed('all')).toBe('true')
    expect(pressed('missing_email')).toBe('false')
  })

  it('match field values exactly, count their rows and come off from their pill', () => {
    renderTable({
      items: [...customers, { id: 6, name: 'Neri', status: 'unblocked' }],
      quickFilters: qualityChips,
    })
    // counts computed on the items when the page gives none
    expect(within(screen.getByTestId('data-table-chip-all')).getByText('6')).toBeInTheDocument()
    expect(within(screen.getByTestId('data-table-chip-blocked')).getByText('2')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('data-table-chip-blocked'))
    expect(shownIds()).toEqual([3, 5]) // "unblocked" is not "blocked"
    expect(box()).toHaveValue('') // the box holds free text only
    const pill = screen.getByTestId('data-table-clause-blocked')
    expect(pill).toHaveTextContent('Bloccati')
    fireEvent.click(within(pill).getByRole('button', { name: 'Togli il filtro Bloccati' }))
    expect(shownIds()).toHaveLength(6)
    expect(screen.queryByTestId('data-table-clause-blocked')).toBeNull()
  })

  it('combine with quickFiltersMulti; a count from the page wins, null shows none', () => {
    renderTable({
      items: customers,
      quickFiltersMulti: true,
      quickFilters: [
        { id: 'missing_fiscal', label: 'Senza CF/P.IVA', clause: 'is:missing_fiscal', count: 120 },
        { id: 'missing_email', label: 'Senza email', clause: 'is:missing_email', count: null },
      ],
    })
    expect(within(screen.getByTestId('data-table-chip-missing_fiscal')).getByText('120')).toBeInTheDocument()
    expect(within(screen.getByTestId('data-table-chip-missing_email')).queryByText(/^\d+$/)).toBeNull()
    fireEvent.click(screen.getByTestId('data-table-chip-missing_fiscal'))
    fireEvent.click(screen.getByTestId('data-table-chip-missing_email'))
    expect(shownIds()).toEqual([4])
    expect(pressed('missing_fiscal')).toBe('true')
  })
})

describe('DataTable filters', () => {
  it('offer their options from a toolbar button, as pills once chosen; Escape closes the list', () => {
    renderTable({ items: customers, filters: [provinceFilter], quickFilters: qualityChips })
    const toolbar = screen.getByTestId('data-table-toolbar')
    fireEvent.click(within(toolbar).getByRole('combobox', { name: /Provincia/ }))
    expect(screen.getByRole('listbox', { name: 'Provincia' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('option', { name: 'BA' }))
    expect(shownIds()).toEqual([1, 3, 5]) // BA, not BAT
    expect(screen.getByTestId('data-table-clause-province')).toHaveTextContent('Provincia: BA')

    fireEvent.click(within(toolbar).getByRole('combobox', { name: /Provincia/ }))
    expect(screen.getByRole('option', { name: 'BA' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(screen.getByRole('option', { name: 'Foggia' })) // one value at a time
    expect(shownIds()).toEqual([4])
    expect(screen.getByTestId('data-table-clause-province')).toHaveTextContent('Provincia: Foggia')

    fireEvent.click(within(toolbar).getByRole('combobox', { name: /Provincia/ }))
    fireEvent.keyDown(within(toolbar).getByRole('combobox', { name: /Provincia/ }), { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()

    // with a chip: both apply, and "Reset filters" takes off both and the text
    fireEvent.click(screen.getByTestId('data-table-chip-missing_fiscal'))
    type('verdi')
    expect(shownIds()).toEqual([4])
    expect(screen.getByTestId('data-table-count')).toHaveTextContent('1 di 5')
    fireEvent.click(screen.getByTestId('data-table-reset'))
    expect(shownIds()).toEqual([1, 2, 3, 4, 5])
    expect(box()).toHaveValue('')
    expect(screen.queryByTestId('data-table-clause-province')).toBeNull()
    expect(screen.queryByTestId('data-table-reset')).toBeNull()
  })

  it('name their button with how many values are chosen, in the current language', async () => {
    const button = () => screen.getByTestId('data-table-filter-province')
    const choose = (...names) => {
      fireEvent.click(button())
      for (const name of names) fireEvent.click(screen.getByRole('option', { name }))
    }
    const multi = { ...provinceFilter, multiSelect: true }
    const { unmount } = renderTable({ items: customers, filters: [multi] })
    expect(button()).toHaveAccessibleName('Provincia')
    choose('BA')
    expect(button()).toHaveAccessibleName('Provincia, 1 valore selezionato')
    fireEvent.click(screen.getByRole('option', { name: 'Foggia' }))
    expect(button()).toHaveAccessibleName('Provincia, 2 valori selezionati')
    unmount()

    await i18n.changeLanguage('en')
    renderTable({ items: customers, filters: [{ ...multi, name: 'Province' }] })
    expect(button()).toHaveAccessibleName('Province')
    choose('BA', 'BAT')
    expect(button()).toHaveAccessibleName('Province, 2 values selected')
  })

  it('search their options when there are many', () => {
    const many = Array.from({ length: 12 }, (_, index) => ({ value: `P${index}` }))
    renderTable({ items: customers, filters: [{ ...provinceFilter, options: [...many, { value: 'BA' }], searchThreshold: 8 }] })
    fireEvent.click(screen.getByTestId('data-table-filter-province'))
    fireEvent.change(screen.getByTestId('data-table-filter-search-province'), { target: { value: 'ba' } })
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['BA'])
  })
})

describe('DataTable free text', () => {
  it('filters locally: every word, "-word" to exclude, without minding accents', () => {
    const typed = []
    renderTable({ items: customers, onSearchChange: (text) => typed.push(text) })
    type('zoe')
    expect(shownIds()).toEqual([5])
    type('a -rossi -verdi')
    expect(shownIds()).toEqual([2, 3, 5])
    type("d'amico anna")
    expect(shownIds()).toEqual([2])
    expect(typed.at(-1)).toBe("d'amico anna")
    fireEvent.click(screen.getByTestId('data-table-search-clear'))
    expect(box()).toHaveValue('')
    expect(shownIds()).toHaveLength(5)
  })

  it("with searchMode 'server' leaves the text to the page, still applies chips, and tells it 300 ms later", () => {
    vi.useFakeTimers()
    const onQueryChange = vi.fn()
    renderTable({ items: customers, searchMode: 'server', onQueryChange, quickFilters: qualityChips, filters: [provinceFilter] })
    type('Verdi')
    expect(shownIds()).toEqual([1, 2, 3, 4, 5]) // the server answers later: no empty list meanwhile
    act(() => { vi.advanceTimersByTime(299) })
    expect(onQueryChange).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(1) })
    expect(onQueryChange).toHaveBeenCalledTimes(1)
    expect(onQueryChange).toHaveBeenLastCalledWith({ text: 'Verdi', chips: [], filters: {} })

    fireEvent.click(screen.getByTestId('data-table-chip-blocked'))
    expect(shownIds()).toEqual([3, 5])
    type('Verdi Sara')
    act(() => { vi.advanceTimersByTime(300) })
    expect(onQueryChange).toHaveBeenCalledTimes(2) // the two changes in one call
    expect(onQueryChange).toHaveBeenLastCalledWith({ text: 'Verdi Sara', chips: ['blocked'], filters: {} })
  })

  it('tells the page at once about a query it starts with, and takes a search from outside', () => {
    const onQueryChange = vi.fn()
    const { rerender } = renderTable({ items: customers, searchQuery: 'rossi', onQueryChange, quickFilters: qualityChips })
    expect(onQueryChange).toHaveBeenCalledWith({ text: 'rossi', chips: [], filters: {} })
    expect(shownIds()).toEqual([1])

    fireEvent.click(screen.getByTestId('data-table-chip-blocked'))
    expect(shownIds()).toEqual([])
    // "show me this customer": the text, and no chip that would hide it
    rerender(<DataTable columns={columns} rowProps={rowProps} items={customers} searchQuery="verdi" quickFilters={qualityChips} />)
    expect(box()).toHaveValue('verdi')
    expect(shownIds()).toEqual([4])
    expect(pressed('all')).toBe('true')
  })
})

describe('DataTable sorting', () => {
  const weighings = [
    { id: 1, net_kg: '1000.000', name: 'b' },
    { id: 2, net_kg: '250.500', name: 'C' },
    { id: 3, net_kg: '999.500', name: 'a' },
  ]
  const kgColumns = [{ field: 'name', name: 'Nome' }, { field: 'net_kg', name: 'Netto', dataType: 'number' }, { name: 'Calcolata', render: (row) => row.id }]

  it('sorts decimal strings from the API as numbers, from the header, with aria-sort', () => {
    renderTable({ items: weighings, columns: kgColumns, initialSort: { field: 'net_kg', direction: 'asc' } })
    expect(shownIds()).toEqual([2, 3, 1]) // as text it would be 1000 · 250.5 · 999.5
    const header = screen.getByRole('columnheader', { name: /Netto/ })
    expect(header).toHaveAttribute('aria-sort', 'ascending')
    expect(header).toHaveStyle({ textAlign: 'right' })
    fireEvent.click(screen.getByTestId('data-table-sort-net_kg'))
    expect(shownIds()).toEqual([1, 3, 2])
    expect(header).toHaveAttribute('aria-sort', 'descending')

    fireEvent.click(screen.getByTestId('data-table-sort-name'))
    expect(shownIds()).toEqual([3, 1, 2]) // a, b, C: not by character code
    expect(header).not.toHaveAttribute('aria-sort')
    // a computed column without a sort function does not sort
    expect(screen.queryByTestId('data-table-sort-Calcolata')).toBeNull()
  })

  it('toggles a column whose id is not its field from the first click', () => {
    renderTable({ items: weighings, columns: [{ id: 'kg', field: 'net_kg', name: 'Netto', dataType: 'number' }], initialSort: { field: 'net_kg', direction: 'asc' } })
    expect(shownIds()).toEqual([2, 3, 1])
    fireEvent.click(screen.getByTestId('data-table-sort-kg'))
    expect(shownIds()).toEqual([1, 3, 2])
  })

  it('keeps a sort function or sortable: false that the page sets', () => {
    const { unmount } = renderTable({ items: weighings, columns: [{ field: 'net_kg', name: 'Netto', sortable: (row) => -row.id }], initialSort: { field: 'net_kg', direction: 'asc' } })
    expect(shownIds()).toEqual([3, 2, 1])
    unmount()
    renderTable({ items: weighings, columns: [{ field: 'net_kg', name: 'Netto', sortable: false }] })
    expect(screen.queryByTestId('data-table-sort-net_kg')).toBeNull()
  })
})

describe('DataTable pages', () => {
  // jsdom's window is 768 px tall: 10 rows fit
  const rows = Array.from({ length: 30 }, (_, index) => ({ id: index + 1, name: `Botte ${String(index + 1).padStart(2, '0')}` }))

  it('stays on its page when the same rows arrive as a new array, and goes back when rows go', () => {
    const onTableChange = vi.fn()
    const { rerender } = renderTable({ items: rows, initialSort: { field: 'name', direction: 'asc' }, onTableChange })
    expect(shownIds()).toHaveLength(10)
    fireEvent.click(screen.getByTestId('data-table-page-3'))
    expect(shownIds()[0]).toBe(21)
    expect(onTableChange).toHaveBeenLastCalledWith({ page: { index: 2, size: 10 }, sort: { field: 'name', direction: 'asc' } })

    const again = (items) => rerender(<DataTable columns={columns} rowProps={rowProps} items={items} initialSort={{ field: 'name', direction: 'asc' }} />)
    again(rows.map((row) => ({ ...row })))
    expect(shownIds()[0]).toBe(21)

    again(rows.slice(0, 15))
    expect(shownIds()).toEqual([11, 12, 13, 14, 15]) // the last page there is
    again(rows.slice(0, 8))
    expect(shownIds()).toHaveLength(8)
    expect(screen.queryByTestId('data-table-pagination')).toBeNull() // everything fits one page
  })

  it('starts again from the first page on a new search, and remembers the rows per page', () => {
    const { unmount } = renderTable({ items: rows, tableId: 'tanks' })
    fireEvent.click(screen.getByTestId('data-table-page-2'))
    type('Botte')
    expect(shownIds()[0]).toBe(1)
    fireEvent.change(screen.getByTestId('data-table-page-size'), { target: { value: '25' } })
    expect(shownIds()).toHaveLength(25)
    expect(JSON.parse(window.localStorage.getItem('oilmill-table:tanks')).pageSize).toBe(25)
    unmount()

    renderTable({ items: rows, tableId: 'tanks' })
    expect(shownIds()).toHaveLength(25)
    expect(screen.getByTestId('data-table-page-size')).toHaveValue('25')
  })
})

describe('DataTable highlight', () => {
  // jsdom's window is 768 px tall: 10 rows fit; jsdom has no scrollIntoView
  const rows = Array.from({ length: 30 }, (_, index) => ({ id: index + 1, name: `Botte ${String(index + 1).padStart(2, '0')}` }))
  const byName = { field: 'name', direction: 'asc' }
  const highlightedIds = () => screen.queryAllByTestId(/^row-\d+$/).filter((row) => row.getAttribute('data-highlighted') === 'true').map((row) => row.getAttribute('data-test-subj'))
  const scrolled = vi.fn()
  beforeEach(() => {
    scrolled.mockClear()
    Element.prototype.scrollIntoView = scrolled
  })
  afterEach(() => {
    delete Element.prototype.scrollIntoView
  })

  it('goes once to the page of the row, marks it with the selection background and scrolls it into view', () => {
    const table = (props) => <DataTable columns={columns} rowProps={rowProps} items={rows} initialSort={byName} {...props} />
    const { rerender } = renderUi(table({ highlightId: '25' })) // an id as text marks the row of id 25
    expect(shownIds()[0]).toBe(21)
    expect(highlightedIds()).toEqual(['row-25'])
    expect(screen.getByTestId('row-25').style.background).toBe('var(--app-selection)')
    expect(screen.getByTestId('row-24').style.background).toBe('')
    expect(scrolled).toHaveBeenCalledTimes(1)
    expect(scrolled.mock.contexts[0]).toBe(screen.getByTestId('row-25'))
    expect(scrolled).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' })

    // the user can still page away: a poll does not bring the list back
    fireEvent.click(screen.getByTestId('data-table-page-1'))
    rerender(table({ highlightId: '25', items: rows.map((row) => ({ ...row })) }))
    expect(shownIds()[0]).toBe(1)
    expect(highlightedIds()).toEqual([])
    expect(scrolled).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByTestId('data-table-page-3'))
    expect(highlightedIds()).toEqual(['row-25'])
  })

  it('scrolls to a row of the page shown once, not again when a poll brings the same rows', () => {
    const table = (items) => <DataTable columns={columns} rowProps={rowProps} items={items} initialSort={byName} highlightId={3} />
    const { rerender } = renderUi(table(rows))
    expect(highlightedIds()).toEqual(['row-3'])
    rerender(table(rows.map((row) => ({ ...row }))))
    rerender(table(rows.map((row) => ({ ...row }))))
    expect(highlightedIds()).toEqual(['row-3'])
    expect(scrolled).toHaveBeenCalledTimes(1)
  })

  it('keeps the mark whatever rowProps returns for it (a page\'s own highlight left off)', () => {
    const ownHighlight = (row) => ({ 'data-test-subj': `row-${row.id}`, 'data-highlighted': undefined, bg: undefined, style: { background: 'white' } })
    const { unmount } = renderTable({ items: rows, initialSort: byName, rowProps: ownHighlight, highlightId: 3 })
    expect(highlightedIds()).toEqual(['row-3'])
    expect(screen.getByTestId('row-3').style.background).toBe('var(--app-selection)')
    expect(screen.getByTestId('row-4').style.background).toBe('white')
    unmount()
    renderTable({ items: rows, initialSort: byName, rowProps: ownHighlight, highlightId: 3, cards: true })
    expect(highlightedIds()).toEqual(['row-3'])
    expect(screen.getByTestId('row-3').style.background).toBe('var(--app-selection)')
  })

  it('marks the card of the row on a phone', () => {
    renderTable({ items: rows, initialSort: byName, cards: true, highlightId: 12 })
    expect(screen.getByTestId('row-12').tagName).toBe('LI')
    expect(highlightedIds()).toEqual(['row-12'])
    expect(screen.getByTestId('row-12').style.background).toBe('var(--app-selection)')
    expect(scrolled.mock.contexts[0]).toBe(screen.getByTestId('row-12'))
  })

  it('waits for the rows to arrive, and goes to the row then', () => {
    const table = (props) => <DataTable columns={columns} rowProps={rowProps} initialSort={byName} highlightId={17} {...props} />
    const { rerender } = renderUi(table({ items: [], loading: true }))
    rerender(table({ items: rows }))
    expect(shownIds()[0]).toBe(11)
    expect(highlightedIds()).toEqual(['row-17'])
  })

  it('stays on its page when the rows arrive after the mark is over', () => {
    vi.useFakeTimers()
    const onHighlightEnd = vi.fn()
    const table = (props) => <DataTable columns={columns} rowProps={rowProps} initialSort={byName} highlightId={17} onHighlightEnd={onHighlightEnd} {...props} />
    const { rerender } = renderUi(table({ items: [], loading: true }))
    act(() => { vi.advanceTimersByTime(6000) })
    expect(onHighlightEnd).toHaveBeenCalledTimes(1)
    rerender(table({ items: rows }))
    expect(shownIds()[0]).toBe(1)
    expect(highlightedIds()).toEqual([])
    expect(scrolled).not.toHaveBeenCalled()
  })

  it('ends the mark 6 s after the id is given and tells the page, which can point at the row again', () => {
    vi.useFakeTimers()
    const onHighlightEnd = vi.fn()
    const table = (highlightId) => <DataTable columns={columns} rowProps={rowProps} items={rows} initialSort={byName} highlightId={highlightId} onHighlightEnd={onHighlightEnd} />
    const { rerender } = renderUi(table(3))
    act(() => { vi.advanceTimersByTime(5999) })
    expect(highlightedIds()).toEqual(['row-3'])
    expect(onHighlightEnd).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(1) })
    expect(highlightedIds()).toEqual([])
    expect(onHighlightEnd).toHaveBeenCalledTimes(1)
    expect(onHighlightEnd).toHaveBeenCalledWith(3)

    rerender(table(null))
    rerender(table(3))
    expect(highlightedIds()).toEqual(['row-3'])
    expect(scrolled).toHaveBeenCalledTimes(2)
  })

  it('takes the mark off at once when the page clears the id, without telling it', () => {
    vi.useFakeTimers()
    const onHighlightEnd = vi.fn()
    const table = (highlightId) => <DataTable columns={columns} rowProps={rowProps} items={rows} initialSort={byName} highlightId={highlightId} onHighlightEnd={onHighlightEnd} />
    const { rerender } = renderUi(table(3))
    rerender(table(undefined))
    expect(highlightedIds()).toEqual([])
    act(() => { vi.advanceTimersByTime(6000) })
    expect(onHighlightEnd).not.toHaveBeenCalled()
  })

  it('marks the row on the page a server shows, and never asks it for another page', () => {
    const onChange = vi.fn()
    const pagination = { total: 30, pageIndex: 0, pageSize: 10, onChange }
    const { rerender } = renderTable({ items: rows.slice(0, 10), pagination, highlightId: 4 })
    expect(highlightedIds()).toEqual(['row-4'])
    rerender(<DataTable columns={columns} rowProps={rowProps} items={rows.slice(0, 10)} pagination={pagination} highlightId={25} />)
    expect(highlightedIds()).toEqual([])
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('DataTable selection', () => {
  const rows = customers
  const deleteAction = (onClick) => ({ name: 'Elimina', 'data-test-subj': 'bulk-delete', onClick })

  it('exists only with bulk actions', () => {
    const { unmount } = renderTable({ items: rows, selectable: true })
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
    unmount()
    renderTable({ items: rows, bulkActions: [deleteAction(() => {})] })
    expect(screen.getByTestId('checkboxSelectAll')).toBeInTheDocument()
    expect(screen.getByTestId('checkboxSelectRow-1')).toBeInTheDocument()
  })

  it('acts only on the selected rows the filters still show, and can clear itself', () => {
    const onDelete = vi.fn((selected, clear) => clear())
    renderTable({ items: rows, bulkActions: [deleteAction(onDelete)] })
    expect(screen.queryByTestId('bulk-delete')).toBeNull()
    fireEvent.click(screen.getByTestId('checkboxSelectRow-1'))
    fireEvent.click(screen.getByTestId('checkboxSelectRow-2'))
    expect(screen.getByTestId('bulk-delete')).toHaveTextContent('Elimina (2)')
    type('amico')
    expect(screen.getByTestId('bulk-delete')).toHaveTextContent('Elimina (1)')
    fireEvent.click(screen.getByTestId('bulk-delete'))
    expect(onDelete.mock.calls[0][0].map((row) => row.id)).toEqual([2])
    expect(screen.queryByTestId('bulk-delete')).toBeNull() // cleared

    type('')
    fireEvent.click(screen.getByTestId('checkboxSelectAll'))
    expect(screen.getByTestId('bulk-delete')).toHaveTextContent('Elimina (5)')
  })

  it('writes why a bulk action is disabled under it', () => {
    const onDelete = vi.fn()
    renderTable({
      items: rows,
      bulkActions: [
        { ...deleteAction(onDelete), disabled: true, disabledReason: 'Non disponibile offline' },
        { name: 'Esporta', 'data-test-subj': 'bulk-export', onClick: () => {}, enabled: (selected) => selected.length < 2, disabledReason: (selected) => `Al massimo 1, scelte ${selected.length}` },
      ],
    })
    fireEvent.click(screen.getByTestId('checkboxSelectRow-1'))
    expect(screen.getByTestId('bulk-delete')).toBeDisabled()
    expect(screen.getByTestId('bulk-delete-disabled-reason')).toHaveTextContent('Non disponibile offline')
    fireEvent.click(screen.getByTestId('bulk-delete'))
    expect(onDelete).not.toHaveBeenCalled()
    expect(screen.getByTestId('bulk-export')).toBeEnabled()
    expect(screen.queryByTestId('bulk-export-disabled-reason')).toBeNull()
    fireEvent.click(screen.getByTestId('checkboxSelectRow-2'))
    expect(screen.getByTestId('bulk-export')).toBeDisabled()
    expect(screen.getByTestId('bulk-export-disabled-reason')).toHaveTextContent('Al massimo 1, scelte 2')
  })
})

describe('DataTable selection kept by the page', () => {
  function Chosen({ cards = false, onChange = () => {} }) {
    const [selected, setSelected] = useState(() => new Set([4]))
    return (
      <>
        <DataTable
          columns={columns}
          rowProps={rowProps}
          items={customers}
          cards={cards}
          selection={{
            selected,
            onChange: (next) => { onChange(next); setSelected(next) },
            isSelectable: (row) => row.status === 'active',
            notSelectableLabel: 'Cliente bloccato',
          }}
        />
        <output data-test-subj="chosen">{[...selected].sort().join(',')}</output>
      </>
    )
  }

  it('shows the rows the page chose and tells it every change, without bulk actions', () => {
    const onChange = vi.fn()
    renderUi(<Chosen onChange={onChange} />)
    expect(screen.getByTestId('checkboxSelectRow-4')).toBeChecked()
    expect(screen.getByTestId('checkboxSelectRow-1')).not.toBeChecked()
    fireEvent.click(screen.getByTestId('checkboxSelectRow-1'))
    expect(onChange.mock.calls[0][0]).toEqual(new Set([4, 1]))
    expect(screen.getByTestId('chosen')).toHaveTextContent('1,4')
    fireEvent.click(screen.getByTestId('checkboxSelectRow-4'))
    expect(screen.getByTestId('chosen')).toHaveTextContent(/^1$/)
  })

  it('keeps the rows it cannot select out, the page checkbox too, and says why', async () => {
    renderUi(<Chosen />)
    expect(screen.getByTestId('checkboxSelectRow-5')).toBeDisabled()
    expect(screen.getByTestId('checkboxSelectRow-3')).toBeDisabled()
    expect(screen.getByTestId('checkboxSelectRow-2')).toBeEnabled()
    fireEvent.click(screen.getByTestId('checkboxSelectAll'))
    expect(screen.getByTestId('chosen')).toHaveTextContent('1,2,4')
    expect(screen.getByTestId('checkboxSelectAll')).toBeChecked()
    fireEvent.click(screen.getByTestId('checkboxSelectAll'))
    expect(screen.getByTestId('chosen')).toBeEmptyDOMElement()
    fireEvent.mouseEnter(screen.getByTestId('checkboxSelectRow-5').closest('span'))
    expect(await screen.findByText('Cliente bloccato')).toBeInTheDocument()
  })

  it('selects on the cards of a phone the same way', () => {
    renderUi(<Chosen cards />)
    expect(within(screen.getByTestId('data-table-cards')).getByTestId('checkboxSelectRow-5')).toBeDisabled()
    fireEvent.click(screen.getByTestId('checkboxSelectRow-2'))
    expect(screen.getByTestId('chosen')).toHaveTextContent('2,4')
  })
})

describe('DataTable row actions', () => {
  it('shows isPrimary actions in the row and the others in the ⋯ menu, each with its subject', () => {
    const onEdit = vi.fn()
    const onDelete = vi.fn()
    renderTable({
      items: customers.slice(0, 2),
      actions: [
        { name: 'Modifica', icon: IconPencil, isPrimary: true, onClick: onEdit, 'data-test-subj': 'customer-edit' },
        { name: 'Elimina', onClick: onDelete, 'data-test-subj': 'customer-delete', enabled: (row) => row.id !== 2 },
        { name: 'Unisci', onClick: () => {}, 'data-test-subj': 'customer-merge', available: (row) => row.id === 2 },
      ],
    })
    const first = screen.getByTestId('row-1')
    fireEvent.click(within(first).getByRole('button', { name: 'Modifica' }))
    expect(onEdit).toHaveBeenCalledWith(customers[0])
    expect(within(first).queryByTestId('customer-delete')).toBeNull() // in the menu, closed

    fireEvent.click(within(first).getByTestId('data-table-row-menu'))
    expect(screen.queryByTestId('customer-merge')).toBeNull() // not available on this row
    fireEvent.click(screen.getByRole('menuitem', { name: 'Elimina' }))
    expect(onDelete).toHaveBeenCalledWith(customers[0])

    fireEvent.click(within(screen.getByTestId('row-2')).getByTestId('data-table-row-menu'))
    expect(screen.getByTestId('customer-delete')).toBeDisabled()
    expect(screen.getByTestId('customer-merge')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('customer-delete'))
    expect(onDelete).toHaveBeenCalledTimes(1)
  })

  it('says under a disabled item of the ⋯ menu why it cannot run from its disabledReason, a function of the row too', () => {
    renderTable({
      items: customers.slice(0, 2),
      actions: [
        {
          name: 'Elimina', description: 'Elimina il cliente', disabledReason: (row) => `Non disponibile offline (${row.name})`,
          enabled: (row) => row.id !== 2, 'data-test-subj': 'customer-delete',
        },
        { name: 'Disattiva', description: "Disattiva l'account: non potrà più accedere", enabled: () => false, 'data-test-subj': 'users-deactivate' },
      ],
    })
    fireEvent.click(within(screen.getByTestId('row-2')).getByTestId('data-table-row-menu'))
    const item = screen.getByTestId('customer-delete')
    expect(item).toBeDisabled()
    expect(within(item).getByText("Non disponibile offline (D'Amico Anna)")).toBeVisible()
    expect(item).toHaveAccessibleName('Elimina')
    expect(item).toHaveAccessibleDescription("Non disponibile offline (D'Amico Anna)")
    expect(item).toHaveAttribute('data-reason', 'true')
    // a description says what the action does, not why it is disabled: no reason, Mantine's disabled look
    const other = screen.getByTestId('users-deactivate')
    expect(other).toBeDisabled()
    expect(other).toHaveTextContent(/^Disattiva$/)
    expect(other).not.toHaveAttribute('aria-describedby')
    expect(other).not.toHaveAttribute('data-reason')
    cleanup()

    // an enabled action says nothing more, its reason or its description
    renderTable({ items: customers.slice(0, 1), actions: [{ name: 'Elimina', description: 'Elimina il cliente', disabledReason: 'Non disponibile offline', 'data-test-subj': 'customer-delete' }] })
    fireEvent.click(screen.getByTestId('data-table-row-menu'))
    expect(screen.getByTestId('customer-delete')).toHaveTextContent(/^Elimina$/)
    expect(screen.getByTestId('customer-delete')).not.toHaveAttribute('aria-describedby')
    expect(screen.getByTestId('customer-delete')).not.toHaveAttribute('data-reason')
  })

  it('says why a disabled icon action cannot run, in its tooltip and as its description, from its disabledReason only', async () => {
    renderTable({
      items: customers.slice(0, 2),
      actions: [
        {
          name: 'Elimina', description: 'Elimina il cliente', disabledReason: 'Non disponibile offline', icon: IconPencil, isPrimary: true,
          enabled: (row) => row.id !== 2, 'data-test-subj': 'customer-delete',
        },
        { name: 'Modifica', description: 'Modifica il cliente', icon: IconPencil, isPrimary: true, enabled: () => false, 'data-test-subj': 'customer-edit' },
      ],
    })
    const enabled = within(screen.getByTestId('row-1')).getByTestId('customer-delete')
    expect(enabled).toHaveAccessibleName('Elimina')
    expect(enabled).not.toHaveAttribute('aria-describedby')
    const disabled = within(screen.getByTestId('row-2')).getByTestId('customer-delete')
    expect(disabled).toHaveAttribute('aria-disabled', 'true')
    expect(disabled).toHaveAccessibleName('Elimina')
    expect(disabled).toHaveAccessibleDescription('Non disponibile offline')
    // disabled with a description only: no reason
    expect(within(screen.getByTestId('row-2')).getByTestId('customer-edit')).not.toHaveAttribute('aria-describedby')
    fireEvent.mouseEnter(disabled)
    const tooltip = await screen.findByRole('tooltip')
    expect(tooltip).toHaveTextContent('Elimina')
    expect(tooltip).toHaveTextContent('Non disponibile offline')
    expect(tooltip).not.toHaveTextContent('Elimina il cliente')
  })

  it('never runs a disabled action, a link one either', () => {
    const onOpen = vi.fn()
    renderTable({ items: customers.slice(0, 1), actions: [{ name: 'Apri', href: '/customers/1', onClick: onOpen, enabled: () => false, 'data-test-subj': 'customer-open' }] })
    fireEvent.click(screen.getByTestId('data-table-row-menu'))
    const item = screen.getByTestId('customer-open')
    expect(item).not.toHaveAttribute('href')
    fireEvent.click(item)
    expect(onOpen).not.toHaveBeenCalled()
  })
})

describe('DataTable on a phone', () => {
  const rows = [
    { id: 1, name: 'Rossi Mario', status: 'Da validare', net_kg: '1250.000', note: 'interna', code: 'C0001' },
    { id: 2, name: 'Bianchi Luca', status: 'Validata', net_kg: '80.500', note: 'interna', code: 'C0002' },
  ]
  const cardColumns = [
    { field: 'code', name: 'Codice', mobileOptions: { only: true } },
    { field: 'name', name: 'Cliente', mobileOptions: { header: false, enlarge: true } },
    { field: 'status', name: 'Stato', mobileOptions: { header: false }, render: (value) => <span data-test-subj="status-badge">{value}</span> },
    { field: 'net_kg', name: 'Netto', dataType: 'number' },
    { field: 'note', name: 'Nota', mobileOptions: { show: false } },
  ]

  it('makes compact cards: title, a line without labels, label/value pairs, the primary action at the bottom', () => {
    const onValidate = vi.fn()
    renderTable({
      items: rows,
      columns: cardColumns,
      cards: true,
      caption: 'Pesate di oggi',
      rowHeader: 'name',
      primaryAction: (row) => (row.status === 'Da validare' ? { name: 'Valida', onClick: onValidate, 'data-test-subj': 'row-validate' } : null),
      actions: [{ name: 'Elimina', onClick: () => {}, 'data-test-subj': 'row-delete' }],
    })
    const list = screen.getByRole('list', { name: 'Pesate di oggi' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    expect(screen.queryByRole('table')).toBeNull()

    const card = screen.getByTestId('row-1') // rowProps on the card itself
    expect(card.tagName).toBe('LI')
    expect(card).toHaveTextContent('Rossi Mario')
    expect(within(card).getByTestId('status-badge')).toHaveTextContent('Da validare')
    expect(within(card).queryByText('Stato')).toBeNull() // header: false, no label
    expect(within(card).getByText('Netto')).toBeInTheDocument()
    expect(within(card).getByText('Codice')).toBeInTheDocument() // only in cards
    expect(within(card).queryByText('Nota')).toBeNull() // show: false
    expect(within(card).getByTestId('data-table-row-menu')).toBeInTheDocument()

    expect(screen.getAllByTestId('row-validate')).toHaveLength(1) // only where it applies
    fireEvent.click(within(card).getByTestId('row-validate'))
    expect(onValidate).toHaveBeenCalledWith(rows[0])
    expect(within(card).getByTestId('row-validate')).toHaveAttribute('data-block', 'true') // full width
  })

  it('makes a whole card its action: a button named by it and described by the title, under the card\'s own controls', () => {
    const onOpen = vi.fn()
    const onDelete = vi.fn()
    const props = {
      items: rows,
      columns: cardColumns,
      rowHeader: 'name',
      cardAction: { name: 'Apri', onClick: onOpen, 'data-test-subj': 'row-open' },
      actions: [{ name: 'Elimina', onClick: onDelete, 'data-test-subj': 'row-delete' }],
      bulkActions: [{ name: 'Valida', onClick: () => {}, 'data-test-subj': 'bulk-validate' }],
    }
    renderTable({ ...props, cards: true })
    const card = screen.getByTestId('row-1')
    const open = within(card).getByRole('button', { name: 'Apri' })
    expect(open).toHaveAttribute('data-test-subj', 'row-open')
    expect(open).toHaveAttribute('type', 'button') // Enter and Space are the browser's
    expect(open).toHaveAccessibleDescription('Rossi Mario')
    expect(open).toHaveTextContent(/^$/)
    expect(card.className).toMatch(/actionCard/)
    expect(open.className).toMatch(/cardAction/)
    fireEvent.click(open)
    expect(onOpen).toHaveBeenCalledWith(rows[0])

    // the checkbox and the ⋯ keep their own taps
    fireEvent.click(within(card).getByTestId('checkboxSelectRow-1'))
    expect(within(card).getByTestId('checkboxSelectRow-1')).toBeChecked()
    fireEvent.click(within(card).getByTestId('data-table-row-menu'))
    fireEvent.click(screen.getByTestId('row-delete'))
    expect(onDelete).toHaveBeenCalledWith(rows[0])
    expect(onOpen).toHaveBeenCalledTimes(1)
    cleanup()

    // the table keeps its own actions
    renderTable({ ...props, cards: false })
    expect(screen.getByTestId('row-1').className).not.toMatch(/actionCard/)
    expect(screen.queryByTestId('row-open')).toBeNull()
  })

  it('reads a card\'s values whole, under their label when they do not fit: only a long free text is cut', () => {
    const columns = [
      { field: 'name', name: 'Cliente' },
      { field: 'subject', name: 'Soggetto', render: () => 'C0110 · Fornitore Esempio S.r.l.' },
      { field: 'expected', name: 'Previsto', dataType: 'date', render: () => '01/01/27, 01:30' },
      { field: 'note', name: 'Nota', truncateText: true },
      { field: 'status', name: 'Stato', render: (value) => <span data-test-subj="status-badge">{value}</span> },
    ]
    renderTable({ items: rows, columns, cards: true })
    const card = screen.getByTestId('row-1')
    const valueOf = (label) => within(card).getByText(label).nextElementSibling
    for (const label of ['Soggetto', 'Previsto', 'Stato']) {
      expect(valueOf(label), label).not.toHaveAttribute('data-truncate')
      expect(valueOf(label).querySelector('[data-truncate]'), label).toBeNull()
      expect(valueOf(label).parentElement.style.getPropertyValue('--group-wrap'), label).toBe('wrap')
    }
    expect(valueOf('Soggetto')).toHaveTextContent('C0110 · Fornitore Esempio S.r.l.')
    expect(valueOf('Soggetto').className).toMatch(/wraps/)
    // a date breaks at its space only, never inside the number, and is never cut
    expect(valueOf('Previsto').className).toMatch(/words/)
    expect(valueOf('Previsto').className).not.toMatch(/whole/)
    expect(valueOf('Nota').querySelector('[data-truncate="end"]')).not.toBeNull()
    expect(within(valueOf('Stato')).getByTestId('status-badge')).toHaveTextContent('Da validare')
  })

  it('is a table on a desktop, with the card-only columns left out', () => {
    renderTable({ items: rows, columns: cardColumns })
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Codice' })).toBeNull()
    expect(screen.getByRole('columnheader', { name: /Nota/ })).toBeInTheDocument()
    expect(screen.getByTestId('row-1').tagName).toBe('TR')
  })

  it('turns into cards by itself on a phone', () => {
    vi.stubGlobal('innerWidth', 412)
    renderTable({ items: rows, columns: cardColumns })
    expect(screen.getByTestId('data-table-cards')).toBeInTheDocument()
    expect(screen.getByTestId('row-1').tagName).toBe('LI')
  })
})

describe('DataTable toolbar on a phone', () => {
  const props = { items: customers, quickFilters: qualityChips, filters: [provinceFilter], tableId: 'customers-test', columns: [{ field: 'name', name: 'Nome' }, { field: 'province', name: 'Provincia' }] }

  it('keeps the search and puts the chips, the filters and the columns behind «Filtri (n)»', async () => {
    vi.stubGlobal('innerWidth', 412)
    renderTable(props)
    expect(box()).toBeVisible()
    const toggle = screen.getByTestId('data-table-filters-toggle')
    expect(toggle).toHaveTextContent(/^Filtri$/)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByTestId('data-table-chip-blocked')).not.toBeVisible()
    expect(screen.getByTestId('data-table-filter-province')).not.toBeVisible()
    expect(screen.getByTestId('data-table-columns')).not.toBeVisible()

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await waitFor(() => expect(screen.getByTestId('data-table-chip-blocked')).toBeVisible())
    fireEvent.click(screen.getByTestId('data-table-chip-blocked'))
    expect(toggle).toHaveTextContent(/^Filtri \(1\)$/)
    expect(shownIds()).toEqual([3, 5])
  })

  it('shows a column hidden by default from the panel: the cards hide it too until then', async () => {
    vi.stubGlobal('innerWidth', 412)
    const columns = [{ field: 'name', name: 'Nome' }, { field: 'province', name: 'Provincia', defaultHidden: true }]
    renderTable({ ...props, columns })
    const card = screen.getByTestId('row-1')
    expect(within(card).queryByText('Provincia')).toBeNull()
    fireEvent.click(screen.getByTestId('data-table-filters-toggle'))
    await waitFor(() => expect(screen.getByTestId('data-table-columns')).toBeVisible())
    fireEvent.click(screen.getByTestId('data-table-columns'))
    fireEvent.click(await screen.findByTestId('data-table-column-province'))
    expect(within(screen.getByTestId('row-1')).getByText('Provincia')).toBeInTheDocument()
    // the columns are not a filter: the count stays
    expect(screen.getByTestId('data-table-filters-toggle')).toHaveTextContent(/^Filtri$/)
  })

  it('shows them in one row with the columns on a desktop', () => {
    vi.stubGlobal('innerWidth', 1440)
    renderTable(props)
    expect(screen.queryByTestId('data-table-filters-toggle')).toBeNull()
    expect(screen.getByTestId('data-table-chip-blocked')).toBeVisible()
    expect(screen.getByTestId('data-table-filter-province')).toBeVisible()
    expect(screen.getByTestId('data-table-columns')).toBeInTheDocument()
  })
})

describe('DataTable states', () => {
  it('loads with skeleton rows under the real headers, then keeps the rows while it reloads', () => {
    const { rerender } = renderTable({ items: [], loading: true, columns: [{ field: 'name', name: 'Nome' }, { field: 'code', name: 'Codice' }] })
    const loading = screen.getByTestId('data-table-loading')
    expect(within(loading).getByRole('columnheader', { name: 'Codice' })).toBeInTheDocument()
    expect(screen.queryByTestId('data-table-empty')).toBeNull()
    expect(screen.queryByTestId('data-table-count')).toBeNull()
    // the box works while loading: the text typed is applied when the rows arrive
    type('bianchi')

    rerender(<DataTable columns={columns} rowProps={rowProps} items={customers} loading />)
    expect(screen.queryByTestId('data-table-loading')).toBeNull()
    expect(screen.getByTestId('data-table-refreshing')).toBeInTheDocument()
    expect(shownIds()).toEqual([3])
  })

  it('shows a load error with "Retry" instead of an empty list, and above the old rows', () => {
    const onRetry = vi.fn()
    const { rerender } = renderTable({ items: [], error: 'Server non raggiungibile', onRetry })
    expect(screen.getByTestId('data-table-error')).toHaveTextContent('Server non raggiungibile')
    expect(screen.queryByTestId('data-table-empty')).toBeNull()
    expect(screen.queryByTestId('data-table-count')).toBeNull()
    fireEvent.click(screen.getByTestId('data-table-retry'))
    expect(onRetry).toHaveBeenCalledTimes(1)

    rerender(<DataTable columns={columns} rowProps={rowProps} items={customers} error />)
    expect(screen.getByTestId('data-table-error')).toHaveTextContent("Impossibile caricare l'elenco")
    expect(screen.queryByTestId('data-table-retry')).toBeNull()
    expect(shownIds()).toEqual([1, 2, 3, 4, 5])
  })

  it('tells "no items" apart from "no results with these filters"', () => {
    const { unmount } = renderTable({ items: [], noItemsMessage: 'Nessuna pesata' })
    expect(screen.getByTestId('data-table-empty')).toHaveTextContent('Nessuna pesata')
    expect(screen.queryByTestId('data-table-no-results')).toBeNull()
    unmount()

    renderTable({ items: customers, noItemsMessage: 'Nessuna pesata' })
    type('Gialli')
    expect(screen.getByTestId('data-table-no-results')).toHaveTextContent('Nessun risultato con questi filtri')
    expect(screen.queryByTestId('data-table-empty')).toBeNull()
    expect(screen.getByTestId('data-table-count')).toHaveTextContent('0 di 5')
    fireEvent.click(screen.getByTestId('data-table-empty-reset'))
    expect(shownIds()).toHaveLength(5)
  })

  it('marks data that is not fresh with its time', () => {
    renderTable({ items: customers, stale: '2026-11-12T13:05:00Z' }) // 14:05 in Rome
    expect(screen.getByTestId('data-table-stale')).toHaveTextContent('Dati delle 14:05')
  })

  it('names its root with the data-test-subj a page gives, data-table otherwise', () => {
    renderUi(<><DataTable columns={columns} items={customers.slice(0, 1)} data-test-subj="queue-archive" /><DataTable columns={columns} items={customers.slice(1, 2)} /></>)
    expect(within(screen.getByTestId('queue-archive')).getByText('Rossi Mario')).toBeInTheDocument()
    expect(within(screen.getByTestId('data-table')).getByText("D'Amico Anna")).toBeInTheDocument()
  })

  it('renders an expanded row under its row', () => {
    renderTable({ items: customers.slice(0, 2), itemIdToExpandedRowMap: { 2: <p data-test-subj="details-2">Dettagli</p> } })
    const details = screen.getByTestId('details-2')
    expect(details.closest('tr').previousElementSibling).toBe(screen.getByTestId('row-2'))
  })

  const expander = { name: 'Mostra i dettagli', isExpander: true, render: (row) => <button type="button" data-test-subj={`toggle-${row.id}`}>›</button> }

  it('reads the name of the expander column out without showing it, and never offers to hide it', () => {
    renderTable({ tableId: 'expandable', items: customers.slice(0, 1), columns: [expander, ...columns, { field: 'province', name: 'Provincia' }] })
    const header = screen.getByRole('columnheader', { name: 'Mostra i dettagli' })
    expect(header.firstElementChild).toHaveClass('mantine-VisuallyHidden-root')
    fireEvent.click(screen.getByTestId('data-table-columns'))
    const chooser = screen.getByTestId('data-table-columns-list')
    expect(within(chooser).getByRole('checkbox', { name: 'Provincia' })).toBeInTheDocument()
    expect(within(chooser).queryByRole('checkbox', { name: 'Mostra i dettagli' })).toBeNull()
  })

  it('never makes the expander the title of a card', () => {
    renderTable({ items: customers.slice(0, 1), columns: [expander, ...columns], cards: true })
    const card = screen.getByTestId('row-1')
    expect(card.querySelector('.mantine-Text-root[data-size="sm"]')).toHaveTextContent('Rossi Mario')
    expect(within(card).getByTestId('toggle-1')).toBeInTheDocument()
    expect(within(card).queryByText('Mostra i dettagli')).toBeNull()
  })
})

describe('DataTable width', () => {
  const rows = [{ id: 1, name: 'Rossi Mario', net_kg: '210.000', occurred_at: '2026-12-29T14:41:00+01:00' }]
  const wideColumns = [
    { field: 'name', name: 'Cliente' },
    { field: 'net_kg', name: 'Netto', dataType: 'number' },
    { field: 'occurred_at', name: 'Data', dataType: 'date' },
  ]
  const props = {
    items: rows,
    columns: wideColumns,
    primaryAction: () => ({ name: 'Assegna', onClick: () => {}, 'data-test-subj': 'row-assign' }),
    actions: [{ name: 'Elimina', onClick: () => {}, 'data-test-subj': 'row-delete' }],
  }

  // jsdom lays nothing out: the table measures `tableWidth` in a box of 600 px
  function laidOut(tableWidth) {
    const observers = []
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback) { observers.push(callback) }
      observe() {}
      disconnect() {}
    })
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function width() { return this.tagName === 'TABLE' ? tableWidth : 0 })
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600)
    return () => act(() => observers.forEach((callback) => callback([])))
  }

  it('puts the primary action and the ⋯ in one last column, numbers and dates on one line', () => {
    renderTable(props)
    expect(screen.getAllByRole('columnheader')).toHaveLength(4)
    const cells = screen.getByTestId('row-1').children
    expect(cells).toHaveLength(4)
    expect(within(cells[3]).getByTestId('row-assign')).toBeInTheDocument()
    expect(within(cells[3]).getByTestId('data-table-row-menu')).toBeInTheDocument()
    expect(cells[1].className).toMatch(/whole/)
    expect(cells[2].className).toMatch(/whole/)
    expect(cells[0].className).not.toMatch(/whole/)
  })

  it('keeps the row actions in view only when the table is wider than its box', () => {
    const measure = laidOut(900)
    renderTable(props)
    measure()
    const last = screen.getByTestId('row-1').lastElementChild
    expect(last.className).toMatch(/end/)
    expect(screen.getAllByRole('columnheader').at(-1).className).toMatch(/end/)
    expect(screen.getByRole('table').parentElement.parentElement).toHaveStyle({ overflowX: 'auto' })
  })

  it('leaves a table that fits as it is', () => {
    const measure = laidOut(600)
    renderTable(props)
    measure()
    expect(screen.getByTestId('row-1').lastElementChild.className).not.toMatch(/end/)
    expect(screen.getByRole('table').parentElement.parentElement).toHaveStyle({ overflowX: 'visible' })
  })
})

describe('DataTable columns', () => {
  const rows = [{ id: 1, name: 'Botte Nord', code: 'T1', capacity: '500' }]
  const threeColumns = [{ field: 'name', name: 'Nome', hideable: false }, { field: 'code', name: 'Codice' }, { field: 'capacity', name: 'Capienza' }]

  it('remembers the hidden columns per table on this device', () => {
    const { unmount } = renderTable({ tableId: 'tanks', columns: threeColumns, items: rows })
    fireEvent.click(screen.getByTestId('data-table-columns'))
    expect(within(screen.getByTestId('data-table-columns-list')).queryByText('Nome')).toBeNull() // not hideable
    fireEvent.click(screen.getByTestId('data-table-column-code'))
    expect(JSON.parse(window.localStorage.getItem('oilmill-table:tanks')).hiddenColumns).toEqual(['code'])
    unmount()

    const second = renderTable({ tableId: 'tanks', columns: threeColumns, items: rows })
    expect(screen.queryByRole('columnheader', { name: /Codice/ })).toBeNull()
    expect(screen.getByRole('columnheader', { name: /Capienza/ })).toBeInTheDocument()
    second.unmount()

    // another table keeps its own choices
    renderTable({ tableId: 'other', columns: threeColumns, items: rows })
    expect(screen.getByRole('columnheader', { name: /Codice/ })).toBeInTheDocument()
  })

  it('starts a column added later with defaultHidden hidden, saved choices or not', () => {
    window.localStorage.setItem('oilmill-table:tanks', JSON.stringify({ hiddenColumns: [], seenColumns: ['code', 'capacity'] }))
    renderTable({ tableId: 'tanks', columns: [...threeColumns, { field: 'lot', name: 'Lotto', defaultHidden: true }], items: rows })
    expect(screen.queryByRole('columnheader', { name: /Lotto/ })).toBeNull()
    fireEvent.click(screen.getByTestId('data-table-columns'))
    fireEvent.click(screen.getByTestId('data-table-column-lot'))
    expect(screen.getByRole('columnheader', { name: /Lotto/ })).toBeInTheDocument()
    expect(JSON.parse(window.localStorage.getItem('oilmill-table:tanks')).seenColumns).toContain('lot')
  })
})

function LocationProbe() {
  const location = useLocation()
  const navigate = useNavigate()
  return (
    <>
      <output data-test-subj="location">{location.search}</output>
      <button type="button" data-test-subj="go" onClick={() => navigate('/tanks?tanks.chips=low&tanks.page=2')}>go</button>
      <button type="button" data-test-subj="go-plain" onClick={() => navigate('/tanks')}>plain</button>
    </>
  )
}

describe('DataTable list state in the address', () => {
  const rows = Array.from({ length: 60 }, (_, index) => ({ id: index + 1, name: `Botte ${String(index + 1).padStart(2, '0')}`, low: index % 2 === 0, province: index < 40 ? 'BA' : 'FG' }))
  const props = {
    tableId: 'tanks',
    urlState: true,
    items: rows,
    initialSort: { field: 'name', direction: 'asc' },
    quickFilters: [{ id: 'low', label: 'Basse', clause: 'is:low' }],
    filters: [provinceFilter],
  }
  const routed = (route, extra = {}) => renderUi(<><DataTable columns={columns} rowProps={rowProps} {...props} {...extra} /><LocationProbe /></>, { route })
  const params = () => new URLSearchParams(screen.getByTestId('location').textContent)

  it('keeps chips, filters, sort and page across a reload, and never the free text by default', async () => {
    const { unmount } = routed('/tanks?new=1')
    type('Rossi Mario RSSMRA80A01H501U')
    type('Botte')
    fireEvent.click(screen.getByTestId('data-table-chip-low'))
    fireEvent.click(screen.getByTestId('data-table-filter-province'))
    fireEvent.click(screen.getByRole('option', { name: 'BA' }))
    fireEvent.click(screen.getByTestId('data-table-sort-name'))
    fireEvent.click(screen.getByTestId('data-table-page-next'))
    await waitFor(() => expect(params().get('tanks.page')).toBe('2'))
    expect(params().get('tanks.chips')).toBe('low')
    expect(params().get('tanks.f.province')).toBe('BA')
    expect(params().get('tanks.sort')).toBe('name:desc')
    expect(params().get('new')).toBe('1') // the page's own parameter stays
    expect(screen.getByTestId('location').textContent).not.toMatch(/Rossi|RSSMRA|Botte/)
    const shown = shownIds()
    const search = screen.getByTestId('location').textContent
    unmount()

    routed(`/tanks${search}`)
    expect(pressed('low')).toBe('true')
    expect(screen.getByTestId('data-table-clause-province')).toHaveTextContent('Provincia: BA')
    expect(box()).toHaveValue('')
    expect(shownIds()).toEqual(shown)
  })

  it('with { text: true } keeps the free text too', async () => {
    const { unmount } = routed('/tanks', { urlState: { text: true } })
    type('Botte 0')
    await waitFor(() => expect(params().get('tanks.q')).toBe('Botte 0'))
    unmount()
    routed('/tanks?tanks.q=Botte+05', { urlState: { text: true } })
    expect(box()).toHaveValue('Botte 05')
    expect(shownIds()).toEqual([5])
  })

  it('ignores chips and filters an old link names but the list does not have', () => {
    routed('/tanks?tanks.chips=gone&tanks.f.secret=x')
    expect(shownIds()).toHaveLength(10)
    expect(screen.getByTestId('data-table-count')).toHaveTextContent('60 elementi')
    expect(screen.queryByTestId('data-table-reset')).toBeNull()
    expect(pressed('low')).toBe('false')
  })

  it('keeps the page from the address through a failed first load', async () => {
    const { rerender } = routed('/tanks?tanks.page=2', { items: [], error: 'Server non raggiungibile' })
    await pastTheDebounce()
    expect(params().get('tanks.page')).toBe('2')
    rerender(<><DataTable columns={columns} rowProps={rowProps} {...props} /><LocationProbe /></>)
    expect(shownIds()[0]).toBe(11)
  })

  it('drops a text a link carries when the list does not keep it', async () => {
    routed('/tanks?tanks.q=Rossi&tanks.chips=low')
    expect(box()).toHaveValue('')
    expect(pressed('low')).toBe('true')
    await waitFor(() => expect(params().has('tanks.q')).toBe(false))
    expect(params().get('tanks.chips')).toBe('low')
  })

  it('follows the address when it changes (back, a link) and goes back to the defaults without parameters', async () => {
    routed('/tanks?tanks.sort=name:desc')
    expect(shownIds()[0]).toBe(60)
    fireEvent.click(screen.getByTestId('go'))
    expect(pressed('low')).toBe('true')
    expect(shownIds()[0]).toBe(21) // odd tanks, ascending, page 2
    fireEvent.click(screen.getByTestId('go-plain'))
    expect(pressed('low')).toBe('false')
    expect(shownIds()[0]).toBe(1)
    await pastTheDebounce()
    expect(screen.getByTestId('location')).toHaveTextContent(/^$/)
  })

  it('keeps the page from the address until the rows have loaded', async () => {
    const { rerender } = routed('/tanks?tanks.page=2', { items: [], loading: true })
    rerender(<><DataTable columns={columns} rowProps={rowProps} {...props} /><LocationProbe /></>)
    expect(shownIds()[0]).toBe(11)
    await pastTheDebounce()
    expect(params().get('tanks.page')).toBe('2')
  })

  it('leaves the address alone without urlState, or outside a router', async () => {
    const { unmount } = routed('/tanks?new=1', { urlState: false })
    fireEvent.click(screen.getByTestId('data-table-chip-low'))
    await pastTheDebounce()
    expect(screen.getByTestId('location')).toHaveTextContent(/^\?new=1$/)
    unmount()

    renderUi(<DataTable columns={columns} rowProps={rowProps} {...props} />, { router: false })
    type('Botte 03')
    expect(shownIds()).toEqual([3])
  })
})

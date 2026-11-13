import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n'
import { writeTouchMode } from '../../hooks/useLayoutMode'
import DataTable, { autoPageSize, parseSearchText } from '../DataTable'

const columns = [{ field: 'name', name: 'Name' }]

function renderTable(props) {
  return render(
    <EuiProvider colorMode="light">
      <DataTable columns={columns} {...props} />
    </EuiProvider>,
  )
}

const rowProps = (item) => ({ 'data-test-subj': `row-${item.id}` })
// ids of the rows on the current page, in the order shown
const shownIds = () => screen.queryAllByTestId(/^row-/).map((row) => Number(row.getAttribute('data-test-subj').slice(4)))
const box = () => screen.getByTestId('data-table-search')
const type = (text) => fireEvent.change(box(), { target: { value: text } })

afterEach(async () => {
  await i18n.changeLanguage('it')
  window.localStorage.clear()
})

describe('DataTable', () => {
  it('shows its default texts in the current language', async () => {
    const { unmount } = renderTable({ items: [] })
    expect(screen.getByText('Nessun elemento')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Cerca...')).toBeInTheDocument()
    unmount()

    await i18n.changeLanguage('en')
    renderTable({ items: [] })
    expect(screen.getByText('No items')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Search...')).toBeInTheDocument()
  })

  it('keeps the texts a page passes in and names the actions column', async () => {
    await i18n.changeLanguage('en')
    renderTable({
      items: [{ id: 1, name: 'Botte Nord' }],
      searchPlaceholder: 'Find tanks',
      noItemsMessage: 'No tanks',
      actions: [{ name: 'Edit', description: 'Edit', type: 'icon', icon: 'pencil', onClick: () => {} }],
    })
    expect(screen.getByPlaceholderText('Find tanks')).toBeInTheDocument()
    expect(screen.getByText('Botte Nord')).toBeInTheDocument()
    expect(screen.getAllByText('Actions').length).toBeGreaterThan(0)
  })
})

describe('DataTable preferences', () => {
  const rows = Array.from({ length: 30 }, (_, index) => ({ id: index + 1, name: `Botte ${index + 1}`, code: `T${index + 1}` }))
  const twoColumns = [{ field: 'name', name: 'Name' }, { field: 'code', name: 'Code' }]

  it('fits the page size to the window and offers 25/50/100/150', async () => {
    expect(autoPageSize(900)).toBe(12)
    expect(autoPageSize(300)).toBe(10) // never fewer than 10 rows
    render(<EuiProvider colorMode="light"><DataTable columns={twoColumns} items={rows} /></EuiProvider>)
    fireEvent.click(screen.getByTestId('tablePaginationPopoverButton'))
    for (const size of [25, 50, 100, 150]) {
      expect(await screen.findByTestId(`tablePagination-${size}-rows`)).toBeInTheDocument()
    }
  })

  it("survives text that is not query syntax (D'Amico, a comma, an open quote)", () => {
    const typed = []
    render(<EuiProvider colorMode="light"><DataTable columns={twoColumns} items={rows} onSearchChange={(q) => typed.push(q)} /></EuiProvider>)
    const box = screen.getByTestId('data-table-search')
    for (const text of ["D'Amico", 'via roma, 1', '"abc']) {
      fireEvent.change(box, { target: { value: text } })
      fireEvent.keyUp(box, { key: 'Enter' })
    }
    // still rendered (the controlled query used to throw and take the app down)
    expect(screen.getByTestId('data-table-search')).toBeInTheDocument()
    expect(typed).not.toContain('"abc')
  })

  it('remembers the hidden columns per table on this device', async () => {
    window.localStorage.clear()
    const { unmount } = render(<EuiProvider colorMode="light"><DataTable tableId="tanks" columns={twoColumns} items={rows} /></EuiProvider>)
    expect(screen.getAllByText('Code').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByTestId('data-table-columns'))
    fireEvent.click(await screen.findByTestId('data-table-column-code'))
    expect(JSON.parse(window.localStorage.getItem('oilmill-table:tanks')).hiddenColumns).toEqual(['code'])
    unmount()

    render(<EuiProvider colorMode="light"><DataTable tableId="tanks" columns={twoColumns} items={rows} /></EuiProvider>)
    expect(screen.queryAllByRole('columnheader', { name: /Code/ })).toHaveLength(0)
    expect(screen.getAllByRole('columnheader', { name: /Name/ }).length).toBeGreaterThan(0)
  })

  it('takes a search from outside and reports the typed one', () => {
    const typed = []
    render(<EuiProvider colorMode="light"><DataTable columns={twoColumns} items={rows} searchQuery="Botte 7" onSearchChange={(q) => typed.push(q)} /></EuiProvider>)
    expect(screen.getByTestId('data-table-search')).toHaveValue('Botte 7')
    expect(screen.getByText('Botte 7')).toBeInTheDocument()
    expect(screen.queryByText('Botte 8')).not.toBeInTheDocument()
    fireEvent.change(screen.getByTestId('data-table-search'), { target: { value: 'T9' } })
    fireEvent.keyUp(screen.getByTestId('data-table-search'), { key: 'Enter' })
    expect(typed.at(-1)).toBe('T9')
  })
})

// Customers as the Phase 1 page filtered them with its EuiButtonGroup (CustomersPage.jsx
// QUALITY_FILTERS): the chips must show exactly the same rows. Non-trivial predicates become
// booleans computed on the items (fase-2-ux-offline.md §2.3).
const QUALITY_FILTERS = [
  { key: 'all', predicate: () => true },
  { key: 'missing_fiscal', predicate: (customer) => !(customer.tax_code || customer.vat_number) },
  { key: 'missing_mobile', predicate: (customer) => !customer.mobile },
  { key: 'missing_email', predicate: (customer) => !customer.email },
  { key: 'needs_correction', predicate: (customer) => Boolean(customer.data_quality?.needs_correction) },
]
const customers = [
  { id: 1, name: 'Rossi Mario', tax_code: 'RSSMRA80A01H501U', vat_number: '', mobile: '3331234567', email: 'mario@example.com', data_quality: { needs_correction: false } },
  { id: 2, name: "D'Amico Anna", tax_code: '', vat_number: '', mobile: '', email: 'anna@example.com', data_quality: { needs_correction: true } },
  { id: 3, name: 'Bianchi Luca', tax_code: '', vat_number: '01234567890', mobile: '3349876543', email: '', data_quality: null },
  { id: 4, name: 'Verdi Sara', tax_code: '', vat_number: '', mobile: '', email: '', data_quality: { needs_correction: false } },
  { id: 5, name: 'Neri Paolo', tax_code: 'NREPLA70B02F205X', vat_number: '', mobile: '', email: 'paolo@example.com' },
]
const customerItems = customers.map((customer) => ({
  ...customer,
  missing_fiscal: !(customer.tax_code || customer.vat_number),
  missing_mobile: !customer.mobile,
  missing_email: !customer.email,
  needs_correction: Boolean(customer.data_quality?.needs_correction),
}))
const qualityChips = [
  { id: 'all', label: 'Tutti', clause: null },
  { id: 'missing_fiscal', label: 'Senza CF/P.IVA', clause: 'is:missing_fiscal' },
  { id: 'missing_mobile', label: 'Senza cellulare', clause: 'is:missing_mobile' },
  { id: 'missing_email', label: 'Senza email', clause: 'is:missing_email' },
  { id: 'needs_correction', label: 'Da correggere', clause: 'is:needs_correction' },
]

describe('DataTable quick filters', () => {
  it('show the same rows as the EuiButtonGroup they replace, one chip at a time', () => {
    renderTable({ items: customerItems, quickFilters: qualityChips, rowProps })
    for (const filter of QUALITY_FILTERS) {
      fireEvent.click(screen.getByTestId(`data-table-chip-${filter.key}`))
      expect(shownIds()).toEqual(customers.filter(filter.predicate).map((customer) => customer.id))
      for (const other of QUALITY_FILTERS) {
        expect(screen.getByTestId(`data-table-chip-${other.key}`)).toHaveAttribute('aria-pressed', String(other.key === filter.key))
      }
    }
  })

  it('count their rows, put their clause in the search and in the summary, and come off again', () => {
    renderTable({ items: customerItems, quickFilters: qualityChips, rowProps })
    // counts computed on the items (no count given by the page)
    expect(within(screen.getByTestId('data-table-chip-missing_email')).getByText('2')).toBeInTheDocument()
    expect(within(screen.getByTestId('data-table-chip-all')).getByText('5')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('data-table-chip-missing_email'))
    expect(box()).toHaveValue('is:missing_email')
    expect(screen.getByTestId('data-table-clause-missing_email')).toHaveTextContent('Senza email')
    // the chip is a clause of the query: typed text adds to it
    type('is:missing_email Verdi')
    expect(shownIds()).toEqual([4])
    expect(screen.getByTestId('data-table-chip-missing_email')).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByTestId('data-table-chip-missing_email'))
    expect(box()).toHaveValue('Verdi')
    expect(screen.getByTestId('data-table-chip-all')).toHaveAttribute('aria-pressed', 'true')
    expect(shownIds()).toEqual([4])
  })

  it('combine with multi, and a count from the page wins over the local one', () => {
    renderTable({
      items: customerItems,
      quickFilters: [
        { id: 'missing_mobile', label: 'Senza cellulare', clause: 'is:missing_mobile', count: 120 },
        { id: 'missing_email', label: 'Senza email', clause: 'is:missing_email', count: null },
      ],
      quickFiltersMulti: true,
      rowProps,
    })
    expect(within(screen.getByTestId('data-table-chip-missing_mobile')).getByText('120')).toBeInTheDocument()
    expect(within(screen.getByTestId('data-table-chip-missing_email')).queryByText(/^\d+$/)).toBeNull()
    fireEvent.click(screen.getByTestId('data-table-chip-missing_mobile'))
    fireEvent.click(screen.getByTestId('data-table-chip-missing_email'))
    expect(shownIds()).toEqual([4]) // no mobile AND no email
    expect(screen.getByTestId('data-table-chip-missing_mobile')).toHaveAttribute('aria-pressed', 'true')
  })

  it('replace the value a single-choice filter set on the same field', () => {
    const weighings = [
      { id: 1, name: 'A', status_key: 'validated' },
      { id: 2, name: 'B', status_key: 'unvalidated' },
      { id: 3, name: 'C', status_key: 'no_customer' },
    ]
    renderTable({
      items: weighings,
      rowProps,
      searchQuery: 'status_key:validated',
      quickFilters: [{ id: 'unvalidated', label: 'Da validare', clause: 'status_key:unvalidated' }],
    })
    expect(shownIds()).toEqual([1])
    fireEvent.click(screen.getByTestId('data-table-chip-unvalidated'))
    expect(shownIds()).toEqual([2])
    expect(box()).toHaveValue('status_key:unvalidated')
  })

  it('match the values of chip and filter fields exactly: "validated" is not "unvalidated"', () => {
    const weighings = [
      { id: 1, name: 'Rossi', status_key: 'validated', province: 'BA' },
      { id: 2, name: 'Rossetti', status_key: 'unvalidated', province: 'BAT' },
    ]
    renderTable({
      items: weighings,
      rowProps,
      filters: [{ type: 'field_value_selection', field: 'province', name: 'Provincia', multiSelect: false, options: [{ value: 'BA' }, { value: 'BAT' }] }],
      quickFilters: [{ id: 'validated', label: 'Validate', clause: 'status_key:validated' }],
    })
    expect(within(screen.getByTestId('data-table-chip-validated')).getByText('1')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('data-table-chip-validated'))
    expect(shownIds()).toEqual([1])
    type('province:BA')
    expect(shownIds()).toEqual([1])
    // a field nobody offers as a filter keeps EUI's "contains"
    type('name:Ross')
    expect(shownIds()).toEqual([1, 2])
  })
})

describe('DataTable summary and reset', () => {
  const statusFilter = [{
    type: 'field_value_selection',
    field: 'status_key',
    name: 'Stato',
    multiSelect: false,
    options: [{ value: 'validated', name: 'Validate' }, { value: 'unvalidated', name: 'Da validare' }],
  }]
  const weighings = [
    { id: 1, name: 'Rossi', status_key: 'validated', missing_email: false },
    { id: 2, name: 'Rossi', status_key: 'unvalidated', missing_email: true },
    { id: 3, name: 'Bianchi', status_key: 'unvalidated', missing_email: true },
    { id: 4, name: 'Verdi', status_key: 'validated', missing_email: true },
  ]

  it('counts "n of m", names the active filters and resets text, chips and filters at once', () => {
    renderTable({
      items: weighings,
      rowProps,
      filters: statusFilter,
      quickFilters: [{ id: 'missing_email', label: 'Senza email', clause: 'is:missing_email' }],
    })
    expect(screen.getByTestId('data-table-count')).toHaveTextContent('4 elementi')
    expect(screen.queryByTestId('data-table-reset')).toBeNull()

    type('status_key:unvalidated Rossi')
    fireEvent.click(screen.getByTestId('data-table-chip-missing_email'))
    expect(shownIds()).toEqual([2])
    expect(screen.getByTestId('data-table-count')).toHaveTextContent('1 di 4')
    // the filter's own label, not the raw clause
    expect(screen.getByTestId('data-table-clause-status_key')).toHaveTextContent('Stato: Da validare')
    expect(screen.getByTestId('data-table-clause-missing_email')).toHaveTextContent('Senza email')

    // one clause off from its badge
    fireEvent.click(within(screen.getByTestId('data-table-clause-status_key')).getByRole('button'))
    expect(shownIds()).toEqual([2])
    expect(box()).toHaveValue('Rossi is:missing_email')

    fireEvent.click(screen.getByTestId('data-table-reset'))
    expect(box()).toHaveValue('')
    expect(shownIds()).toEqual([1, 2, 3, 4])
    expect(screen.getByTestId('data-table-count')).toHaveTextContent('4 elementi')
    expect(screen.queryByTestId('data-table-reset')).toBeNull()
    expect(screen.getByTestId('data-table-chip-missing_email')).toHaveAttribute('aria-pressed', 'false')
  })

  it('tells "no items" apart from "no results with these filters"', async () => {
    const { unmount } = renderTable({ items: [], noItemsMessage: 'Nessuna pesata' })
    expect(screen.getByText('Nessuna pesata')).toBeInTheDocument()
    expect(screen.queryByTestId('data-table-no-results')).toBeNull()
    unmount()

    renderTable({ items: weighings, rowProps, noItemsMessage: 'Nessuna pesata' })
    type('Gialli')
    expect(screen.getByTestId('data-table-no-results')).toHaveTextContent('Nessun risultato con questi filtri')
    expect(screen.queryByText('Nessuna pesata')).toBeNull()
    expect(screen.getByTestId('data-table-count')).toHaveTextContent('0 di 4')
    fireEvent.click(screen.getByTestId('data-table-empty-reset'))
    expect(shownIds()).toEqual([1, 2, 3, 4])

    await i18n.changeLanguage('en')
    type('Gialli')
    expect(screen.getByTestId('data-table-no-results')).toHaveTextContent('No results with these filters')
    expect(screen.getByTestId('data-table-count')).toHaveTextContent('0 of 4')
  })

  it('shows a load error with "Retry" instead of an empty list, and the old rows under it', () => {
    const onRetry = vi.fn()
    const { rerender } = renderTable({ items: [], error: 'Server non raggiungibile', onRetry, rowProps })
    expect(screen.getByTestId('data-table-error')).toHaveTextContent('Server non raggiungibile')
    expect(screen.queryByText('Nessun elemento')).toBeNull()
    expect(screen.queryByTestId('data-table-count')).toBeNull()
    fireEvent.click(screen.getByTestId('data-table-retry'))
    expect(onRetry).toHaveBeenCalledTimes(1)

    rerender(<EuiProvider colorMode="light"><DataTable columns={columns} items={weighings} error rowProps={rowProps} /></EuiProvider>)
    expect(screen.getByTestId('data-table-error')).toHaveTextContent("Impossibile caricare l'elenco")
    expect(screen.queryByTestId('data-table-retry')).toBeNull()
    expect(shownIds()).toEqual([1, 2, 3, 4])
  })

  it('marks data that is not fresh with its time', () => {
    renderTable({ items: weighings, stale: '2026-11-12T13:05:00Z' }) // 14:05 in Rome
    expect(screen.getByTestId('data-table-stale')).toHaveTextContent('Dati delle 14:05')
  })
})

describe('DataTable pagination and selection', () => {
  const rows = Array.from({ length: 30 }, (_, index) => ({ id: index + 1, name: `Botte ${String(index + 1).padStart(2, '0')}` }))

  it('stays on its page when the items arrive again as a new array (polling)', () => {
    const { rerender } = renderTable({ items: rows, rowProps })
    const pageSize = shownIds().length
    fireEvent.click(screen.getByTestId('pagination-button-1'))
    const secondPage = shownIds()
    expect(secondPage[0]).toBe(pageSize + 1)

    rerender(<EuiProvider colorMode="light"><DataTable columns={columns} items={rows.map((row) => ({ ...row }))} rowProps={rowProps} /></EuiProvider>)
    expect(shownIds()).toEqual(secondPage)

    // a new search starts again from the first page
    type('Botte')
    expect(shownIds()[0]).toBe(1)
  })

  it('has no selection without bulk actions, even when asked for one', () => {
    const { unmount } = renderTable({ items: rows, rowProps })
    expect(screen.queryByTestId('checkboxSelectAll')).toBeNull()
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
    unmount()

    const second = renderTable({ items: rows, rowProps, selectable: true, bulkActions: [] })
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
    second.unmount()

    renderTable({ items: rows, rowProps, bulkActions: [{ name: 'Elimina', onClick: () => {} }] })
    expect(screen.getAllByRole('checkbox').length).toBeGreaterThan(1)
  })

  it('acts in bulk only on the selected rows the search still shows', () => {
    const onDelete = vi.fn()
    renderTable({ items: rows.slice(0, 5), rowProps, bulkActions: [{ name: 'Elimina', 'data-test-subj': 'bulk-delete', onClick: onDelete }] })
    fireEvent.click(screen.getByTestId('checkboxSelectRow-1'))
    fireEvent.click(screen.getByTestId('checkboxSelectRow-2'))
    expect(screen.getByTestId('bulk-delete')).toHaveTextContent('Elimina (2)')
    type('Botte 02')
    fireEvent.click(screen.getByTestId('bulk-delete'))
    expect(onDelete.mock.calls[0][0].map((row) => row.id)).toEqual([2])
  })

  it('disables a bulk action with its reason written under it, keeping its data-test-subj', () => {
    const onDelete = vi.fn()
    const onExport = vi.fn()
    renderTable({
      items: rows.slice(0, 5),
      rowProps,
      bulkActions: [
        { name: 'Elimina', 'data-test-subj': 'bulk-delete', onClick: onDelete, disabled: true, disabledReason: 'Non disponibile offline' },
        { name: 'Esporta', 'data-test-subj': 'bulk-export', onClick: onExport, enabled: (selected) => selected.length < 2, disabledReason: (selected) => `Al massimo 1, scelte ${selected.length}` },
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

describe('DataTable sorting', () => {
  it('sorts decimal strings from the API as numbers, and ISO dates as instants', () => {
    const weighings = [
      { id: 1, net_kg: '1000.000', at: '2026-10-25T02:30:00+02:00' }, // 00:30 UTC
      { id: 2, net_kg: '250.500', at: '2026-10-25T02:10:00+01:00' }, // 01:10 UTC
      { id: 3, net_kg: '999.500', at: '2026-10-24T23:00:00Z' },
    ]
    const typed = [{ field: 'net_kg', name: 'Netto', dataType: 'number' }, { field: 'at', name: 'Data', dataType: 'date' }]
    const { unmount } = renderTable({ items: weighings, columns: typed, rowProps, initialSort: { field: 'net_kg', direction: 'asc' } })
    expect(shownIds()).toEqual([2, 3, 1]) // 250,5 · 999,5 · 1.000 (as text: 1000 · 250.5 · 999.5)
    unmount()

    const second = renderTable({ items: weighings, columns: typed, rowProps, initialSort: { field: 'net_kg', direction: 'desc' } })
    expect(shownIds()).toEqual([1, 3, 2])
    second.unmount()

    // across the DST change the text order (02:10 before 02:30) is wrong
    renderTable({ items: weighings, columns: typed, rowProps, initialSort: { field: 'at', direction: 'asc' } })
    expect(shownIds()).toEqual([3, 1, 2])
  })

  it('keeps a sort function or sortable: false that the page sets', () => {
    const rows = [{ id: 1, n: '2' }, { id: 2, n: '10' }]
    renderTable({ items: rows, rowProps, columns: [{ field: 'n', name: 'N', dataType: 'number', sortable: (row) => -Number(row.n) }], initialSort: { field: 'n', direction: 'asc' } })
    expect(shownIds()).toEqual([2, 1])
  })
})

describe('DataTable on a phone', () => {
  const rows = [{ id: 1, name: 'Rossi Mario', status: 'Da validare' }, { id: 2, name: 'Bianchi Luca', status: 'Validata' }]
  const cardColumns = [{ field: 'name', name: 'Cliente', mobileOptions: { header: false, enlarge: true } }, { field: 'status', name: 'Stato' }]
  const validate = { name: 'Valida', icon: 'check', 'data-test-subj': 'row-validate' }

  it('turns rows into cards with the primary action as a full-width button', () => {
    const onValidate = vi.fn()
    renderTable({
      items: rows,
      columns: cardColumns,
      rowProps,
      cards: true,
      primaryAction: (row) => (row.status === 'Da validare' ? { ...validate, onClick: onValidate } : null),
    })
    // the card shows the column name next to the value (EUI mobile header), no table header row
    expect(document.querySelector('.euiTableHeaderMobile')).not.toBeNull()
    expect(within(screen.getByTestId('row-2')).getByText('Stato')).toBeInTheDocument()
    const button = screen.getByTestId('row-validate')
    expect(screen.getAllByTestId('row-validate')).toHaveLength(1) // only where it applies
    expect(button.closest('.euiButton')?.className ?? button.className).toMatch(/fullWidth/)
    fireEvent.click(button)
    expect(onValidate).toHaveBeenCalledWith(rows[0])
  })

  it('is a table on a desktop and cards on a phone by itself (useLayoutMode)', () => {
    const { unmount } = renderTable({ items: rows, columns: cardColumns, rowProps })
    expect(document.querySelector('.euiTableHeaderMobile')).toBeNull()
    unmount()

    vi.stubGlobal('innerWidth', 500) // EUI breakpoint xs: a phone
    renderTable({ items: rows, columns: cardColumns, rowProps })
    expect(document.querySelector('.euiTableHeaderMobile')).not.toBeNull()
  })

  it('makes touch targets at least 48 px in touch mode', () => {
    writeTouchMode('on')
    renderTable({ items: rows, columns: cardColumns, rowProps, primaryAction: () => ({ ...validate, onClick: () => {} }), quickFilters: [{ id: 'x', label: 'X', clause: 'is:x' }] })
    expect(getComputedStyle(screen.getAllByTestId('row-validate')[0]).minHeight).toBe('48px')
    expect(getComputedStyle(screen.getByTestId('data-table-chip-x')).minHeight).toBe('48px')
    expect(getComputedStyle(box()).height).toBe('48px')
  })
})

describe('DataTable search modes', () => {
  const rows = [{ id: 1, name: 'Rossi Mario', status_key: 'validated' }, { id: 2, name: 'Bianchi Luca', status_key: 'unvalidated' }]

  it("with searchMode 'server' leaves the free text to the page and still applies the chips", () => {
    vi.useFakeTimers()
    try {
      const onQueryChange = vi.fn()
      renderTable({
        items: rows,
        rowProps,
        searchMode: 'server',
        onQueryChange,
        quickFilters: [{ id: 'unvalidated', label: 'Da validare', clause: 'status_key:unvalidated' }],
      })
      type('Verdi')
      // the server answers later: the table does not empty itself in the meantime
      expect(shownIds()).toEqual([1, 2])
      expect(onQueryChange).not.toHaveBeenCalled()
      act(() => { vi.advanceTimersByTime(299) })
      expect(onQueryChange).not.toHaveBeenCalled()
      act(() => { vi.advanceTimersByTime(1) })
      expect(onQueryChange).toHaveBeenCalledTimes(1)
      expect(onQueryChange.mock.calls[0][0]).toMatchObject({ text: 'Verdi', clauses: [] })

      fireEvent.click(screen.getByTestId('data-table-chip-unvalidated'))
      expect(shownIds()).toEqual([2])
      act(() => { vi.advanceTimersByTime(300) })
      expect(onQueryChange.mock.calls.at(-1)[0]).toMatchObject({
        text: 'Verdi',
        clauses: [{ type: 'field', field: 'status_key', value: 'unvalidated' }],
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it("with searchMode 'local' filters the text in memory, and the box's clear button empties it", () => {
    renderTable({ items: rows, rowProps })
    type('Bianchi')
    expect(shownIds()).toEqual([2])
    fireEvent.click(screen.getByTestId('clearSearchButton'))
    expect(box()).toHaveValue('')
    expect(shownIds()).toEqual([1, 2])
  })

  it('searches text with a colon (10:30) as text unless the field is one of the table', () => {
    const weighings = [
      { id: 1, name: 'Rossi', occurred_at: '2026-11-12T10:30:00', status_key: 'validated' },
      { id: 2, name: 'Bianchi', occurred_at: '2026-11-12T11:00:00', status_key: 'unvalidated' },
    ]
    renderTable({ items: weighings, rowProps, columns: [{ field: 'name', name: 'Cliente' }, { field: 'occurred_at', name: 'Ora' }], filters: [{ type: 'field_value_selection', field: 'status_key', name: 'Stato', options: [{ value: 'validated' }] }] })
    type('10:30')
    expect(shownIds()).toEqual([1])
    expect(screen.queryByTestId('data-table-clause-10')).toBeNull() // a word, not a filter
    type('status_key:unvalidated 11:00')
    expect(shownIds()).toEqual([2])
    expect(screen.getByTestId('data-table-clause-status_key')).toBeInTheDocument()
    const known = new Set(['name'])
    expect(parseSearchText('name:Rossi 10:30 -x:y', known).ast.clauses).toEqual([
      expect.objectContaining({ type: 'field', field: 'name', value: 'Rossi' }),
      expect.objectContaining({ type: 'term', value: '10:30', match: 'must' }),
      expect.objectContaining({ type: 'term', value: 'x:y', match: 'must_not' }),
    ])
  })

  it("finds names with an apostrophe (D'Amico) instead of rejecting the text", () => {
    const typed = []
    renderTable({ items: customerItems, rowProps, onSearchChange: (text) => typed.push(text) })
    type("D'Amico")
    expect(shownIds()).toEqual([2])
    expect(box()).not.toHaveAttribute('aria-invalid', 'true')
    expect(typed.at(-1)).toBe("D'Amico")
    // half-typed syntax waits for the rest: the box is invalid, the last valid search stays
    type('"Rossi')
    expect(shownIds()).toEqual([2])
    expect(typed).not.toContain('"Rossi')
    expect(parseSearchText('"Rossi')).toBeNull()
    expect(parseSearchText('via roma, 1 status_key:x').ast.getFieldClauses('status_key')).toHaveLength(1)
  })
})

// The two search bugs seen in the E2E of the SSO work (users.spec.js "searchFor").
describe('DataTable search box', () => {
  const users = [
    { id: 1, name: 'admin' },
    { id: 2, name: 'e2e.admin' },
    { id: 3, name: 'e2e.office' },
    { id: 4, name: 'e2e.viewer' },
  ]
  const resetPassword = vi.fn()
  const actionColumns = [{ field: 'name', name: 'Utente' }, {
    name: 'Azioni',
    render: (user) => <button type="button" data-test-subj={`reset-${user.id}`} onClick={() => resetPassword(user.id)}>Reimposta</button>,
  }]

  it('applies text that arrives without key events at once, so the next click on a row is not lost', () => {
    // A paste, dictation or Playwright's fill() fires only `input`: the old box filtered at the
    // blur, i.e. on the mousedown of the next click, and the rows moved under the pointer.
    renderTable({ items: users, columns: actionColumns, rowProps })
    fireEvent.input(box(), { target: { value: 'e2e.viewer' } })
    expect(shownIds()).toEqual([4])

    const button = screen.getByTestId('reset-4')
    fireEvent.mouseDown(button)
    fireEvent.blur(box())
    box().dispatchEvent(new Event('change', { bubbles: true })) // what the browser sends on blur
    expect(button.isConnected).toBe(true) // the row was not re-rendered under the pointer
    fireEvent.click(button)
    expect(resetPassword).toHaveBeenCalledWith(4)
  })

  it('keeps and applies a query typed while the list is loading', () => {
    const { rerender } = renderTable({ items: [], loading: true, rowProps })
    // the box is the real one while loading (it used to be a disabled copy without test subject)
    expect(box()).toBeEnabled()
    expect(screen.getByTestId('data-table-loading')).toBeInTheDocument()
    type('e2e.office')
    rerender(<EuiProvider colorMode="light"><DataTable columns={columns} items={users} rowProps={rowProps} /></EuiProvider>)
    expect(box()).toHaveValue('e2e.office')
    expect(shownIds()).toEqual([3])

    // a reload with no rows yet (dates changed, a server search) keeps the typed query too
    rerender(<EuiProvider colorMode="light"><DataTable columns={columns} items={[]} loading rowProps={rowProps} /></EuiProvider>)
    rerender(<EuiProvider colorMode="light"><DataTable columns={columns} items={users} rowProps={rowProps} /></EuiProvider>)
    expect(box()).toHaveValue('e2e.office')
    expect(shownIds()).toEqual([3])
  })
})

function LocationProbe() {
  const location = useLocation()
  const navigate = useNavigate()
  return (
    <>
      <output data-test-subj="location">{location.search}</output>
      {/* a link or "back" to the same page with another state */}
      <button type="button" data-test-subj="go" onClick={() => navigate('/tanks?tanks.q=Botte+05')}>go</button>
      <button type="button" data-test-subj="go-plain" onClick={() => navigate('/tanks')}>plain</button>
    </>
  )
}

function renderRouted(entry, props) {
  return render(
    <EuiProvider colorMode="light">
      <MemoryRouter initialEntries={[entry]}>
        <DataTable columns={columns} {...props} />
        <LocationProbe />
      </MemoryRouter>
    </EuiProvider>,
  )
}

describe('DataTable list state in the address', () => {
  const rows = Array.from({ length: 30 }, (_, index) => ({ id: index + 1, name: `Botte ${String(index + 1).padStart(2, '0')}`, low: index % 2 === 0 }))
  const props = { tableId: 'tanks', urlState: true, items: rows, rowProps, initialSort: { field: 'name', direction: 'asc' }, quickFilters: [{ id: 'low', label: 'Basse', clause: 'is:low' }] }
  const params = () => new URLSearchParams(screen.getByTestId('location').textContent)
  // tank movements carry no personal data: this list may keep its free text in the address
  const withText = { ...props, urlState: { text: true } }

  it('keeps only chips, filters, sort and page by default: typed names never reach the address', async () => {
    const { unmount } = renderRouted('/tanks', props)
    type('Rossi Mario RSSMRA80A01H501U')
    fireEvent.click(screen.getByTestId('data-table-chip-low'))
    await waitFor(() => expect(params().get('tanks.q')).toBe('is:low'))
    expect(screen.getByTestId('location').textContent).not.toMatch(/Rossi|RSSMRA/)
    unmount()

    // and a link that carries text does not put it in the box either
    renderRouted('/tanks?tanks.q=Rossi+is:low', props)
    expect(box()).toHaveValue('is:low')
    expect(screen.getByTestId('data-table-chip-low')).toHaveAttribute('aria-pressed', 'true')
  })

  it('with urlState.text writes search, chips, sort and page and reads them back after a reload', async () => {
    const { unmount } = renderRouted('/tanks?new=1', withText)
    type('Botte')
    fireEvent.click(screen.getByTestId('data-table-chip-low'))
    fireEvent.click(screen.getByTestId('pagination-button-1'))
    await waitFor(() => expect(params().get('tanks.page')).toBe('2'))
    expect(params().get('tanks.q')).toBe('Botte is:low')
    expect(params().get('new')).toBe('1') // the page's own parameter stays
    expect(params().has('tanks.sort')).toBe(false) // the default sort needs no parameter
    const shown = shownIds()
    const search = screen.getByTestId('location').textContent
    unmount()

    renderRouted(`/tanks${search}`, withText)
    expect(box()).toHaveValue('Botte is:low')
    expect(screen.getByTestId('data-table-chip-low')).toHaveAttribute('aria-pressed', 'true')
    expect(shownIds()).toEqual(shown)
  })

  it('applies a sort from the address and follows the address when it changes (back, a link)', async () => {
    renderRouted('/tanks?tanks.sort=name:desc', withText)
    expect(shownIds()[0]).toBe(30)

    fireEvent.click(screen.getByTestId('go'))
    expect(box()).toHaveValue('Botte 05')
    expect(shownIds()).toEqual([5])

    // the same page without parameters (the menu entry): back to the defaults
    fireEvent.click(screen.getByTestId('go-plain'))
    expect(box()).toHaveValue('')
    expect(shownIds()[0]).toBe(1)
    await new Promise((resolve) => { setTimeout(resolve, 350) })
    expect(screen.getByTestId('location')).toHaveTextContent(/^$/)
  })

  it('sorts from a column header into the address', async () => {
    renderRouted('/tanks', props)
    // the first header button is the visible sticky copy of the header, the second the table's
    const [sortButton] = screen.getAllByTestId('tableHeaderSortButton')
    fireEvent.click(sortButton)
    expect(shownIds()[0]).toBe(30)
    await waitFor(() => expect(params().get('tanks.sort')).toBe('name:desc'))
  })

  it('keeps the page from the address until the rows have loaded', async () => {
    const { rerender } = renderRouted('/tanks?tanks.page=2', { ...props, items: [], loading: true })
    rerender(
      <EuiProvider colorMode="light">
        <MemoryRouter initialEntries={['/tanks?tanks.page=2']}>
          <DataTable columns={columns} {...props} />
          <LocationProbe />
        </MemoryRouter>
      </EuiProvider>,
    )
    expect(shownIds()[0]).toBeGreaterThan(1)
    await new Promise((resolve) => { setTimeout(resolve, 350) })
    expect(params().get('tanks.page')).toBe('2')
  })

  it('leaves the address alone without urlState', async () => {
    renderRouted('/tanks?new=1', { ...props, urlState: false })
    type('Botte 03')
    expect(shownIds()).toEqual([3])
    await new Promise((resolve) => { setTimeout(resolve, 350) })
    expect(screen.getByTestId('location')).toHaveTextContent(/^\?new=1$/)
  })

  it('still works with urlState outside a router (no address to keep)', () => {
    renderTable({ tableId: 'tanks', urlState: true, items: rows, rowProps })
    type('Botte 03')
    expect(shownIds()).toEqual([3])
  })
})

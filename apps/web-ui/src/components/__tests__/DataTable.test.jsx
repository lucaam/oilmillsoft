import { render, screen } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { fireEvent } from '@testing-library/react'
import DataTable, { autoPageSize } from '../DataTable'

const columns = [{ field: 'name', name: 'Name' }]

function renderTable(props) {
  return render(
    <EuiProvider colorMode="light">
      <DataTable columns={columns} {...props} />
    </EuiProvider>,
  )
}

afterEach(async () => {
  await i18n.changeLanguage('it')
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

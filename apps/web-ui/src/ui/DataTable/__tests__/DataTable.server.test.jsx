import { useState } from 'react'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'
import { DataTable } from '../..'

// A list the server pages and sorts: one page of `rows` at a time, in the order asked for.
const ALL = Array.from({ length: 60 }, (_, index) => ({ id: index + 1, name: `Botte ${String(index + 1).padStart(2, '0')}`, kind: index % 2 ? 'steel' : 'glass' }))
const columns = [
  { field: 'name', name: 'Nome', sortable: true },
  { field: 'kind', name: 'Tipo' },
]
const rowProps = (row) => ({ 'data-test-subj': `row-${row.id}` })
const shownIds = () => screen.queryAllByTestId(/^row-\d+$/).map((row) => Number(row.getAttribute('data-test-subj').slice(4)))

function ServerList({ rows = ALL, total, pageSize = 25, onPaging, onSort, loading = false, ...props }) {
  const [paging, setPaging] = useState({ pageIndex: 0, pageSize })
  const [sort, setSort] = useState(null)
  const ordered = sort ? [...rows].sort((a, b) => a.name.localeCompare(b.name) * (sort.direction === 'desc' ? -1 : 1)) : rows
  const items = ordered.slice(paging.pageIndex * paging.pageSize, (paging.pageIndex + 1) * paging.pageSize)
  return (
    <DataTable
      columns={columns}
      rowProps={rowProps}
      items={items}
      loading={loading}
      pagination={{ total: total ?? rows.length, ...paging, onChange: (next) => { onPaging?.(next); setPaging(next) } }}
      sort={sort}
      onSortChange={(next) => { onSort?.(next); setSort(next) }}
      {...props}
    />
  )
}

afterEach(() => {
  cleanup()
  window.localStorage.clear()
})

describe('DataTable with server pages', () => {
  it('shows the page it gets as it is and asks for the others', () => {
    const onPaging = vi.fn()
    renderUi(<ServerList onPaging={onPaging} />)
    expect(shownIds()).toEqual(ALL.slice(0, 25).map((row) => row.id)) // not cut to the 10 rows that fit
    expect(onPaging).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('data-table-page-3'))
    expect(onPaging).toHaveBeenLastCalledWith({ pageIndex: 2, pageSize: 25 })
    expect(shownIds()).toEqual(ALL.slice(50).map((row) => row.id))
    expect(screen.getByTestId('data-table-page-3')).toHaveAttribute('aria-current', 'page')
  })

  it('never filters one page in the browser: the query goes to the page, from the first page', () => {
    vi.useFakeTimers()
    try {
      const onPaging = vi.fn()
      const onQueryChange = vi.fn()
      renderUi(<ServerList onPaging={onPaging} onQueryChange={onQueryChange} quickFilters={[{ id: 'glass', label: 'Vetro', clause: 'kind:glass' }]} />)
      expect(within(screen.getByTestId('data-table-chip-glass')).queryByText(/^\d+$/)).toBeNull() // no count from one page
      fireEvent.click(screen.getByTestId('data-table-page-2'))
      fireEvent.change(screen.getByTestId('data-table-search'), { target: { value: 'nessuna' } })
      fireEvent.click(screen.getByTestId('data-table-chip-glass'))
      expect(shownIds()).toHaveLength(25)
      expect(onPaging).toHaveBeenLastCalledWith({ pageIndex: 0, pageSize: 25 })
      act(() => { vi.advanceTimersByTime(300) })
      expect(onQueryChange).toHaveBeenLastCalledWith({ text: 'nessuna', chips: ['glass'], filters: {} })
      expect(screen.getByTestId('data-table-count')).toHaveTextContent('60 elementi') // the server's count
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks the page for the sort of the columns that say sortable, and does not sort here', () => {
    const onSort = vi.fn()
    const onPaging = vi.fn()
    renderUi(<ServerList onSort={onSort} onPaging={onPaging} />)
    expect(screen.queryByTestId('data-table-sort-kind')).toBeNull()
    fireEvent.click(screen.getByTestId('data-table-page-2'))
    fireEvent.click(screen.getByTestId('data-table-sort-name'))
    expect(onSort).toHaveBeenLastCalledWith({ field: 'name', direction: 'asc' })
    expect(onPaging).toHaveBeenLastCalledWith({ pageIndex: 0, pageSize: 25 })
    fireEvent.click(screen.getByTestId('data-table-sort-name'))
    expect(onSort).toHaveBeenLastCalledWith({ field: 'name', direction: 'desc' })
    expect(shownIds()[0]).toBe(60) // the order the page answered with
    expect(screen.getByRole('columnheader', { name: /Nome/ })).toHaveAttribute('aria-sort', 'descending')
  })

  it('shows the rows as they come when the page does not sort', () => {
    const rows = [{ id: 1, name: 'b', kind: 'x' }, { id: 2, name: 'a', kind: 'x' }]
    renderUi(<DataTable columns={columns} rowProps={rowProps} items={rows} initialSort={{ field: 'name', direction: 'asc' }} pagination={{ total: 2, pageIndex: 0, pageSize: 25, onChange: () => {} }} />)
    expect(shownIds()).toEqual([1, 2])
    expect(screen.queryByTestId('data-table-sort-name')).toBeNull()
  })

  it('keeps the rows per page on this device and asks for them on the next visit', () => {
    const onPaging = vi.fn()
    const { unmount } = renderUi(<ServerList tableId="srv" onPaging={onPaging} />)
    expect(screen.getByTestId('data-table-page-size')).toHaveValue('25')
    expect(within(screen.getByTestId('data-table-page-size')).queryByRole('option', { name: /Automatico/ })).toBeNull()
    fireEvent.change(screen.getByTestId('data-table-page-size'), { target: { value: '50' } })
    expect(onPaging).toHaveBeenLastCalledWith({ pageIndex: 0, pageSize: 50 })
    expect(shownIds()).toHaveLength(50)
    expect(JSON.parse(window.localStorage.getItem('oilmill-table:srv')).pageSize).toBe(50)
    unmount()

    onPaging.mockClear()
    renderUi(<ServerList tableId="srv" onPaging={onPaging} />)
    expect(onPaging).toHaveBeenCalledWith({ pageIndex: 0, pageSize: 50 })
    expect(shownIds()).toHaveLength(50)
  })

  it('goes back to the last page there is when rows go away', () => {
    const onPaging = vi.fn()
    const { rerender } = renderUi(<ServerList onPaging={onPaging} />)
    fireEvent.click(screen.getByTestId('data-table-page-3'))
    rerender(<ServerList onPaging={onPaging} rows={ALL.slice(0, 40)} />)
    expect(onPaging).toHaveBeenLastCalledWith({ pageIndex: 1, pageSize: 25 })
    expect(shownIds()[0]).toBe(26)
  })

  it('keeps the rows and shows the thin bar while the next page loads', () => {
    renderUi(<ServerList loading />)
    expect(screen.getByTestId('data-table-refreshing')).toBeInTheDocument()
    expect(shownIds()).toHaveLength(25)
    expect(screen.queryByTestId('data-table-loading')).toBeNull()
  })

  it('pages the cards on a phone too', () => {
    const onPaging = vi.fn()
    renderUi(<ServerList cards onPaging={onPaging} />)
    expect(within(screen.getByTestId('data-table-cards')).getAllByRole('listitem')).toHaveLength(25)
    fireEvent.click(screen.getByTestId('data-table-page-next'))
    expect(onPaging).toHaveBeenLastCalledWith({ pageIndex: 1, pageSize: 25 })
    expect(shownIds()[0]).toBe(26)
  })
})

// As fetchPage answers: the page asked for, or the first one when the list shrank under it.
function FallbackList({ rows, onPaging, ...props }) {
  const [asked, setAsked] = useState({ pageIndex: 0, pageSize: 25 })
  const pageIndex = asked.pageIndex * asked.pageSize < rows.length ? asked.pageIndex : 0
  return (
    <DataTable
      columns={columns}
      rowProps={rowProps}
      items={rows.slice(pageIndex * asked.pageSize, (pageIndex + 1) * asked.pageSize)}
      pagination={{ total: rows.length, pageIndex, pageSize: asked.pageSize, onChange: (next) => { onPaging(next); setAsked(next) } }}
      {...props}
    />
  )
}

describe('DataTable with server pages of its own name', () => {
  it('names its pages after the list when asked, as the lists that had their own pager', () => {
    const onPaging = vi.fn()
    function Named() {
      const [paging, setPaging] = useState({ pageIndex: 0, pageSize: 25 })
      return (
        <DataTable
          columns={columns}
          rowProps={rowProps}
          items={ALL.slice(paging.pageIndex * 25, (paging.pageIndex + 1) * 25)}
          pagination={{ total: ALL.length, ...paging, testSubj: 'tanks-page', onChange: (next) => { onPaging(next); setPaging(next) } }}
        />
      )
    }
    renderUi(<Named />)
    expect(screen.queryByTestId('data-table-page-2')).toBeNull()
    fireEvent.click(screen.getByTestId('tanks-page-next'))
    expect(onPaging).toHaveBeenLastCalledWith({ pageIndex: 1, pageSize: 25 })
    expect(screen.getByTestId('tanks-page-2')).toHaveAttribute('aria-current', 'page')
    fireEvent.click(screen.getByTestId('tanks-page-previous'))
    expect(shownIds()[0]).toBe(1)
  })
})

describe('DataTable with a server that falls back to the first page', () => {
  const pastTheDebounce = () => act(() => new Promise((resolve) => { setTimeout(resolve, 350) }))
  const params = () => new URLSearchParams(screen.getByTestId('location').textContent)

  it('shows the page the server answered with and asks for nothing more', async () => {
    const onPaging = vi.fn()
    const view = (rows) => <><FallbackList rows={rows} onPaging={onPaging} tableId="srv" urlState /><LocationProbe /></>
    const { rerender } = renderUi(view(ALL), { route: '/tanks' })
    fireEvent.click(screen.getByTestId('data-table-page-3'))
    await waitFor(() => expect(params().get('srv.page')).toBe('3'))

    rerender(view(ALL.slice(0, 30))) // page 3 is gone: the answer is page 1
    expect(shownIds()).toEqual(ALL.slice(0, 25).map((row) => row.id))
    expect(screen.getByTestId('data-table-page-1')).toHaveAttribute('aria-current', 'page')
    await pastTheDebounce()
    expect(onPaging).toHaveBeenCalledTimes(1) // the click, no loop after the answer
    expect(params().has('srv.page')).toBe(false)
  })
})

function LocationProbe() {
  return <output data-test-subj="location">{useLocation().search}</output>
}

describe('DataTable with server pages in the address', () => {
  const params = () => new URLSearchParams(screen.getByTestId('location').textContent)
  const routed = (route, props) => renderUi(<><ServerList tableId="srv" urlState {...props} /><LocationProbe /></>, { route })

  it('starts from the page and the sort of the address', () => {
    const onPaging = vi.fn()
    const onSort = vi.fn()
    routed('/tanks?srv.page=2&srv.sort=name:desc', { onPaging, onSort })
    expect(onSort).toHaveBeenCalledWith({ field: 'name', direction: 'desc' })
    expect(onPaging).toHaveBeenCalledWith({ pageIndex: 1, pageSize: 25 })
    expect(shownIds()[0]).toBe(35) // Botte 35 heads the second page from Z to A
  })

  it('writes the page and the sort it is asked for', async () => {
    routed('/tanks?new=1')
    fireEvent.click(screen.getByTestId('data-table-sort-name'))
    fireEvent.click(screen.getByTestId('data-table-page-3'))
    await waitFor(() => expect(params().get('srv.page')).toBe('3'))
    expect(params().get('srv.sort')).toBe('name:asc')
    expect(params().get('new')).toBe('1')
  })
})

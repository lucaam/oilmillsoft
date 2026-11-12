import { render, screen } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import DataTable from '../DataTable'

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

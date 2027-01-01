import { fireEvent, render, screen } from '@testing-library/react'
import { Anchor, Button, MantineProvider, SegmentedControl } from '@mantine/core'
import { describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../test/renderUi'
import Navigation from '../../components/Navigation'
import { DataTable } from '..'
import Page from '../Page'
import { buildTheme, surfaceVariables } from '../theme'

const TARGET = 'var(--app-touch-target)'

// Targets outside Mantine's sized controls: 48 px in touch mode through --app-touch-target, and
// on a desktop their own size (the variable is 0).
describe('the touch targets', () => {
  it('are 48 px in touch mode and no bigger than their content on a desktop', () => {
    expect(surfaceVariables(buildTheme({ touch: true })).variables['--app-touch-target']).toBe('calc(3rem * var(--mantine-scale))')
    expect(surfaceVariables(buildTheme()).variables['--app-touch-target']).toBe('0px')
  })

  it('make a link drawn as a button 48 px tall in touch mode, not a link in a text', () => {
    render(
      <MantineProvider theme={buildTheme({ touch: true })}>
        <Anchor component="button" type="button" data-test-subj="price">Imposta prezzo</Anchor>
        <Anchor href="/manuale/" data-test-subj="inline">manuale</Anchor>
      </MantineProvider>,
    )
    expect(screen.getByTestId('price').style.minHeight).toBe('calc(3rem * var(--mantine-scale))')
    expect(screen.getByTestId('inline').style.minHeight).toBe('')
  })

  it('keep a link drawn as a button at its size on a desktop', () => {
    render(<MantineProvider theme={buildTheme()}><Anchor component="button" type="button" data-test-subj="price">Imposta prezzo</Anchor></MantineProvider>)
    expect(screen.getByTestId('price').style.minHeight).toBe('')
  })

  it('make a button and a segment at least as wide as a control in touch mode, at their own width on a desktop', () => {
    const controls = (touch) => (
      <MantineProvider theme={buildTheme({ touch })}>
        <Button data-test-subj="liters">L</Button>
        <SegmentedControl data={[{ value: 'l', label: 'L' }, { value: 'kg', label: 'kg' }]} data-test-subj="unit" />
      </MantineProvider>
    )
    const segment = () => screen.getByTestId('unit').querySelector('.mantine-SegmentedControl-label')
    const { unmount } = render(controls(true))
    expect(screen.getByTestId('liters').style.minWidth).toBe('var(--app-control-height)')
    expect(segment().style.minWidth).toBe('var(--app-control-height)')
    unmount()
    render(controls(false))
    expect(screen.getByTestId('liters').style.minWidth).toBe('')
    expect(segment().style.minWidth).toBe('')
  })

  it('cover the sections of the navigation and the page\'s help link', () => {
    renderUi(<Navigation currentPage="weighings" user={{ username: 'e2e.office', role: 'office' }} />)
    expect(screen.getByTestId('shell-nav-section-sales').style.minHeight).toBe(TARGET)
    renderUi(<Page title="Pesate" help="weighings">corpo</Page>)
    const help = screen.getByTestId('page-help')
    expect(help.style.minHeight).toBe(TARGET)
    expect(help.style.display).toBe('inline-flex')
  })

  it('cover the sortable headers and the checkboxes of a table, whose label is the target', () => {
    const onDelete = vi.fn()
    renderUi(
      <DataTable
        items={[{ id: 1, name: 'Rossi' }, { id: 2, name: 'Bianchi' }]}
        columns={[{ field: 'name', name: 'Nome', sortable: true }]}
        bulkActions={[{ name: 'Elimina', 'data-test-subj': 'bulk-delete', onClick: onDelete }]}
      />,
    )
    expect(screen.getByTestId('data-table-sort-name').style.minHeight).toBe(TARGET)
    for (const subj of ['checkboxSelectAll', 'checkboxSelectRow-1']) {
      expect(screen.getByTestId(subj).closest('label')).not.toBeNull()
    }
    // a tap beside the box, in its label, selects the row
    fireEvent.click(screen.getByTestId('checkboxSelectRow-1').closest('label'))
    expect(screen.getByTestId('checkboxSelectRow-1')).toBeChecked()
    expect(screen.getByTestId('bulk-delete')).toHaveTextContent('Elimina (1)')
  })
})

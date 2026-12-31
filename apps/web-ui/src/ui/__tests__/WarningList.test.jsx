import { screen, within } from '@testing-library/react'
import { Anchor, Textarea } from '@mantine/core'
import { describe, expect, it } from 'vitest'
import { renderUi } from '../../test/renderUi'
import { WarningList } from '..'

const TEXTS = { price_missing: 'Manca il prezzo del listino', tank_full: 'La botte T3 è piena' }
const textOf = (warning) => TEXTS[warning.code] ?? warning.code
const WARNINGS = [{ code: 'price_missing', severity: 'warning' }, { code: 'tank_full', severity: 'info' }]

describe('WarningList', () => {
  it('lists each warning with a code under its title, a row named <testSubj>-<code>', () => {
    renderUi(<WarningList warnings={[...WARNINGS, { severity: 'info' }]} textOf={textOf} title="Da controllare" testSubj="sale-warnings" />)
    const notice = screen.getByTestId('sale-warnings')
    expect(notice).toHaveTextContent('Da controllare')
    expect(within(notice).getAllByRole('listitem').map((row) => row.textContent)).toEqual(['Manca il prezzo del listino', 'La botte T3 è piena'])
    expect(screen.getByTestId('sale-warnings-price_missing')).toHaveTextContent('Manca il prezzo del listino')
    expect(screen.getByTestId('sale-warnings-tank_full')).toHaveTextContent('La botte T3 è piena')
  })

  it('renders nothing without a warning that has a code', () => {
    const { rerender } = renderUi(<WarningList warnings={null} textOf={textOf} testSubj="sale-warnings" />)
    expect(screen.queryByTestId('sale-warnings')).not.toBeInTheDocument()
    rerender(<WarningList warnings={[{ severity: 'warning' }]} textOf={textOf} testSubj="sale-warnings" />)
    expect(screen.queryByTestId('sale-warnings')).not.toBeInTheDocument()
  })

  it('is a warning unless the page says info', () => {
    const { rerender } = renderUi(<WarningList warnings={WARNINGS} textOf={textOf} testSubj="sale-warnings" />)
    expect(screen.getByTestId('sale-warnings').style.getPropertyValue('--alert-color')).toContain('yellow')
    rerender(<WarningList warnings={WARNINGS} textOf={textOf} tone="info" testSubj="sale-warnings" />)
    expect(screen.getByTestId('sale-warnings').style.getPropertyValue('--alert-color')).toContain('blue')
  })

  it('puts what extra gives after a row, and children under the list', () => {
    renderUi(
      <WarningList
        warnings={WARNINGS}
        textOf={textOf}
        extra={(warning) => (warning.code === 'price_missing' ? <Anchor href="/price-list" data-test-subj="sale-warnings-fix">Apri il listino</Anchor> : null)}
        testSubj="sale-warnings"
      >
        <Textarea label="Motivo" data-test-subj="sale-warnings-reason" />
      </WarningList>,
    )
    expect(within(screen.getByTestId('sale-warnings-price_missing')).getByRole('link', { name: 'Apri il listino' })).toHaveAttribute('href', '/price-list')
    expect(within(screen.getByTestId('sale-warnings-tank_full')).queryByRole('link')).not.toBeInTheDocument()
    expect(within(screen.getByTestId('sale-warnings')).getByRole('textbox', { name: 'Motivo' })).toBe(screen.getByTestId('sale-warnings-reason'))
  })

  it('names its rows with itemTestSubj when they follow another prefix than the notice', () => {
    renderUi(<WarningList warnings={WARNINGS} textOf={textOf} testSubj="settlement-warnings" itemTestSubj="settlement-warning" />)
    expect(screen.getByTestId('settlement-warnings')).toBeInTheDocument()
    expect(screen.getByTestId('settlement-warning-price_missing')).toHaveTextContent('Manca il prezzo del listino')
    expect(screen.queryByTestId('settlement-warnings-price_missing')).not.toBeInTheDocument()
  })
})

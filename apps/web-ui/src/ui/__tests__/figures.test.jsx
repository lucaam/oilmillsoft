import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderUi } from '../../test/renderUi'
import { StatTile } from '..'

// whether `first` comes before `second` in the document
const before = (first, second) => Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING)

describe('StatTile', () => {
  it('shows its name above the value, the value as <testSubj>-value, what goes under it and the props of the tile', () => {
    renderUi(
      <StatTile title="Incasso di oggi" value="50,00 €" testSubj="credits-stat-today" data-kind="cash">
        <span>3 movimenti</span>
      </StatTile>,
    )
    const tile = screen.getByTestId('credits-stat-today')
    expect(tile).toHaveTextContent('Incasso di oggi50,00 €3 movimenti')
    expect(screen.getByTestId('credits-stat-today-value')).toHaveTextContent('50,00 €')
    expect(before(screen.getByText('Incasso di oggi'), screen.getByTestId('credits-stat-today-value'))).toBe(true)
    expect(tile).toHaveAttribute('data-kind', 'cash')
  })

  it('shows no value while it loads', () => {
    renderUi(<StatTile title="Incasso di oggi" value="50,00 €" loading testSubj="credits-stat-today" />)
    expect(screen.getByTestId('credits-stat-today')).toHaveTextContent('Incasso di oggi')
    expect(screen.queryByTestId('credits-stat-today-value')).not.toBeInTheDocument()
    expect(screen.queryByText('50,00 €')).not.toBeInTheDocument()
  })

  it('writes the value in the colour a page gives, the theme\'s by default', () => {
    renderUi(
      <>
        <StatTile title="Scaduto" value="12,00 €" color="var(--app-text-danger)" testSubj="credits-stat-overdue" />
        <StatTile title="Residuo" value="258,52 €" testSubj="credits-stat-residual" />
      </>,
    )
    expect(screen.getByTestId('credits-stat-overdue-value').style.color).toBe('var(--app-text-danger)')
    expect(screen.getByTestId('credits-stat-residual-value').style.color).toBe('')
  })

  it('puts the name under the value with titlePosition="bottom", while it loads too', () => {
    const { rerender } = renderUi(<StatTile title="Olive" value="1.250,00 kg" titlePosition="bottom" testSubj="public-partita-olives" />)
    expect(screen.getByTestId('public-partita-olives')).toHaveTextContent('1.250,00 kgOlive')
    expect(before(screen.getByTestId('public-partita-olives-value'), screen.getByText('Olive'))).toBe(true)
    rerender(<StatTile title="Olive" value="1.250,00 kg" titlePosition="bottom" loading testSubj="public-partita-olives" />)
    expect(screen.getByTestId('public-partita-olives')).toHaveTextContent('Olive')
    expect(screen.queryByTestId('public-partita-olives-value')).not.toBeInTheDocument()
  })
})

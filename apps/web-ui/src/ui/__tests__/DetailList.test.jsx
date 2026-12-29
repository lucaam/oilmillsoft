import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderUi } from '../../test/renderUi'
import { DetailList } from '..'

const items = [
  { title: 'Cliente', description: 'C0007 · Rossi Mario' },
  { title: 'Documento', description: 'DDT 46/2026', testSubj: 'detail-document' },
]

describe('DetailList', () => {
  it('pairs each label with its value, in a description list', () => {
    renderUi(<DetailList items={items} data-test-subj="details" />)
    const list = screen.getByTestId('details')
    expect(list.tagName).toBe('DL')
    expect([...list.querySelectorAll('dt')].map((node) => node.textContent)).toEqual(['Cliente', 'Documento'])
    expect([...list.querySelectorAll('dd')].map((node) => node.textContent)).toEqual(['C0007 · Rossi Mario', 'DDT 46/2026'])
    // the subject of an item holds its label and its value
    expect(within(list).getByTestId('detail-document')).toHaveTextContent(/^DocumentoDDT 46\/2026$/)
  })

  it('shows tiles with `cols`, each pair in its own box', () => {
    renderUi(<DetailList items={items} cols={{ base: 2, xs: 4 }} data-test-subj="tiles" />)
    const pair = screen.getByTestId('detail-document')
    expect(pair.querySelector('dt')).toHaveTextContent('Documento')
    expect(pair.parentElement).toBe(screen.getByTestId('tiles'))
  })
})

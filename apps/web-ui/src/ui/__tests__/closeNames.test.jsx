import { act, fireEvent, screen, within } from '@testing-library/react'
import { FileInput, Modal } from '@mantine/core'
import { afterEach, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { renderUi } from '../../test/renderUi'
import { notify } from '../notify'

afterEach(async () => {
  await act(() => i18n.changeLanguage('it'))
})

describe('the X buttons', () => {
  it('name the close of a modal in the interface\'s language', async () => {
    renderUi(<Modal opened onClose={() => {}} title="Prezzo" attributes={{ content: { 'data-test-subj': 'price' } }}>Corpo</Modal>)
    const dialog = screen.getByTestId('price')
    expect(within(dialog).getByRole('button', { name: 'Chiudi' })).toBeInTheDocument()
    await act(() => i18n.changeLanguage('en'))
    expect(within(screen.getByTestId('price')).getByRole('button', { name: 'Close' })).toBeInTheDocument()
  })

  it('keep the name a page gives its own X', () => {
    renderUi(<Modal opened onClose={() => {}} title="Avviso" closeButtonProps={{ 'aria-label': 'Chiudi l\'avviso' }}>Corpo</Modal>)
    expect(screen.getByRole('button', { name: 'Chiudi l\'avviso' })).toBeInTheDocument()
  })

  it('name the close of a toast, the one E2E find by toast-close', async () => {
    renderUi(<p>pagina</p>)
    act(() => { notify.success('Pesata registrata') })
    const close = await screen.findByTestId('toast-close')
    expect(close).toHaveAccessibleName('Chiudi')
  })

  it('name the X that empties a file field for what it does', () => {
    const file = new File(['x'], 'bolla.pdf', { type: 'application/pdf' })
    renderUi(<FileInput label="Documento" value={file} onChange={() => {}} clearable />)
    expect(screen.getByRole('button', { name: 'Rimuovi il file' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Rimuovi il file' }))
  })
})

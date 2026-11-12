import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { describe, expect, it, vi } from 'vitest'
import useDialog from '../useDialog'

vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: () => {} }),
}))

function Probe({ danger, onResult }) {
  const { confirm, dialog } = useDialog()
  return (
    <>
      <button type="button" data-test-subj="ask" onClick={async () => onResult(await confirm('Eliminare la pesata?', { danger, confirmText: 'Elimina' }))}>ask</button>
      {dialog}
    </>
  )
}

function ask(danger) {
  const onResult = vi.fn()
  render(<EuiProvider colorMode="light"><Probe danger={danger} onResult={onResult} /></EuiProvider>)
  fireEvent.click(screen.getByTestId('ask'))
  return onResult
}

describe('useDialog', () => {
  it('puts the focus on "Annulla" for a destructive confirmation, so Enter keeps the data', async () => {
    const onResult = ask(true)
    const cancel = await screen.findByTestId('confirmModalCancelButton')
    await waitFor(() => expect(cancel).toHaveFocus())
    expect(cancel).toHaveTextContent('Annulla')
    fireEvent.click(cancel)
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(false))
  })

  it('puts the focus on the confirmation otherwise', async () => {
    const onResult = ask(false)
    const confirmButton = await screen.findByTestId('confirmModalConfirmButton')
    await waitFor(() => expect(confirmButton).toHaveFocus())
    fireEvent.click(confirmButton)
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(true))
  })
})

import { useState } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MantineProvider } from '@mantine/core'
import { describe, expect, it } from 'vitest'
import { renderUi } from '../../test/renderUi'
import { buildTheme } from '../theme'
import ConfirmModal from '../ConfirmModal'
import FormDrawer from '../FormDrawer'
import ReasonModal from '../ReasonModal'

const PANELS = {
  FormDrawer: ({ onClose }) => <FormDrawer title="Nuova pesata" onClose={onClose} onSubmit={() => {}} data-test-subj="panel"><input aria-label="Lordo" /></FormDrawer>,
  ConfirmModal: ({ onClose }) => <ConfirmModal title="Eliminare la pesata?" danger onConfirm={() => {}} onClose={onClose} data-test-subj="panel">La pesata sparisce.</ConfirmModal>,
  ReasonModal: ({ onClose }) => <ReasonModal title="Storna la pesata" onConfirm={() => {}} onClose={onClose} testSubj="panel" modalTestSubj="panel" />,
}

// As the pages do: the panel is mounted while open, and unmounted on close.
function Page({ Panel, keepMounted = false }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Apri</button>
      <button type="button">Altro</button>
      {keepMounted
        ? <FormDrawer opened={open} title="Dettaglio" onClose={() => setOpen(false)} data-test-subj="panel"><input aria-label="Lordo" /></FormDrawer>
        : open && <Panel onClose={() => setOpen(false)} />}
    </>
  )
}

async function openFromTrigger() {
  const trigger = screen.getByRole('button', { name: 'Apri' })
  trigger.focus()
  fireEvent.click(trigger)
  await screen.findByTestId('panel')
  // the panel takes the focus
  await waitFor(() => expect(screen.getByTestId('panel').contains(document.activeElement)).toBe(true), { timeout: 1500 })
  return trigger
}

describe.each(Object.keys(PANELS))('%s mounted only while open', (name) => {
  it('gives the focus back to the button that opened it after Escape', async () => {
    renderUi(<Page Panel={PANELS[name]} />)
    const trigger = await openFromTrigger()
    fireEvent.keyDown(document.activeElement, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('panel')).not.toBeInTheDocument(), { timeout: 1500 })
    await waitFor(() => expect(trigger).toHaveFocus(), { timeout: 1500 })
  })

  it('gives it back after the cancel button too', async () => {
    renderUi(<Page Panel={PANELS[name]} />)
    const trigger = await openFromTrigger()
    fireEvent.click(screen.getByRole('button', { name: 'Annulla' }))
    await waitFor(() => expect(trigger).toHaveFocus(), { timeout: 1500 })
  })
})

// A confirmation opened from a drawer, and a confirm that closes both: the focus goes back to the
// page, not to the drawer's button that is going away with it.
it('gives the focus back to the page when a confirmation and its drawer close together', async () => {
  function Nested() {
    const [open, setOpen] = useState(false)
    const [asking, setAsking] = useState(false)
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>Apri</button>
        {open && (
          <FormDrawer title="Pesata" data-test-subj="panel" onClose={() => setOpen(false)}>
            <button type="button" onClick={() => setAsking(true)}>Elimina</button>
            {asking && <ConfirmModal title="Eliminare?" onConfirm={() => { setAsking(false); setOpen(false) }} onClose={() => setAsking(false)} data-test-subj="ask">La pesata sparisce.</ConfirmModal>}
          </FormDrawer>
        )}
      </>
    )
  }
  renderUi(<Nested />)
  const trigger = await openFromTrigger()
  const remove = screen.getByRole('button', { name: 'Elimina' })
  remove.focus()
  fireEvent.click(remove)
  await screen.findByTestId('ask')
  fireEvent.click(screen.getByRole('button', { name: 'Conferma' }))
  await waitFor(() => expect(screen.queryByTestId('panel')).not.toBeInTheDocument(), { timeout: 1500 })
  await waitFor(() => expect(trigger).toHaveFocus(), { timeout: 1500 })
})

it('keeps Mantine\'s own return for a drawer that stays mounted', async () => {
  renderUi(<Page keepMounted />)
  const trigger = await openFromTrigger()
  fireEvent.keyDown(document.activeElement, { key: 'Escape' })
  await waitFor(() => expect(trigger).toHaveFocus(), { timeout: 1500 })
})

// As in the app: drawers and modals in portals under <body> (renderUi keeps them inline), with
// no transitions to wait for.
function renderWithPortals(ui, { duration = 0 } = {}) {
  const theme = buildTheme()
  const instant = { transitionProps: { duration } }
  const components = {
    ...theme.components,
    ModalRoot: { defaultProps: instant },
    DrawerRoot: { defaultProps: instant },
  }
  return render(<MantineProvider theme={{ ...theme, components }}>{ui}</MantineProvider>)
}

it('gives the focus back to the page when a confirmation and its drawer in portals close together', async () => {
  function Nested() {
    const [open, setOpen] = useState(false)
    const [asking, setAsking] = useState(false)
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>Apri</button>
        {open && (
          <FormDrawer title="Pesata" data-test-subj="panel" onClose={() => setOpen(false)}>
            <button type="button" onClick={() => setAsking(true)}>Elimina</button>
            {asking && <ConfirmModal title="Eliminare?" onConfirm={() => { setAsking(false); setOpen(false) }} onClose={() => setAsking(false)} data-test-subj="ask">La pesata sparisce.</ConfirmModal>}
          </FormDrawer>
        )}
      </>
    )
  }
  renderWithPortals(<Nested />)
  const trigger = await openFromTrigger()
  expect(trigger.closest('body')).toBe(document.body)
  expect(screen.getByTestId('panel').closest('[data-portal]')).not.toBeNull()
  const remove = screen.getByRole('button', { name: 'Elimina' })
  remove.focus()
  fireEvent.click(remove)
  await screen.findByTestId('ask')
  await waitFor(() => expect(screen.getByTestId('ask').contains(document.activeElement)).toBe(true), { timeout: 1500 })
  fireEvent.click(screen.getByRole('button', { name: 'Conferma' }))
  await waitFor(() => expect(screen.queryByTestId('panel')).not.toBeInTheDocument(), { timeout: 1500 })
  await waitFor(() => expect(trigger).toHaveFocus(), { timeout: 1500 })
})

it('gives the focus back to the drawer\'s button when only the confirmation in a portal closes', async () => {
  function Nested() {
    const [asking, setAsking] = useState(false)
    return (
      <FormDrawer title="Pesata" data-test-subj="panel" onClose={() => {}}>
        <button type="button" onClick={() => setAsking(true)}>Elimina</button>
        {asking && <ConfirmModal title="Eliminare?" onConfirm={() => setAsking(false)} onClose={() => setAsking(false)} data-test-subj="ask">La pesata sparisce.</ConfirmModal>}
      </FormDrawer>
    )
  }
  renderWithPortals(<Nested />)
  const remove = await screen.findByRole('button', { name: 'Elimina' })
  await waitFor(() => expect(screen.getByTestId('panel').contains(document.activeElement)).toBe(true), { timeout: 1500 })
  remove.focus()
  fireEvent.click(remove)
  await screen.findByTestId('ask')
  await waitFor(() => expect(screen.getByTestId('ask').contains(document.activeElement)).toBe(true), { timeout: 1500 })
  fireEvent.click(screen.getByRole('button', { name: 'Conferma' }))
  await waitFor(() => expect(screen.queryByTestId('ask')).not.toBeInTheDocument(), { timeout: 1500 })
  await waitFor(() => expect(remove).toHaveFocus(), { timeout: 1500 })
})

it('leaves a focus the page moved elsewhere on closing where it is', async () => {
  function Moving() {
    const [open, setOpen] = useState(false)
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>Apri</button>
        <button type="button" id="next">Altro</button>
        {open && <FormDrawer title="Nuova pesata" data-test-subj="panel" onSubmit={() => {}} onClose={() => { document.getElementById('next').focus(); setOpen(false) }}><input aria-label="Lordo" /></FormDrawer>}
      </>
    )
  }
  renderWithPortals(<Moving />)
  await openFromTrigger()
  fireEvent.click(screen.getByRole('button', { name: 'Annulla' }))
  await waitFor(() => expect(screen.queryByTestId('panel')).not.toBeInTheDocument(), { timeout: 1500 })
  await new Promise((resolve) => { setTimeout(resolve, 20) }) // past the deferred check
  expect(screen.getByRole('button', { name: 'Altro' })).toHaveFocus()
})

// Mounted open, then closed while it stays mounted: Mantine has nothing to give back, and the
// focus is still in the panel while it fades out.
it('gives the focus back from a panel that stays mounted while it closes', async () => {
  function Detail({ onClosed }) {
    const [open, setOpen] = useState(true)
    return <FormDrawer opened={open} title="Dettaglio" data-test-subj="panel" onClose={() => { setOpen(false); onClosed() }}><input aria-label="Lordo" /></FormDrawer>
  }
  function Page() {
    const [shown, setShown] = useState(false)
    const [closed, setClosed] = useState(false)
    return (
      <>
        <button type="button" onClick={() => setShown(true)}>Apri</button>
        {shown && <Detail onClosed={() => setClosed(true)} />}
        {closed && <span>chiuso</span>}
      </>
    )
  }
  renderWithPortals(<Page />, { duration: 150 })
  const trigger = await openFromTrigger()
  fireEvent.keyDown(document.activeElement, { key: 'Escape' })
  await screen.findByText('chiuso')
  await waitFor(() => expect(trigger).toHaveFocus(), { timeout: 1500 })
})

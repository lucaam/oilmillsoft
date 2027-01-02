import { useState } from 'react'
import { act, fireEvent, screen } from '@testing-library/react'
import { Button } from '@mantine/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../test/renderUi'
import { CONFIRM_ARM_MS, ConfirmationNotice, useConfirmation } from '..'

// a form that the server asks to confirm at each «Ask»: the question is a new value each time
function Asked({ onConfirm, onSubmit = () => {}, same = null }) {
  const [question, setQuestion] = useState(null)
  const confirmation = useConfirmation(question)
  return (
    <form onSubmit={confirmation.guardSubmit(onSubmit)} data-test-subj="form">
      <input aria-label="Chili" />
      <Button onClick={() => confirmation.ask(() => setQuestion(same ?? { at: Date.now() }))} data-test-subj="ask">Chiedi</Button>
      <Button onClick={() => setQuestion(null)} data-test-subj="forget">Annulla</Button>
      <Button disabled={!confirmation.armed} onClick={onConfirm} data-test-subj="confirm">Conferma</Button>
      {question && <ConfirmationNotice confirmation={confirmation} data-test-subj="notice">Botte mista</ConfirmationNotice>}
    </form>
  )
}

describe('useConfirmation', () => {
  let scrolled
  beforeEach(() => {
    vi.useFakeTimers()
    scrolled = []
    Element.prototype.scrollIntoView = function scrollIntoView() { scrolled.push(this) }
  })
  afterEach(() => {
    vi.useRealTimers()
    delete Element.prototype.scrollIntoView
  })

  it('shows the question at once, focused and in view, in a group named for it', () => {
    renderUi(<Asked onConfirm={vi.fn()} />)
    fireEvent.click(screen.getByTestId('ask'))
    const notice = screen.getByRole('group', { name: 'Avvisi da confermare' })
    expect(notice).toBe(screen.getByTestId('notice'))
    expect(notice).toHaveFocus()
    expect(scrolled).toEqual([notice])
  })

  it('arms the confirmation only CONFIRM_ARM_MS after each question, and never without one', () => {
    const onConfirm = vi.fn()
    renderUi(<Asked onConfirm={onConfirm} />)
    const confirm = screen.getByTestId('confirm')
    expect(confirm).toBeDisabled()
    fireEvent.click(screen.getByTestId('ask'))
    act(() => vi.advanceTimersByTime(CONFIRM_ARM_MS - 1))
    fireEvent.click(confirm)
    expect(onConfirm).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(confirm).toBeEnabled()
    // a new question is armed again from its own start
    fireEvent.click(screen.getByTestId('ask'))
    expect(confirm).toBeDisabled()
    act(() => vi.advanceTimersByTime(CONFIRM_ARM_MS))
    fireEvent.click(confirm)
    expect(onConfirm).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByTestId('forget'))
    expect(confirm).toBeDisabled()
  })

  it('arms again from its start the same value asked again after none (a row of a table)', () => {
    const onConfirm = vi.fn()
    renderUi(<Asked onConfirm={onConfirm} same={{ code: 'training' }} />)
    const confirm = screen.getByTestId('confirm')
    fireEvent.click(screen.getByTestId('ask'))
    act(() => vi.advanceTimersByTime(CONFIRM_ARM_MS))
    expect(confirm).toBeEnabled()
    fireEvent.click(screen.getByTestId('forget'))
    fireEvent.click(screen.getByTestId('ask'))
    expect(confirm).toBeDisabled()
    fireEvent.click(confirm)
    expect(onConfirm).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(CONFIRM_ARM_MS))
    expect(confirm).toBeEnabled()
  })

  it('submits the form without a question; with one, Enter shows it again and never submits', () => {
    const onSubmit = vi.fn((event) => event.preventDefault())
    renderUi(<Asked onConfirm={vi.fn()} onSubmit={onSubmit} />)
    const form = screen.getByTestId('form')
    fireEvent.submit(form)
    expect(onSubmit).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByTestId('ask'))
    screen.getByLabelText('Chili').focus()
    act(() => vi.advanceTimersByTime(CONFIRM_ARM_MS))
    expect(fireEvent.submit(form)).toBe(false) // the browser's own submit is prevented
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('notice')).toHaveFocus()
  })
})

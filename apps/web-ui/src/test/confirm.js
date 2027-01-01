import { fireEvent, waitFor } from '@testing-library/react'
import { expect } from 'vitest'
import { CONFIRM_ARM_MS } from '../ui'

// The confirmation of a warning once armed: it ignores a click for CONFIRM_ARM_MS after it appears.
export async function clickArmed(button) {
  await waitFor(() => expect(button).toBeEnabled(), { timeout: CONFIRM_ARM_MS + 1000 })
  fireEvent.click(button)
}

// The confirmation of a question is no submit button of its form: Enter in a field never sends it.
export function expectNoSubmit(button) {
  expect(button).toHaveAttribute('type', 'button')
  expect(button).not.toHaveAttribute('form')
}

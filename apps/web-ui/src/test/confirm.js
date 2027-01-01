import { fireEvent, waitFor } from '@testing-library/react'
import { expect } from 'vitest'
import { CONFIRM_ARM_MS } from '../ui'

// The confirmation of a warning once armed: it ignores a click for CONFIRM_ARM_MS after it appears.
export async function clickArmed(button) {
  await waitFor(() => expect(button).toBeEnabled(), { timeout: CONFIRM_ARM_MS + 1000 })
  fireEvent.click(button)
}

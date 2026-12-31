import { act, fireEvent } from '@testing-library/react'

// Types into a field as a user does, with the focus on it: Mantine's comboboxes (Select,
// Autocomplete) take a change to a field without the focus for an autofill, and search nothing.
export function typeInto(field, value) {
  if (field.ownerDocument.activeElement !== field) act(() => field.focus())
  fireEvent.change(field, { target: { value } })
}

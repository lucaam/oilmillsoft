import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { focusFirstInvalid } from '..'

describe('focusFirstInvalid', () => {
  it('focuses the first field in error in the order of the page, not of the markup that named it', () => {
    const { container } = render(
      <form>
        <input aria-label="Giorno" />
        <input aria-label="Chili" aria-invalid="true" />
        <input aria-label="Nome" aria-invalid="true" />
      </form>,
    )
    expect(focusFirstInvalid(container.querySelector('form'))).toBe(screen.getByLabelText('Chili'))
    expect(screen.getByLabelText('Chili')).toHaveFocus()
  })

  it('for a group in error, focuses its first enabled control', () => {
    const { container } = render(
      <form>
        <div role="group" aria-label="Orario" aria-invalid="true">
          <button type="button" disabled>08:00 · Pieno</button>
          <button type="button">10:00 · Libero</button>
        </div>
        <input aria-label="Nome" aria-invalid="true" />
      </form>,
    )
    focusFirstInvalid(container.querySelector('form'))
    expect(screen.getByRole('button', { name: '10:00 · Libero' })).toHaveFocus()
  })

  it('takes a box marked data-invalid, without an ARIA meaning, in the same order as the fields', () => {
    const { container } = render(
      <form>
        <input aria-label="Giorno" />
        <div data-invalid="true"><p>Lettura delle fasce non riuscita.</p><button type="button">Riprova</button></div>
        <input aria-label="Chili" aria-invalid="true" />
      </form>,
    )
    focusFirstInvalid(container.querySelector('form'))
    expect(screen.getByRole('button', { name: 'Riprova' })).toHaveFocus()
  })

  it('passes over a disabled field in error, and focuses nothing without an error', () => {
    const { container, rerender } = render(
      <form>
        <input aria-label="Socio" aria-invalid="true" disabled />
        <input aria-label="Email" aria-invalid="true" />
      </form>,
    )
    focusFirstInvalid(container.querySelector('form'))
    expect(screen.getByLabelText('Email')).toHaveFocus()
    rerender(<form><input aria-label="Email" /></form>)
    expect(focusFirstInvalid(container.querySelector('form'))).toBeNull()
  })
})

import { screen } from '@testing-library/react'
import { Modal } from '@mantine/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../test/renderUi'
import ConfirmModal from '../ConfirmModal'

const modal = (size) => (
  <Modal opened onClose={() => {}} title="Completa la molitura" size={size} attributes={{ content: { 'data-test-subj': `modal-${size}` } }}>
    <p>corpo</p>
  </Modal>
)
const fullScreen = (subj) => {
  const { style } = screen.getByTestId(subj)
  return style.height === '100dvh' && style.maxHeight === '100dvh' && style.borderRadius === '0px'
}

afterEach(() => vi.unstubAllGlobals())

describe('a modal on a phone', () => {
  it('takes the screen when it is wide (lg and up, or 620 px and more)', () => {
    vi.stubGlobal('innerWidth', 412)
    for (const size of ['lg', 'xl', 620, 720]) {
      const { unmount } = renderUi(modal(size))
      expect(fullScreen(`modal-${size}`), String(size)).toBe(true)
      expect(screen.getByTestId(`modal-${size}`).closest('.mantine-Modal-inner').style.padding).toBe('0px')
      unmount()
    }
  })

  it('stays a box for a confirmation and a small dialog', () => {
    vi.stubGlobal('innerWidth', 412)
    for (const size of ['sm', 'md', 440, 619]) {
      const { unmount } = renderUi(modal(size))
      expect(fullScreen(`modal-${size}`), String(size)).toBe(false)
      unmount()
    }
    renderUi(<ConfirmModal title="Eliminare?" onConfirm={() => {}} onClose={() => {}}>La pesata sparisce.</ConfirmModal>)
    expect(fullScreen('confirm-modal')).toBe(false)
  })

  it('stays a box on a tablet and a desktop', () => {
    vi.stubGlobal('innerWidth', 1280)
    renderUi(modal('lg'))
    expect(fullScreen('modal-lg')).toBe(false)
  })
})

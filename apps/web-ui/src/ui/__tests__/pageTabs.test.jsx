import { fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../test/renderUi'
import Page from '../Page'

const TABS = Array.from({ length: 16 }, (_, index) => ({ value: `t${index}`, label: `Scheda ${index}`, 'data-test-subj': `policy-tab-${index}` }))

function renderPage(tab = 't0', onTabChange = () => {}) {
  return renderUi(<Page title="Regole" tabs={TABS} tab={tab} onTabChange={onTabChange}><p>corpo</p></Page>)
}

afterEach(() => vi.unstubAllGlobals())

describe('the tabs of a page', () => {
  it('keep one line that scrolls sideways on a phone, each tab with its subject', () => {
    vi.stubGlobal('innerWidth', 412)
    const onTabChange = vi.fn()
    renderPage('t0', onTabChange)
    const list = screen.getByRole('tablist')
    expect(list).toHaveAttribute('data-scroll')
    fireEvent.click(screen.getByTestId('policy-tab-12'))
    expect(onTabChange).toHaveBeenCalledWith('t12')
  })

  it('wrap as before on a desktop and a tablet', () => {
    vi.stubGlobal('innerWidth', 1280)
    renderPage()
    expect(screen.getByRole('tablist')).not.toHaveAttribute('data-scroll')
  })

  it('bring the open tab to the middle of the line on a phone', () => {
    vi.stubGlobal('innerWidth', 412)
    // jsdom lays nothing out: the 13th tab 900 px along a line 400 px wide
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function left() { return this.getAttribute('data-test-subj') === 'policy-tab-12' ? 900 : 0 })
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400)
    renderPage('t12')
    expect(screen.getByRole('tablist').scrollLeft).toBe(750)
  })
})

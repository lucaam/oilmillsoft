import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'
import BrandingSection from '../BrandingSection'

const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers({ 'Content-Type': 'application/json' }), json: async () => body })

const COLORS = { brand_color_primary: '', brand_color_secondary: '#6b8e23', brand_color_background: '', brand_color_highlight: '', brand_color_text: '' }
const SETTINGS = { mill_name: 'Frantoio', mill_logo_url: '', ...COLORS, brand_colors: { secondary: '#6b8e23' } }

let patches
let answer
beforeEach(() => {
  patches = []
  answer = (body) => json({ ...SETTINGS, ...body })
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    if (init.method !== 'PATCH' || path !== '/app-settings/') throw new Error(`richiesta non prevista: ${init.method || 'GET'} ${path}`)
    const body = JSON.parse(init.body)
    patches.push(body)
    return answer(body)
  }))
})
afterEach(() => vi.unstubAllGlobals())

const color = (key) => screen.getByTestId(`branding-color-${key}`)

describe('BrandingSection, the colours', () => {
  it('has no colours with a server that does not know them', () => {
    renderUi(<BrandingSection settings={{ mill_name: 'Frantoio', mill_logo_url: '' }} />)
    expect(screen.getByTestId('admin-mill-name')).toHaveValue('Frantoio')
    expect(screen.queryByTestId('branding-color-primary')).toBeNull()
    expect(screen.queryByTestId('branding-preview')).toBeNull()
  })

  it('shows the stored colours, the defaults as placeholders, and saves the five with the name', async () => {
    const refreshed = vi.fn()
    window.addEventListener('oilmill:refresh-branding', refreshed)
    try {
      renderUi(<BrandingSection settings={SETTINGS} />)
      expect(color('secondary')).toHaveValue('#6b8e23')
      expect(color('primary')).toHaveValue('')
      expect(color('primary')).toHaveAttribute('placeholder', '#a95a18')
      const save = screen.getByTestId('admin-branding-save')
      expect(save).toHaveAttribute('data-variant', 'default')
      fireEvent.change(color('primary'), { target: { value: '#7a3e10' } })
      // filled while the colour is not saved, neutral again once it is
      expect(save).toHaveAttribute('data-variant', 'filled')
      fireEvent.click(save)
      await waitFor(() => expect(refreshed).toHaveBeenCalledTimes(1))
      expect(save).toHaveAttribute('data-variant', 'default')
      expect(patches).toEqual([{
        mill_name: 'Frantoio',
        brand_color_primary: '#7a3e10',
        brand_color_secondary: '#6b8e23',
        brand_color_background: '',
        brand_color_highlight: '',
        brand_color_text: '',
      }])
    } finally {
      window.removeEventListener('oilmill:refresh-branding', refreshed)
    }
  })

  it('previews the draft on neutral surfaces, the buttons in the primary darkened while it does not read', () => {
    renderUi(<BrandingSection settings={SETTINGS} />)
    // the default terracotta: no note, the buttons in it darkened to 6.5:1
    expect(screen.queryByTestId('branding-primary-adjusted')).toBeNull()
    expect(screen.getByTestId('branding-preview-primary')).toHaveStyle({ backgroundColor: '#8e4c14', color: '#ffffff' })
    fireEvent.change(color('primary'), { target: { value: '#888888' } })
    expect(screen.getByTestId('branding-preview-primary')).toHaveStyle({ backgroundColor: '#5c5c5c', color: '#ffffff' })
    expect(screen.getByTestId('branding-primary-adjusted')).toHaveTextContent('i pulsanti usano il primario scurito, #5c5c5c')
    // a primary that reads already is used as it is
    fireEvent.change(color('primary'), { target: { value: '#5c3010' } })
    expect(screen.queryByTestId('branding-primary-adjusted')).toBeNull()
    expect(screen.getByTestId('branding-preview-primary')).toHaveStyle({ backgroundColor: '#5c3010' })
  })

  it('names the preview in the case of the other headings, not in capitals', () => {
    renderUi(<BrandingSection settings={SETTINGS} />)
    const heading = within(screen.getByTestId('branding-preview')).getByText('Anteprima')
    expect(heading.style.textTransform).toBe('')
  })

  it('warns when the primary would be taken for a state\'s colour', () => {
    renderUi(<BrandingSection settings={SETTINGS} />)
    // the default terracotta is apart from every state
    expect(screen.queryByTestId('branding-primary-status')).toBeNull()
    // a gold, darkened to read, lands on the warning's amber
    fireEvent.change(color('primary'), { target: { value: '#c8a000' } })
    expect(screen.getByTestId('branding-primary-status')).toHaveTextContent('somiglia al colore di avviso')
    // a grey is no state's colour
    fireEvent.change(color('primary'), { target: { value: '#555555' } })
    expect(screen.queryByTestId('branding-primary-status')).toBeNull()
  })

  it('shows a refused colour under its field', async () => {
    answer = () => json({ brand_color_primary: ['Colore non valido: usa il formato #rrggbb.'] }, 400)
    renderUi(<BrandingSection settings={SETTINGS} />)
    fireEvent.change(color('primary'), { target: { value: '#abc' } })
    fireEvent.click(screen.getByTestId('admin-branding-save'))
    expect(await screen.findByText('Colore non valido: usa il formato #rrggbb.')).toBeInTheDocument()
    expect(color('primary')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.queryByTestId('admin-branding-error')).toBeNull()
  })
})

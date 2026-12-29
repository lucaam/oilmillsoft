import { describe, expect, it } from 'vitest'
import { contrastRatio } from '../color'
import { DARK, NEUTRAL, actionColor, buildTheme, surfaceVariables } from '../theme'

// The mill's palette and four a mill could pick: pastel, very dark, washed out, loud.
const PALETTES = {
  default: {},
  pastel: { background: '#fdf6ff', highlight: '#f7d6e0', primary: '#f4b6c2', secondary: '#c6e2b5', text: '#8a8a8a' },
  dark: { background: '#2b2b2b', highlight: '#3a3a3a', primary: '#1a1a1a', secondary: '#202020', text: '#101010' },
  washed: { background: '#eeeeee', highlight: '#dddddd', primary: '#a0a0a0', secondary: '#b0b0b0', text: '#777777' },
  loud: { background: '#ffff00', highlight: '#00ffff', primary: '#ff00ff', secondary: '#00ff00', text: '#ff0000' },
}

// hue in degrees of a #rrggbb colour
function hue(hex) {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255)
  const max = Math.max(r, g, b)
  const delta = max - Math.min(r, g, b)
  if (delta === 0) return 0
  const h = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4
  return (h * 60 + 360) % 360
}

describe.each(Object.entries(PALETTES))('the theme of the %s palette', (_name, colors) => {
  const theme = buildTheme({ colors })
  const { light, dark } = surfaceVariables(theme)
  const brand = theme.colors.brand
  const page = light['--app-page']
  const chrome = light['--app-chrome']

  it('reads the text, the muted text and the placeholders on every light surface', () => {
    for (const surface of ['#ffffff', page, chrome, light['--app-selection']]) {
      expect(contrastRatio(light['--mantine-color-text'], surface)).toBeGreaterThanOrEqual(7)
      expect(contrastRatio(light['--mantine-color-dimmed'], surface)).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrastRatio(light['--mantine-color-placeholder'], '#ffffff')).toBeGreaterThanOrEqual(4.5)
  })

  it('reads the primary as text on every light surface and white on the primary', () => {
    const primary = brand[theme.primaryShade.light]
    for (const surface of ['#ffffff', page, chrome, light['--app-selection'], brand[0]]) {
      expect(contrastRatio(primary, surface)).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrastRatio('#ffffff', primary)).toBeGreaterThanOrEqual(6.5)
  })

  it('draws the borders of the controls at 3:1 on white and on the page (WCAG 1.4.11)', () => {
    expect(contrastRatio(theme.colors.gray[4], '#ffffff')).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(theme.colors.gray[4], page)).toBeGreaterThanOrEqual(3)
  })

  it('keeps the surfaces neutral whatever the mill picks', () => {
    expect(page).toBe(NEUTRAL[0])
    expect(light['--mantine-color-default-border']).toBe(NEUTRAL[2])
    expect(theme.colors.gray).toEqual([...NEUTRAL])
  })

  it('reads in dark mode: text, muted text, primary and the borders of the controls on the cards', () => {
    const card = DARK[7]
    expect(contrastRatio(DARK[0], card)).toBeGreaterThanOrEqual(7)
    expect(contrastRatio(DARK[2], card)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(DARK[0], dark['--app-page'])).toBeGreaterThanOrEqual(7)
    expect(contrastRatio(brand[theme.primaryShade.dark], card)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(DARK[4], card)).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(DARK[0], dark['--app-selection'])).toBeGreaterThanOrEqual(7)
  })

  it('writes the status colours readable on white, the warning apart from the primary', () => {
    for (const name of ['red', 'green', 'yellow', 'blue']) {
      expect(contrastRatio(theme.colors[name][6], '#ffffff')).toBeGreaterThanOrEqual(4.5)
    }
  })
})

describe('the primary of the actions', () => {
  it('is the mill\'s terracotta darkened to 6.5:1, a colour that reads already is kept', () => {
    expect(actionColor('#a95a18')).toBe('#8e4c14')
    expect(actionColor('#7a3e10')).toBe('#7a3e10')
    expect(contrastRatio(actionColor('#f4b6c2'), '#ffffff')).toBeGreaterThanOrEqual(6.5)
  })

  it('tells the warning\'s amber from the default terracotta by hue', () => {
    const theme = buildTheme()
    const gap = Math.abs(hue(theme.colors.yellow[6]) - hue(theme.colors.brand[6]))
    expect(gap).toBeGreaterThanOrEqual(15)
  })
})

describe('the buttons', () => {
  it('are neutral by default, and a coloured one left at the default is light in its colour', () => {
    const theme = buildTheme()
    expect(theme.components.Button.defaultProps.variant).toBe('default')
    // Mantine passes the primary as the colour of a button that names none
    const neutral = theme.variantColorResolver({ variant: 'default', color: theme.primaryColor, theme, gradient: theme.defaultGradient })
    expect(neutral.border).toBe('1px solid var(--app-button-border)')
    const danger = theme.variantColorResolver({ variant: 'default', color: 'red', theme, gradient: theme.defaultGradient })
    expect(danger.background).toBe(theme.variantColorResolver({ variant: 'light', color: 'red', theme, gradient: theme.defaultGradient }).background)
    expect(danger.border).not.toBe('1px solid var(--app-button-border)')
  })
})

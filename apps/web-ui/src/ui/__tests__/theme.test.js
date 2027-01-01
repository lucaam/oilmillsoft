import { describe, expect, it } from 'vitest'
import { contrastRatio, mix } from '../color'
import { DARK, NEUTRAL, TONES, actionColor, buildTheme, statusLookalikes, surfaceVariables } from '../theme'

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

  it('names the states a primary would be taken for, never for the default terracotta or a grey', () => {
    expect(statusLookalikes(actionColor('#a95a18'))).toEqual([])
    expect(statusLookalikes(actionColor('#c8a000'))).toEqual(['yellow'])
    expect(statusLookalikes('#b00020')).toEqual(['red'])
    expect(statusLookalikes('#555555')).toEqual([])
  })

  it('tells the warning\'s amber from the default terracotta by hue', () => {
    const theme = buildTheme()
    const gap = Math.abs(hue(theme.colors.yellow[6]) - hue(theme.colors.brand[6]))
    expect(gap).toBeGreaterThanOrEqual(15)
  })
})

describe('the buttons', () => {
  it('are neutral by default; a coloured one left at the default keeps the neutral surface, its text in the colour', () => {
    const theme = buildTheme()
    expect(theme.components.Button.defaultProps.variant).toBe('default')
    // Mantine passes the primary as the colour of a button that names none
    const neutral = theme.variantColorResolver({ variant: 'default', color: theme.primaryColor, theme, gradient: theme.defaultGradient })
    expect(neutral.border).toBe('1px solid var(--app-button-border)')
    expect(neutral.color).toBe('var(--mantine-color-default-color)')
    const danger = theme.variantColorResolver({ variant: 'default', color: 'red', theme, gradient: theme.defaultGradient })
    expect(danger.background).toBe(neutral.background)
    expect(danger.border).toBe(neutral.border)
    expect(danger.color).toBe('var(--mantine-color-red-light-color)')
  })

  it('label a filled element with the scheme\'s colour where it sets one (dark text in dark mode)', () => {
    const theme = buildTheme()
    const filled = theme.variantColorResolver({ variant: 'filled', color: 'red', theme, gradient: theme.defaultGradient })
    expect(filled.color).toMatch(/^var\(--app-on-filled, /)
  })

  it('label the active page of a list the same way, in both modes', () => {
    for (const touch of [false, true]) {
      const theme = buildTheme({ touch })
      const vars = theme.components.Pagination.vars(theme, {})
      expect(vars.root['--pagination-active-color']).toBe('var(--app-on-filled, var(--mantine-color-white))')
      if (touch) expect(vars.root['--pagination-control-size']).toBe('calc(3rem * var(--mantine-scale))')
    }
    const { dark } = surfaceVariables(buildTheme())
    const theme = buildTheme()
    expect(contrastRatio(dark['--app-on-filled'], theme.colors.brand[theme.primaryShade.dark])).toBeGreaterThanOrEqual(4.5)
  })
})

it('names the height of a control in each mode, for the rows that must line up with one', () => {
  expect(surfaceVariables(buildTheme()).variables['--app-control-height']).toBe('calc(2.25rem * var(--mantine-scale))')
  expect(surfaceVariables(buildTheme({ touch: true })).variables['--app-control-height']).toBe('calc(3rem * var(--mantine-scale))')
})

// what Mantine 9 changed by default and the theme keeps as it was
it('keeps the labels at 500, closed panels mounted and hidden, and dialogs without a border', () => {
  const theme = buildTheme()
  expect(theme.fontWeights.medium).toBe('500')
  expect(theme.components.Accordion.defaultProps.keepMountedMode).toBe('display-none')
  expect(theme.components.Collapse.defaultProps.keepMountedMode).toBe('display-none')
  expect(theme.components.Dialog.defaultProps.withBorder).toBe(false)
})

describe.each(Object.entries(PALETTES))('the variants of the %s palette', (_name, colors) => {
  const theme = buildTheme({ colors })
  const { light, dark } = surfaceVariables(theme)
  const accents = ['brand', 'secondary', 'highlight', 'red', 'green', 'yellow', 'blue']

  it('write light, subtle and outline text that reads on every light surface and on its own tint', () => {
    for (const name of accents) {
      const text = light[`--mantine-color-${name}-light-color`]
      const shade6 = theme.colors[name][6]
      for (const surface of ['#ffffff', NEUTRAL[0], light['--app-selection']]) {
        expect(contrastRatio(text, surface), `${name} on ${surface}`).toBeGreaterThanOrEqual(4.5)
        expect(contrastRatio(text, mix(surface, shade6, 0.1)), `${name} on its tint over ${surface}`).toBeGreaterThanOrEqual(4.5)
      }
      expect(light[`--mantine-color-${name}-outline`]).toBe(text)
      // the tint the text is measured on is the one the theme sets (Mantine 9's own is solid)
      const [r, g, b] = [1, 3, 5].map((at) => parseInt(shade6.slice(at, at + 2), 16))
      expect(light[`--mantine-color-${name}-light`]).toBe(`rgba(${r}, ${g}, ${b}, 0.1)`)
    }
  })

  it('write them readable in dark mode too, on the cards, the page, the default buttons and a selected row with their tint', () => {
    for (const name of accents) {
      const text = dark[`--mantine-color-${name}-light-color`]
      const shade6 = theme.colors[name][6]
      // dark.6: a default button or a field (the count on a quick filter's chip)
      for (const surface of [DARK[6], DARK[7], DARK[8], dark['--app-selection']]) {
        expect(contrastRatio(text, surface), `${name} on ${surface} itself`).toBeGreaterThanOrEqual(4.5)
        expect(contrastRatio(text, mix(surface, shade6, 0.22)), `${name} on ${surface}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('write the text of a state at 4.5:1 on every surface of both schemes, the dark cards, drawers and fields included', () => {
    for (const [tone, name] of Object.entries(TONES)) {
      expect(light[`--app-text-${tone}`], tone).toBe(light[`--mantine-color-${name}-light-color`])
      for (const surface of ['#ffffff', NEUTRAL[0], NEUTRAL[1], light['--app-selection']]) {
        expect(contrastRatio(light[`--app-text-${tone}`], surface), `${tone} on ${surface}`).toBeGreaterThanOrEqual(4.5)
      }
      for (const surface of [DARK[6], DARK[7], DARK[8], dark['--app-selection']]) {
        expect(contrastRatio(dark[`--app-text-${tone}`], surface), `${tone} on ${surface} (dark)`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('write a field\'s error and the required mark as the danger state, readable in both schemes', () => {
    expect(light['--mantine-color-error']).toBe(light['--app-text-danger'])
    expect(dark['--mantine-color-error']).toBe(dark['--app-text-danger'])
    for (const surface of [DARK[6], DARK[7]]) expect(contrastRatio(dark['--mantine-color-error'], surface)).toBeGreaterThanOrEqual(4.5)
  })

  it('write the placeholders of dark mode readable in a field and on a card', () => {
    for (const surface of [DARK[6], DARK[7]]) {
      expect(contrastRatio(dark['--mantine-color-placeholder'], surface)).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('draw the filled progress bars of dark mode at 3:1 on their track (WCAG 1.4.11)', () => {
    const track = dark['--app-progress-track']
    for (const name of accents) {
      expect(contrastRatio(theme.colors[name][theme.primaryShade.dark], track), name).toBeGreaterThanOrEqual(3)
    }
  })

  it('fill a secondary progress bar at 3:1 on its track, the cards, the page and a highlighted card, in both schemes', () => {
    const lightFill = light['--app-progress-secondary']
    // Mantine's track in light mode is gray.2
    for (const background of ['#ffffff', NEUTRAL[0], light['--app-selection'], NEUTRAL[2]]) {
      expect(contrastRatio(lightFill, background), `light on ${background}`).toBeGreaterThanOrEqual(3)
    }
    const darkFill = dark['--app-progress-secondary']
    for (const background of [DARK[7], DARK[8], DARK[5], dark['--app-selection'], dark['--app-progress-track']]) {
      expect(contrastRatio(darkFill, background), `dark on ${background}`).toBeGreaterThanOrEqual(3)
    }
  })

  it('label the filled elements of dark mode in dark text that reads on every fill', () => {
    for (const name of [...accents, 'gray']) {
      const fill = theme.colors[name][theme.primaryShade.dark]
      expect(contrastRatio(dark['--app-on-filled'], fill), name).toBeGreaterThanOrEqual(4.5)
    }
  })
})

// Mantine 9 made them solid with a darker text: a neutral badge, a subtle icon's hover. In dark mode
// Mantine 8 tints with gray at the primary's dark shade minus 2: gray.2, or gray.1 for the dark and
// loud palettes, whose primary is drawn at shade 3.
const NEUTRAL_DARK_TINT = { default: '226, 221, 214', pastel: '226, 221, 214', dark: '238, 236, 232', washed: '226, 221, 214', loud: '238, 236, 232' }

describe.each(Object.entries(PALETTES))('the neutral variants of the %s palette', (name, colors) => {
  it('are drawn as Mantine 8 did, a tint of gray.6, and in dark mode of a lighter gray', () => {
    const { light, dark } = surfaceVariables(buildTheme({ colors }))
    const grays = (variables) => Object.fromEntries(Object.entries(variables).filter(([variable]) => variable.startsWith('--mantine-color-gray-')))
    expect(grays(light)).toEqual({
      '--mantine-color-gray-light': 'rgba(101, 92, 84, 0.1)',
      '--mantine-color-gray-light-hover': 'rgba(101, 92, 84, 0.12)',
      '--mantine-color-gray-light-color': 'var(--mantine-color-gray-6)',
      '--mantine-color-gray-outline': 'var(--mantine-color-gray-6)',
      '--mantine-color-gray-outline-hover': 'rgba(101, 92, 84, 0.05)',
    })
    expect(grays(dark)).toEqual({
      '--mantine-color-gray-light': `rgba(${NEUTRAL_DARK_TINT[name]}, 0.15)`,
      '--mantine-color-gray-light-hover': `rgba(${NEUTRAL_DARK_TINT[name]}, 0.2)`,
      '--mantine-color-gray-light-color': 'var(--mantine-color-gray-0)',
      '--mantine-color-gray-outline': 'var(--mantine-color-gray-0)',
      '--mantine-color-gray-outline-hover': 'rgba(246, 245, 242, 0.05)',
    })
  })
})

it('fills the secondary progress bars of the default palette with secondary.8 in light mode, secondary.6 in dark mode', () => {
  const { light, dark } = surfaceVariables(buildTheme())
  expect(light['--app-progress-secondary']).toBe('#6b6a3f')
  expect(dark['--app-progress-secondary']).toBe('#9e9c5c')
})

describe('the progress bars of dark mode', () => {
  it('stand out at 3:1 from their track and the cards with the default palette, the shades the pages pick included', () => {
    const theme = buildTheme()
    const { dark } = surfaceVariables(theme)
    const track = dark['--app-progress-track']
    // brand.5: the dashboard and the capacity of the queue; the secondary progress: a partita
    // milling and the TV's pages
    for (const fill of [theme.colors.brand[5], dark['--app-progress-secondary'], theme.colors.brand[theme.primaryShade.dark]]) {
      expect(contrastRatio(fill, track), fill).toBeGreaterThanOrEqual(3)
    }
    for (const fill of [theme.colors.brand[5], dark['--app-progress-secondary']]) {
      expect(contrastRatio(fill, DARK[7]), `${fill} on the card`).toBeGreaterThanOrEqual(3)
    }
  })
})

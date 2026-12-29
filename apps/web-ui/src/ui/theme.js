import { createTheme, defaultVariantColorsResolver, parseThemeColor } from '@mantine/core'
import { contrastRatio, isHexColor, mix, readableShade, scale } from './color'
import classes from './theme.module.css'

// The product's palette. A mill may replace any of the five colours in its settings
// (`brand_colors` of /app-settings/); an empty or invalid value keeps the default.
export const DEFAULT_BRAND_COLORS = Object.freeze({
  background: '#f8edd8',
  highlight: '#e0b873',
  primary: '#a95a18',
  secondary: '#9e9c5c',
  text: '#362518',
})

export const BRAND_COLOR_KEYS = Object.freeze(Object.keys(DEFAULT_BRAND_COLORS))

export function brandColors(overrides) {
  const colors = { ...DEFAULT_BRAND_COLORS }
  for (const key of BRAND_COLOR_KEYS) {
    if (isHexColor(overrides?.[key])) colors[key] = overrides[key].toLowerCase()
  }
  return colors
}

// Status colours, each with shade 6 readable on white. They never come from the mill's palette;
// the warning's amber (43°) stays apart from a terracotta primary (24°).
const STATUS_BASES = {
  red: '#b3261e',
  green: '#3f7d3a',
  yellow: '#8a6400',
  blue: '#2f6690',
}

// The surfaces are neutral and the same for every mill: the mill's colours are accents (60-30-10).
// Mantine's gray scale in warm tones: 0 the page, 1 hovers and disabled fields, 2 the decorative
// borders, 4 the borders of the controls (inputs, checkboxes, radios: 3:1, WCAG 1.4.11), 5 the
// placeholders, 6 the muted text.
export const NEUTRAL = Object.freeze(['#f6f5f2', '#eeece8', '#e2ddd6', '#cdc7bf', '#8c847b', '#7a726a', '#655c54', '#4f4740', '#3d3630', '#2b2521'])
// Mantine's dark scale: 0 the text, 2 the muted text, 4 the borders of the controls, 5 the
// decorative ones, 7 the cards, 8 the page.
export const DARK = Object.freeze(['#ece8e3', '#d6d0c8', '#b3aba2', '#948c83', '#7a726a', '#3a3631', '#2e2a26', '#24211e', '#1c1a18', '#141210'])
const CHROME = '#fcfbf9'
const DISABLED_TEXT = '#9a938b'

// The primary of the actions: the mill's colour darkened until it reads 6.5:1 on white, so any
// colour a mill picks gives readable links, active items and white text on its buttons.
const ACTION_CONTRAST = 6.5
export function actionColor(base) {
  for (let step = 0; step <= 100; step += 1) {
    const color = mix(base, '#000000', step / 100)
    if (contrastRatio(color, '#ffffff') >= ACTION_CONTRAST) return color
  }
  return '#000000'
}

// The lighter shade (from 5 down) that reads on the dark cards, for the primary in dark mode.
function darkShade(shades) {
  for (let index = 5; index >= 0; index -= 1) {
    if (contrastRatio(shades[index], DARK[7]) >= 4.5) return index
  }
  return 0
}

// The text in the mill's colour while it reads 7:1 on the page, else the darkest neutral.
const readableText = (text) => (contrastRatio(text, NEUTRAL[0]) >= 7 ? text : NEUTRAL[9])

// The tint of a selected row: the mill's highlight, light enough for the muted text and the primary.
function selectionTint(highlight, primary) {
  for (let step = 78; step <= 100; step += 1) {
    const tint = mix(highlight, '#ffffff', step / 100)
    if (contrastRatio(primary, tint) >= 4.5 && contrastRatio(NEUTRAL[6], tint) >= 4.5) return tint
  }
  return '#ffffff'
}

// Light and subtle variants write in shade 6 of the colour: where shade 6 is too light to read
// on white (the olive, a pale colour a mill picked), they write in its first readable shade.
// A button left at the default variant with a colour of its own (a danger or a warning action) is
// light in that colour: the default variant is neutral and would hide the meaning.
// (Mantine passes the primary as the colour of a button that names none.)
function readableVariants(given) {
  const colored = given.variant === 'default' && Boolean(given.color) && ![given.theme.primaryColor, 'gray', 'dark'].includes(given.color)
  const input = colored ? { ...given, variant: 'light' } : given
  const resolved = defaultVariantColorsResolver(input)
  if (input.variant === 'default') return { ...resolved, border: '1px solid var(--app-button-border)' }
  if (!['light', 'subtle', 'outline', 'transparent'].includes(input.variant)) return resolved
  const parsed = parseThemeColor({ color: input.color || input.theme.primaryColor, theme: input.theme })
  const shades = parsed.isThemeColor ? input.theme.colors[parsed.color] : null
  if (!shades || !isHexColor(shades[6])) return resolved
  const shade = readableShade(shades, '#ffffff')
  if (shade === 6) return resolved
  const color = `var(--mantine-color-${parsed.color}-${shade})`
  return input.variant === 'outline'
    ? { ...resolved, color, border: `1px solid ${color}` }
    : { ...resolved, color, hoverColor: color }
}

const TOUCH_SIZE = 'lg' // inputs and buttons 50 px: above the 48 px touch target

function sizeDefaults(size, iconSize) {
  const withSize = { defaultProps: { size } }
  return {
    // neutral unless a view marks its one primary action filled
    Button: { defaultProps: { size, variant: 'default' } },
    TextInput: withSize,
    PasswordInput: withSize,
    Textarea: withSize,
    Select: withSize,
    MultiSelect: withSize,
    NativeSelect: withSize,
    Autocomplete: withSize,
    TagsInput: withSize,
    FileInput: withSize,
    SegmentedControl: withSize,
    Checkbox: { defaultProps: { size: size === TOUCH_SIZE ? 'md' : 'sm' } },
    Radio: { defaultProps: { size: size === TOUCH_SIZE ? 'md' : 'sm' } },
    Switch: { defaultProps: { size: size === TOUCH_SIZE ? 'lg' : 'sm' } },
    ActionIcon: { defaultProps: { size: iconSize } },
    // CloseButton has no input-* sizes: a number keeps the X small in a 48 px target
    CloseButton: { defaultProps: size === TOUCH_SIZE ? { size: 48, iconSize: 22 } : {} },
    Pagination: { defaultProps: { size: size === TOUCH_SIZE ? 'lg' : 'sm' } },
    DateInput: withSize,
    DatePickerInput: withSize,
    DateTimePicker: withSize,
    TimeInput: withSize,
    NavLink: { classNames: { root: classes.navLink }, styles: { root: { minHeight: size === TOUCH_SIZE ? 48 : 36, borderRadius: 'var(--mantine-radius-md)' } } },
    ...(size === TOUCH_SIZE ? { Tabs: { styles: { tab: { minHeight: 48 } } } } : {}),
  }
}

export function buildTheme({ colors: given, touch = false } = {}) {
  const colors = brandColors(given)
  const action = actionColor(colors.primary)
  const primary = scale(action)
  const secondary = scale(colors.secondary)
  const text = readableText(colors.text)
  return createTheme({
    primaryColor: 'brand',
    primaryShade: { light: 6, dark: darkShade(primary) },
    autoContrast: true,
    luminanceThreshold: 0.3,
    black: text,
    white: '#ffffff',
    colors: {
      brand: primary,
      secondary,
      highlight: scale(colors.highlight),
      gray: [...NEUTRAL],
      dark: [...DARK],
      ...Object.fromEntries(Object.entries(STATUS_BASES).map(([name, base]) => [name, scale(base)])),
    },
    variantColorResolver: readableVariants,
    fontFamily: '"Inter Variable", Inter, system-ui, sans-serif',
    headings: {
      fontFamily: '"Inter Variable", Inter, system-ui, sans-serif',
      fontWeight: '650',
    },
    defaultRadius: 'md',
    cursorType: 'pointer',
    focusRing: 'auto',
    components: {
      ...sizeDefaults(touch ? TOUCH_SIZE : 'sm', touch ? 'input-lg' : 'md'),
      // also on keyboard focus and on touch: a tablet has no hover (WCAG 2.1.1, 1.4.13)
      Tooltip: { defaultProps: { withArrow: true, openDelay: 300, multiline: true, maw: 320, events: { hover: true, focus: true, touch: true } } },
      Drawer: { defaultProps: { position: 'right', size: 'lg', padding: 'lg' } },
      Modal: { defaultProps: { centered: true, padding: 'lg' } },
      Paper: { defaultProps: { radius: 'md' } },
      // a state is read whole: a crowded table or header row gives the room to the other columns
      // (Mantine's badge shrinks to an ellipsis, «B…» for Bozza)
      Badge: { defaultProps: { variant: 'light', radius: 'sm' }, styles: { root: { minWidth: 'max-content' } } },
    },
    other: { brand: colors, text, action, selection: selectionTint(colors.highlight, action), touch },
  })
}

// The page, surfaces, borders and muted text: neutral. The mill's background tints only the
// panel of the login page.
export function surfaceVariables(theme) {
  const { background } = theme.other.brand
  return {
    variables: {},
    light: {
      '--mantine-color-body': '#ffffff',
      '--mantine-color-text': theme.other.text,
      '--mantine-color-dimmed': NEUTRAL[6],
      '--mantine-color-placeholder': NEUTRAL[5],
      '--mantine-color-default-border': NEUTRAL[2],
      '--mantine-color-disabled': NEUTRAL[1],
      '--mantine-color-disabled-color': DISABLED_TEXT,
      '--mantine-color-disabled-border': NEUTRAL[2],
      '--app-page': NEUTRAL[0],
      '--app-chrome': CHROME,
      '--app-chrome-border': NEUTRAL[2],
      '--app-button-border': NEUTRAL[3],
      '--app-selection': theme.other.selection,
      '--app-brand-surface': background,
    },
    dark: {
      '--mantine-color-default-border': DARK[5],
      '--app-page': DARK[8],
      '--app-chrome': DARK[7],
      '--app-chrome-border': DARK[5],
      '--app-button-border': DARK[4],
      '--app-selection': mix(theme.colors.brand[darkShade(theme.colors.brand)], DARK[7], 0.82),
      '--app-brand-surface': DARK[7],
    },
  }
}

import { createTheme, defaultVariantColorsResolver, parseThemeColor } from '@mantine/core'
import { contrastRatio, isHexColor, mix, readableShade, scale } from './color'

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

// Status colours, each with shade 6 readable on white.
const STATUS_BASES = {
  red: '#b3261e',
  green: '#3f7d3a',
  yellow: '#9a6212',
  blue: '#2f6690',
}

// Mantine's dark scale (dark[7] is the page, dark[0] the text) in the warm tones of `text`.
function darkScale(text, background) {
  const ink = mix(text, '#000000', 0.55)
  return [
    mix(background, '#ffffff', 0.2),
    mix(background, text, 0.25),
    mix(background, text, 0.45),
    mix(text, background, 0.35),
    mix(text, background, 0.12),
    mix(text, ink, 0.25),
    mix(text, ink, 0.5),
    mix(text, ink, 0.72),
    mix(text, ink, 0.86),
    ink,
  ]
}

// Light and subtle variants write in shade 6 of the colour: where shade 6 is too light to read
// on white (the olive, a pale colour a mill picked), they write in its first readable shade.
function readableVariants(input) {
  const resolved = defaultVariantColorsResolver(input)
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
    Button: withSize,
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
    NavLink: { styles: { root: { minHeight: size === TOUCH_SIZE ? 48 : 36, borderRadius: 'var(--mantine-radius-md)' } } },
    ...(size === TOUCH_SIZE ? { Tabs: { styles: { tab: { minHeight: 48 } } } } : {}),
  }
}

export function buildTheme({ colors: given, touch = false } = {}) {
  const colors = brandColors(given)
  const primary = scale(colors.primary)
  const secondary = scale(colors.secondary)
  return createTheme({
    primaryColor: 'brand',
    primaryShade: { light: 6, dark: 5 },
    autoContrast: true,
    luminanceThreshold: 0.3,
    black: colors.text,
    white: '#ffffff',
    colors: {
      brand: primary,
      secondary,
      highlight: scale(colors.highlight),
      dark: darkScale(colors.text, colors.background),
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
    other: { brand: colors, touch },
  })
}

// The page, surfaces, borders and muted text of the app in the brand's tones.
export function surfaceVariables(theme) {
  const { background, text, highlight } = theme.other.brand
  const page = mix(background, '#ffffff', 0.55)
  const dimmed = mix(text, background, 0.32)
  return {
    variables: {},
    light: {
      '--mantine-color-body': '#ffffff',
      '--mantine-color-text': text,
      '--mantine-color-dimmed': contrastRatio(dimmed, page) >= 4.5 ? dimmed : mix(text, background, 0.25),
      '--mantine-color-default-border': mix(highlight, '#ffffff', 0.45),
      '--app-page': page,
      '--app-chrome': background,
      '--app-chrome-border': mix(highlight, background, 0.45),
    },
    dark: {
      '--app-page': theme.colors.dark[8],
      '--app-chrome': theme.colors.dark[7],
      '--app-chrome-border': theme.colors.dark[5],
    },
  }
}

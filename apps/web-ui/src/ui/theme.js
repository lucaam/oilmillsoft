import { DEFAULT_THEME, createTheme, defaultVariantColorsResolver, mergeMantineTheme, parseThemeColor, rem, v8CssVariablesResolver } from '@mantine/core'
import { contrastRatio, isHexColor, mix, scale } from './color'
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
// Mantine's dark scale: 0 the text, 2 the muted text and the placeholders, 4 the borders of the
// controls, 5 the decorative ones, 6 the fields and default buttons, 7 the cards, 8 the page.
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

// Hue (degrees) and saturation (0-1) of a #rrggbb colour.
function hueAndSaturation(hex) {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  const lightness = (max + min) / 2
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1))
  if (delta === 0) return { hue: 0, saturation }
  const h = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4
  return { hue: (h * 60 + 360) % 360, saturation }
}

// The status colours a mill's primary would be taken for: within 15° of hue, both saturated.
export function statusLookalikes(primary) {
  const own = hueAndSaturation(primary)
  if (own.saturation < 0.25) return []
  return Object.entries(STATUS_BASES).filter(([, base]) => {
    const status = hueAndSaturation(base)
    const gap = Math.abs(own.hue - status.hue)
    return Math.min(gap, 360 - gap) < 15
  }).map(([name]) => name)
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

// The variants of a colour: a button left at the default variant with a colour of its own (a
// danger or a warning action) keeps the neutral surface and border, its text in the colour (the
// default variant would hide the meaning, a light one would outweigh the view's primary). The
// label of a filled element is --app-on-filled where a scheme sets it (dark text in dark mode).
// Light, subtle and outline variants read their colours from the CSS variables surfaceVariables
// sets per scheme. (Mantine passes the primary as the colour of a button that names none.)
function readableVariants(given) {
  const colored = given.variant === 'default' && Boolean(given.color) && ![given.theme.primaryColor, 'gray', 'dark'].includes(given.color)
  const resolved = defaultVariantColorsResolver(given)
  if (given.variant === 'default') {
    const parsed = colored ? parseThemeColor({ color: given.color, theme: given.theme }) : null
    const color = parsed?.isThemeColor ? `var(--mantine-color-${parsed.color}-light-color)` : resolved.color
    return { ...resolved, color, hoverColor: color, border: '1px solid var(--app-button-border)' }
  }
  if (given.variant === 'filled') return { ...resolved, color: `var(--app-on-filled, ${resolved.color})` }
  return resolved
}

// Touch: 48 px controls whatever size a page gives, in the desktop's 14 px type; 16 px in fields, or iOS zooms on focus.
const TOUCH_HEIGHT = rem(48)
const BODY_FZ = 'var(--mantine-font-size-sm)'
const IN_FIELD = rem(44)
// the vertical padding that makes a label of one line (line height 1.55) `height` px tall
const paddingFor = (height) => `calc(${rem(height / 2)} - 0.775em)`

// a control at least as wide as it is tall: a one-letter toggle («L» of the oil unit) is a target too
const TOUCH_WIDE = { minWidth: 'var(--app-control-height)' }

const TOUCH_COMPONENTS = {
  Button: { vars: () => ({ root: { '--button-height': TOUCH_HEIGHT, '--button-padding-x': rem(16), '--button-fz': BODY_FZ } }), styles: { root: TOUCH_WIDE } },
  ActionIcon: { vars: () => ({ root: { '--ai-size': TOUCH_HEIGHT } }) },
  Input: { vars: () => ({ wrapper: { '--input-height': TOUCH_HEIGHT, '--input-fz': 'var(--mantine-font-size-md)' } }) },
  Combobox: {
    vars: () => {
      const option = { '--combobox-option-fz': BODY_FZ, '--combobox-option-padding': `${paddingFor(48)} ${rem(12)}` }
      return { options: option, dropdown: option }
    },
  },
  Pagination: { vars: () => ({ root: { '--pagination-control-size': TOUCH_HEIGHT, '--pagination-control-fz': BODY_FZ } }) },
  // 4 px of the control around the label
  SegmentedControl: { vars: () => ({ root: { '--sc-padding': `${paddingFor(40)} ${rem(12)}`, '--sc-font-size': BODY_FZ } }), styles: { label: TOUCH_WIDE } },
  Menu: { styles: { item: { minHeight: TOUCH_HEIGHT } } },
  Tabs: { styles: { tab: { minHeight: TOUCH_HEIGHT } } },
  // a link drawn as a button («Imposta prezzo», a customer's name in a row)
  Anchor: { styles: (_theme, props) => (props.component === 'button' ? { root: { minHeight: TOUCH_HEIGHT } } : {}) },
  // a control inside a field fits its section, 46 px within the border: the password's eye, and
  // the X of a field (a string size, the field's: FileInput, a clearable Select, the search box);
  // a CloseButton of its own (a drawer's, a modal's) keeps the 48 px of its default size
  PasswordInput: { vars: () => ({ root: { '--psi-button-size': IN_FIELD, '--psi-icon-size': rem(20) } }) },
  CloseButton: { vars: (_theme, { size }) => (typeof size === 'string' ? { root: { '--cb-size': IN_FIELD, '--cb-icon-size': rem(20) } } : {}) },
  // the box of md with the label of the text (Mantine sizes the label with the box): the label's
  // line as tall as the box keeps the two aligned
  Checkbox: { vars: () => ({ root: { '--checkbox-size': rem(24) } }), styles: { label: { '--label-lh': rem(24) } } },
  Radio: { vars: () => ({ root: { '--radio-size': rem(24), '--radio-icon-size': rem(10) } }), styles: { label: { '--label-lh': rem(24) } } },
  Switch: {
    vars: () => ({
      root: { '--switch-height': rem(30), '--switch-width': rem(56), '--switch-thumb-size': rem(22), '--switch-label-font-size': rem(9), '--switch-track-label-padding': rem(3) },
    }),
    styles: { label: { '--label-lh': rem(30) } },
  },
}

// On a phone a wide modal (lg, or 620 px and more: a form, a list) takes the screen as a drawer
// does, and scrolls in it; a confirmation or a small dialog stays a box.
const coversPhone = (size) => ['lg', 'xl'].includes(size) || (typeof size === 'number' && size >= 620)
const phoneModal = (_theme, props) => (coversPhone(props.size) ? {
  inner: { padding: 0 },
  content: { flex: '0 0 100%', height: '100dvh', maxHeight: '100dvh', borderRadius: 0 },
  header: { borderRadius: 0 },
} : {})

function sizeDefaults(touch) {
  const withSize = { defaultProps: { size: 'sm' } }
  const components = {
    // neutral unless a view marks its one primary action filled
    Button: { defaultProps: { size: 'sm', variant: 'default' } },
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
    Checkbox: withSize,
    Radio: withSize,
    Switch: withSize,
    ActionIcon: { defaultProps: { size: 'md' } },
    // CloseButton has no input-* sizes: a number keeps the X small in a 48 px target
    CloseButton: { defaultProps: touch ? { size: 48, iconSize: 22 } : {} },
    // the active page's number in the filled elements' label (dark text on the dark scheme's fill)
    Pagination: { defaultProps: { size: 'sm' }, vars: () => ({ root: { '--pagination-active-color': 'var(--app-on-filled, var(--mantine-color-white))' } }) },
    DateInput: withSize,
    DatePickerInput: withSize,
    DateTimePicker: withSize,
    TimeInput: withSize,
    NavLink: { classNames: { root: classes.navLink }, styles: { root: { minHeight: touch ? 48 : 36, borderRadius: 'var(--mantine-radius-md)' } } },
  }
  if (!touch) return components
  return Object.fromEntries([...new Set([...Object.keys(components), ...Object.keys(TOUCH_COMPONENTS)])]
    .map((name) => [name, withTouch(components[name], TOUCH_COMPONENTS[name])]))
}

// The touch variant over a component's defaults: its CSS variables added to theirs, part by part.
function withTouch(base = {}, extra = {}) {
  const merged = { ...base, ...extra }
  if (base.vars && extra.vars) {
    merged.vars = (...args) => {
      const [own, more] = [base.vars(...args), extra.vars(...args)]
      return Object.fromEntries([...new Set([...Object.keys(own), ...Object.keys(more)])].map((part) => [part, { ...own[part], ...more[part] }]))
    }
  }
  return merged
}

// phone: the layout of a phone (modals); labels: the names the provider translates, { close, clearFile }
export function buildTheme({ colors: given, touch = false, phone = false, labels = {} } = {}) {
  const colors = brandColors(given)
  const sizes = sizeDefaults(touch)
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
    // Mantine 9 made its medium weight 600: the labels keep the 500 they had
    fontWeights: { medium: '500' },
    cursorType: 'pointer',
    focusRing: 'auto',
    components: {
      ...sizes,
      // every X has a name (a modal's, a toast's, a notice's); the label a page gives wins
      CloseButton: { ...sizes.CloseButton, defaultProps: { ...sizes.CloseButton.defaultProps, ...(labels.close ? { 'aria-label': labels.close } : {}) } },
      FileInput: { ...sizes.FileInput, defaultProps: { ...sizes.FileInput.defaultProps, ...(labels.clearFile ? { clearButtonProps: { 'aria-label': labels.clearFile } } : {}) } },
      // a required checkbox (an informativa to accept) marks its label as a required field does
      Checkbox: { ...sizes.Checkbox, classNames: (_theme, props) => (props.required ? { label: classes.required } : {}) },
      // also on keyboard focus and on touch: a tablet has no hover (WCAG 2.1.1, 1.4.13)
      Tooltip: { defaultProps: { withArrow: true, openDelay: 300, multiline: true, maw: 320, events: { hover: true, focus: true, touch: true } } },
      Drawer: { defaultProps: { position: 'right', size: 'lg', padding: 'lg' } },
      // a closed panel stays mounted and hidden, as in Mantine 8: Mantine 9's <Activity> ran its
      // effects again at each opening (a fresh read of the push settings in the notifications)
      Accordion: { defaultProps: { keepMountedMode: 'display-none' } },
      Collapse: { defaultProps: { keepMountedMode: 'display-none' } },
      Dialog: { defaultProps: { withBorder: false } },
      Modal: { defaultProps: { centered: true, padding: 'lg' }, ...(phone ? { styles: phoneModal } : {}) },
      Paper: { defaultProps: { radius: 'md' } },
      // a state is read whole: a crowded table or header row gives the room to the other columns
      // (Mantine's badge shrinks to an ellipsis, «B…» for Bozza)
      Badge: { defaultProps: { variant: 'light', radius: 'sm' }, styles: { root: { minWidth: 'max-content' } } },
    },
    other: { brand: colors, text, action, selection: selectionTint(colors.highlight, action), touch },
  })
}

// The colours with variants of their own; gray is the neutrals'.
const ACCENTS = Object.freeze(['brand', 'secondary', 'highlight', 'red', 'green', 'yellow', 'blue'])
// The text of a state outside its badge or notice (a count, a line of warning, a done mark):
// var(--app-text-warning) and the others, the words of the state's badge in either scheme.
export const TONES = Object.freeze({ warning: 'yellow', success: 'green', danger: 'red', info: 'blue' })
const toneText = (variables) => Object.fromEntries(Object.entries(TONES).map(([tone, name]) => [`--app-text-${tone}`, variables[`--mantine-color-${name}-light-color`]]))
const LIGHT_TINT = 0.1 // the light background: shade 6 at 10 %
const DARK_TINT = 0.22

function rgba(hex, alpha) {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16))
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

// The first shade, from `order`, that stands out at `ratio` from every background; past the scale,
// the last shade taken further towards `toward` (black in light mode, white in dark) until it does.
function firstShadeAt(ratio, shades, backgrounds, order, toward) {
  const reads = (color) => backgrounds.every((background) => contrastRatio(color, background) >= ratio)
  const index = order.find((candidate) => reads(shades[candidate]))
  if (index !== undefined) return shades[index]
  const last = shades[order[order.length - 1]]
  for (let step = 1; step <= 100; step += 1) {
    const color = mix(last, toward, step / 100)
    if (reads(color)) return color
  }
  return toward
}

// The text of a colour's variants: readable (4.5:1) on every surface and on the colour's own tint
// over each of them, so a badge or a light button stays readable on a page, a card or a selected row.
function variantText(shades, surfaces, tint, order, toward) {
  const backgrounds = surfaces.flatMap((surface) => [surface, mix(surface, shades[6], tint)])
  return firstShadeAt(4.5, shades, backgrounds, order, toward)
}

// `selection`: the scheme's selected row, a surface too
function accentVariables(theme, scheme, selection) {
  const variables = {}
  for (const name of ACCENTS) {
    const shades = theme.colors[name]
    if (scheme === 'light') {
      const color = variantText(shades, ['#ffffff', NEUTRAL[0], selection], LIGHT_TINT, [6, 7, 8, 9], '#000000')
      // the tint the text is measured on (Mantine 9's own light background is the solid shade 1)
      Object.assign(variables, {
        [`--mantine-color-${name}-light`]: rgba(shades[6], LIGHT_TINT),
        [`--mantine-color-${name}-light-hover`]: rgba(shades[6], LIGHT_TINT + 0.02),
        [`--mantine-color-${name}-light-color`]: color,
        [`--mantine-color-${name}-outline`]: color,
      })
    } else {
      // the cards and the page, the default buttons and fields (a count on a chip), a selected row
      const color = variantText(shades, [DARK[6], DARK[7], DARK[8], selection], DARK_TINT, [5, 4, 3, 2, 1, 0], '#ffffff')
      Object.assign(variables, {
        [`--mantine-color-${name}-light`]: rgba(shades[6], DARK_TINT),
        [`--mantine-color-${name}-light-hover`]: rgba(shades[6], DARK_TINT + 0.08),
        [`--mantine-color-${name}-light-color`]: color,
        [`--mantine-color-${name}-outline`]: color,
      })
    }
  }
  return { ...variables, ...toneText(variables) }
}

// A progress bar in the secondary colour (a partita milling, the TV's pages): its fill stands out at
// 3:1 from its track and from the cards, the page and a highlighted card around it (WCAG 1.4.11).
function secondaryProgress(theme, scheme, selection) {
  const shades = theme.colors.secondary
  // a card waiting to sync (default-hover) is gray.0 in light mode, the page's, and dark.5 in dark mode
  if (scheme === 'light') return firstShadeAt(3, shades, ['#ffffff', NEUTRAL[0], selection, NEUTRAL[2]], [8, 9], '#000000')
  return firstShadeAt(3, shades, [DARK[7], DARK[8], DARK[5], selection, DARK[9]], [6, 5, 4, 3, 2, 1, 0], '#ffffff')
}

// The light and outline variants of gray, the neutrals' (a neutral badge, a subtle icon's hover),
// as Mantine 8 drew them: Mantine 9 made them solid, with a darker text.
const NEUTRAL_VARIANTS = /^--mantine-color-gray-(light|light-hover|light-color|outline|outline-hover)$/
function neutralVariants(theme) {
  // the resolver reads the whole theme: Mantine's defaults under ours, as the provider merges them
  const v8 = v8CssVariablesResolver(mergeMantineTheme(DEFAULT_THEME, theme))
  const pick = (scheme) => Object.fromEntries(Object.entries(v8[scheme]).filter(([name]) => NEUTRAL_VARIANTS.test(name)))
  return { light: pick('light'), dark: pick('dark') }
}

// The page, surfaces, borders and muted text: neutral. The mill's background tints only the
// panel of the login page.
export function surfaceVariables(theme) {
  const { background } = theme.other.brand
  const neutral = neutralVariants(theme)
  const darkSelection = mix(theme.colors.brand[darkShade(theme.colors.brand)], DARK[7], 0.82)
  const [lightAccents, darkAccents] = [accentVariables(theme, 'light', theme.other.selection), accentVariables(theme, 'dark', darkSelection)]
  return {
    // the height of a control in this mode (a button's): a row with and a row without one line up
    // the least size of a target no Mantine size covers (a section of the navigation, a link,
    // a sortable header, a row's checkbox): 48 px in touch mode, its own size on a desktop
    variables: { '--app-control-height': theme.other.touch ? TOUCH_HEIGHT : rem(36), '--app-touch-target': theme.other.touch ? TOUCH_HEIGHT : '0px' },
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
      '--app-control-border': NEUTRAL[4],
      '--app-selection': theme.other.selection,
      '--app-brand-surface': background,
      '--app-progress-secondary': secondaryProgress(theme, 'light', theme.other.selection),
      ...lightAccents,
      // a field's error and the required mark are the danger state's text (Mantine's dark one is red.8, 1.5:1)
      '--mantine-color-error': lightAccents['--app-text-danger'],
      ...neutral.light,
    },
    dark: {
      '--mantine-color-placeholder': DARK[2],
      '--mantine-color-default-border': DARK[5],
      '--app-page': DARK[8],
      '--app-chrome': DARK[7],
      '--app-chrome-border': DARK[5],
      '--app-button-border': DARK[4],
      '--app-control-border': DARK[4],
      '--app-selection': darkSelection,
      '--app-brand-surface': DARK[7],
      // the filled elements' label: dark on the lighter fills of the dark scheme
      '--app-on-filled': DARK[9],
      // a progress bar's track: the darkest neutral, so the bars' lighter fills stand out (WCAG 1.4.11)
      '--app-progress-track': DARK[9],
      '--app-progress-secondary': secondaryProgress(theme, 'dark', darkSelection),
      ...darkAccents,
      '--mantine-color-error': darkAccents['--app-text-danger'],
      ...neutral.dark,
    },
  }
}

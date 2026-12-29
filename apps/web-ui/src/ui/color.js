// Colour arithmetic for the theme: hex in, hex out, sRGB mixing and WCAG 2.2 contrast.

const HEX = /^#[0-9a-f]{6}$/i

export const isHexColor = (value) => typeof value === 'string' && HEX.test(value)

function toRgb(hex) {
  const value = hex.slice(1)
  return [0, 2, 4].map((start) => parseInt(value.slice(start, start + 2), 16))
}

function toHex(rgb) {
  return `#${rgb.map((channel) => Math.round(Math.min(255, Math.max(0, channel))).toString(16).padStart(2, '0')).join('')}`
}

// `ratio` 0 gives `from`, 1 gives `to`
export function mix(from, to, ratio) {
  const a = toRgb(from)
  const b = toRgb(to)
  return toHex(a.map((channel, index) => channel + (b[index] - channel) * ratio))
}

export function luminance(hex) {
  const [r, g, b] = toRgb(hex).map((channel) => {
    const value = channel / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrastRatio(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

const TINTS = [0.94, 0.86, 0.72, 0.55, 0.36, 0.17]
const SHADES = [0.16, 0.32, 0.48]

// Mantine's ten shades with `base` at index 6, the shade filled components use in light mode.
export function scale(base) {
  return [
    ...TINTS.map((ratio) => mix(base, '#ffffff', ratio)),
    base.toLowerCase(),
    ...SHADES.map((ratio) => mix(base, '#000000', ratio)),
  ]
}

// The first shade from `start` on that reads as text on `background` (AA, 4.5:1).
export function readableShade(shades, background, start = 6) {
  for (let index = start; index < shades.length; index += 1) {
    if (contrastRatio(shades[index], background) >= 4.5) return index
  }
  return shades.length - 1
}

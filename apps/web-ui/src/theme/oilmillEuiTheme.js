// EUI theme token overrides mapping the OilMill brand palette onto EUI's design tokens.
// Base palette (previously defined as CSS vars in styles/app.css):
//   beige chiaro #f8edd8 · pesca #e0b873 · terracotta #a95a18 · verde oliva #9e9c5c · marrone #362518
//
// EUI's Borealis theme computes primary/accent-derived tokens (backgroundFilledPrimary,
// backgroundBasePrimary, borderBasePrimary, textPrimary, ...) independently from separate
// primitive color scales rather than deriving them from `colors.primary` at runtime, so each
// derived token must be overridden individually to fully retheme components (buttons, badges,
// focus rings, links, etc). The `mix` helper below generates the tint/shade scale from a
// single brand color instead of hand-picking a dozen hex literals per color.

function hexToRgb(hex) {
  const value = hex.replace('#', '')
  return {
    r: parseInt(value.substring(0, 2), 16),
    g: parseInt(value.substring(2, 4), 16),
    b: parseInt(value.substring(4, 6), 16),
  }
}

function rgbToHex({ r, g, b }) {
  const toHex = (channel) => Math.round(Math.min(255, Math.max(0, channel))).toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

// Mixes `hex` towards `target` by `ratio` (0 = hex, 1 = target).
function mix(hex, target, ratio) {
  const a = hexToRgb(hex)
  const b = hexToRgb(target)
  return rgbToHex({
    r: a.r + (b.r - a.r) * ratio,
    g: a.g + (b.g - a.g) * ratio,
    b: a.b + (b.b - a.b) * ratio,
  })
}

function buildBrandColorTokens(base, { tintTarget }) {
  return {
    base,
    tint10: mix(base, tintTarget, 0.92),
    tint20: mix(base, tintTarget, 0.85),
    tint30: mix(base, tintTarget, 0.65),
    text: mix(base, '#000000', 0.25),
  }
}

const WHITE = '#ffffff'
const BLACK = '#000000'

const terracotta = buildBrandColorTokens('#a95a18', { tintTarget: WHITE })
const verdeOliva = buildBrandColorTokens('#9e9c5c', { tintTarget: WHITE })
const pesca = buildBrandColorTokens('#e0b873', { tintTarget: BLACK })
const verdeOlivaChiaro = buildBrandColorTokens('#c2c084', { tintTarget: BLACK })

function brandColorSet(primary, accent) {
  return {
    primary: primary.base,
    accent: accent.base,
    textPrimary: primary.text,
    textAccent: accent.text,
    backgroundBasePrimary: primary.tint10,
    backgroundBaseAccent: accent.tint10,
    backgroundLightPrimary: primary.tint20,
    backgroundLightAccent: accent.tint20,
    backgroundFilledPrimary: primary.base,
    backgroundFilledAccent: accent.base,
    borderBasePrimary: primary.tint30,
    borderBaseAccent: accent.tint30,
    borderStrongPrimary: primary.base,
    borderStrongAccent: accent.base,
  }
}

export const oilmillEuiThemeOverrides = {
  colors: {
    LIGHT: {
      ...brandColorSet(terracotta, verdeOliva),
      textParagraph: '#362518', // marrone
      textHeading: '#362518',
      backgroundBasePlain: '#fffaf0',
      backgroundBaseSubdued: '#f8edd8', // beige chiaro
      borderBasePlain: '#d9bd8a',
    },
    DARK: {
      ...brandColorSet(pesca, verdeOlivaChiaro),
      backgroundBasePlain: '#221810',
      backgroundBaseSubdued: '#1a1209',
    },
  },
  font: {
    family: "'InterVariable', 'Inter', 'Segoe UI', Arial, sans-serif",
  },
}

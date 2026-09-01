// EUI theme token overrides mapping the OilMill brand palette onto EUI's design tokens.
// Base palette (previously defined as CSS vars in styles/app.css):
//   beige chiaro #f8edd8 · pesca #e0b873 · terracotta #a95a18 · verde oliva #9e9c5c · marrone #362518

export const oilmillEuiThemeOverrides = {
  colors: {
    LIGHT: {
      primary: '#a95a18', // terracotta
      accent: '#9e9c5c', // verde oliva
      textParagraph: '#362518', // marrone
      textHeading: '#362518',
      backgroundBasePlain: '#fffaf0',
      backgroundBaseSubdued: '#f8edd8', // beige chiaro
      borderBasePlain: '#d9bd8a',
    },
    DARK: {
      primary: '#e0b873', // pesca
      accent: '#c2c084',
      backgroundBasePlain: '#221810',
      backgroundBaseSubdued: '#1a1209',
    },
  },
  font: {
    family: "'InterVariable', 'Inter', 'Segoe UI', Arial, sans-serif",
  },
}

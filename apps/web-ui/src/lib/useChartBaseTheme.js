import { useEuiTheme } from '@elastic/eui'
import { DARK_THEME, LIGHT_THEME } from '@elastic/charts'

// Base theme for @elastic/charts `<Settings baseTheme={...} />` that follows
// the current EUI color mode (light/dark toggle in the app shell).
export default function useChartBaseTheme() {
  const { colorMode } = useEuiTheme()
  return colorMode === 'DARK' ? DARK_THEME : LIGHT_THEME
}

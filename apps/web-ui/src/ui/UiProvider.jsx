import { useMemo } from 'react'
import { MantineProvider } from '@mantine/core'
import { Notifications } from '@mantine/notifications'
import '@mantine/core/styles.css'
import '@mantine/notifications/styles.css'
import useLayoutMode from '../hooks/useLayoutMode'
import { BRAND_COLOR_KEYS, buildTheme, surfaceVariables } from './theme'

// The theme of the whole app: the mill's colours (`brandColors`, from /app-settings/), light or
// dark, and the touch sizes when this device is in touch mode. `env="test"` for vitest: no
// transitions, no portals.
export default function UiProvider({ brandColors, colorScheme = 'light', env, children }) {
  const { touch } = useLayoutMode()
  const colorsKey = BRAND_COLOR_KEYS.map((key) => brandColors?.[key] ?? '').join('|')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const theme = useMemo(() => buildTheme({ colors: brandColors, touch }), [colorsKey, touch])
  return (
    <MantineProvider theme={theme} forceColorScheme={colorScheme} cssVariablesResolver={surfaceVariables} env={env}>
      <Notifications position="top-right" limit={4} zIndex={4000} />
      {children}
    </MantineProvider>
  )
}

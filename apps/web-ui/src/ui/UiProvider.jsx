import { useMemo } from 'react'
import { createPortal } from 'react-dom'
import { MantineProvider } from '@mantine/core'
import { Notifications } from '@mantine/notifications'
import { useTranslation } from 'react-i18next'
import '@mantine/core/styles.css'
import '@mantine/notifications/styles.css'
import '@mantine/charts/styles.css'
import './notifications.css'
import './states.css'
import useLayoutMode from '../hooks/useLayoutMode'
import { BRAND_COLOR_KEYS, buildTheme, surfaceVariables } from './theme'

// The theme of the whole app: the mill's colours (`brandColors`, from /app-settings/), light or
// dark, the touch sizes when this device is in touch mode, the wide modals full screen on a
// phone, the names of the X buttons in the interface's language. `env="test"` for vitest: no
// transitions, no portals.
export default function UiProvider({ brandColors, colorScheme = 'light', env, children }) {
  const { t } = useTranslation()
  const { touch, layout } = useLayoutMode()
  const phone = layout === 'phone'
  const colorsKey = BRAND_COLOR_KEYS.map((key) => brandColors?.[key] ?? '').join('|')
  const [close, clearFile] = [t('ui.close'), t('ui.clear_file')]
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const theme = useMemo(() => buildTheme({ colors: brandColors, touch, phone, labels: { close, clearFile } }), [colorsKey, touch, phone, close, clearFile])
  return (
    <MantineProvider
      theme={theme}
      forceColorScheme={colorScheme}
      cssVariablesResolver={surfaceVariables}
      env={env}
      // jsdom has no use for the theme's <style> tags, and tests read what a component renders
      withCssVariables={env !== 'test'}
      withGlobalClasses={env !== 'test'}
    >
      {/* our own portal: in tests too the toasts stay out of the rendered container. The top
          containers open below the shell's header (notifications.css) */}
      {/* as in Mantine 8: a hover pauses the toast under it, and a toast goes by its close button or by itself */}
      {createPortal(<Notifications position="top-right" limit={4} zIndex={4000} classNames={{ root: 'app-notifications' }}
        pauseResetOnHover="notification" allowDragDismiss={false} allowScrollDismiss={false} />, document.body)}
      {children}
    </MantineProvider>
  )
}

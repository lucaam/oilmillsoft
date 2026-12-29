import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { throttledMessage } from '../../lib/api'
import {
  currentSubscription, disablePush, enablePush, getPushConfig, pushErrorReason, pushRegistration, pushSupport, sendTestPush,
  serviceWorkerInstalling,
} from '../../pwa/push'

const LOADING = Object.freeze({ status: 'loading' })

const permissionNow = () => (typeof window !== 'undefined' && window.Notification ? window.Notification.permission : 'default')

// This device's push state for the card and the prompt: { status: 'loading' | 'error' | 'ready',
// error, support: { supported, reason }, permission, subscription }, with the actions. The server
// key and the registration are loaded beforehand, so `enable` asks for the permission within the
// user's click.
export default function usePushDevice({ active = true } = {}) {
  const [device, setDevice] = useState(LOADING)

  const load = useCallback(async () => {
    setDevice(LOADING)
    const browser = pushSupport()
    if (!browser.supported && browser.reason !== 'denied') {
      setDevice({ status: 'ready', support: browser, permission: permissionNow(), subscription: null })
      return
    }
    try {
      const config = await getPushConfig()
      const support = pushSupport({ enabled: config.enabled })
      const registration = support.supported ? await pushRegistration() : null
      if (support.supported && !registration && (await serviceWorkerInstalling())) {
        // still loading, never "unsupported": the state comes once the worker is active
        navigator.serviceWorker.ready.then(() => load())
        return
      }
      const subscription = registration ? await currentSubscription(registration) : null
      setDevice({
        status: 'ready',
        config,
        registration,
        support: support.supported && !registration ? { supported: false, reason: 'unsupported' } : support,
        permission: permissionNow(),
        subscription,
      })
    } catch (error) {
      setDevice({ status: 'error', error })
    }
  }, [])

  useEffect(() => {
    if (active) load()
  }, [active, load])

  // no await before enablePush: its first step is the permission request
  const enable = useCallback(async () => {
    const { permission, subscription } = await enablePush({ publicKey: device.config.publicKey, registration: device.registration })
    setDevice((current) => ({
      ...current,
      permission,
      subscription,
      support: permission === 'denied' ? { supported: false, reason: 'denied' } : current.support,
    }))
    return { permission, subscription }
  }, [device.config, device.registration])

  const disable = useCallback(async () => {
    await disablePush({ registration: device.registration })
    setDevice((current) => ({ ...current, subscription: null }))
  }, [device.registration])

  const test = useCallback(() => sendTestPush({ registration: device.registration }), [device.registration])

  return { ...device, reload: load, enable, disable, test }
}

// The text of a failed push action: the known refusals by code, otherwise the error itself.
export function usePushErrorText() {
  const { t } = useTranslation()
  return (error) => {
    const reason = pushErrorReason(error)
    if (reason === 'throttled') return throttledMessage(error) ?? t('pwa.push.errors.throttled')
    return reason ? t(`pwa.push.errors.${reason}`) : error
  }
}

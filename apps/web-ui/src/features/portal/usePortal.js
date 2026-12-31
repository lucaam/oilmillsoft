import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { describeError, throttledMessage } from '../../lib/api'
import { openPdf } from '../../lib/print'
import {
  PORTAL_REFRESH_MS,
  clearPortalKey,
  fetchPortal,
  fetchPortalReceipt,
  isLinkGone,
  isLive,
  isPinRequired,
  readPortalKey,
  unlockPortal,
  writePortalKey,
} from './portalSession'

const KNOWN_CODES = ['no_pin', 'invalid_pin', 'link_gone', 'not_found']

// What to tell the customer about a refused PIN: the attempts left, the lockout, or why the
// portal cannot open (codes of views/portal.py).
export function unlockErrorMessage(t, error, fallback) {
  const data = error?.data && typeof error.data === 'object' ? error.data : {}
  switch (error?.code) {
    case 'pin_invalid':
      return data.attempts_left > 0 ? t('portal.errors.pin_invalid', { count: data.attempts_left }) : t('portal.errors.pin_locked_now')
    case 'throttled':
      return throttledMessage(error) ?? t('portal.errors.throttled')
    case 'pin_locked':
      if (data.disabled) return t('portal.errors.pin_disabled')
      return t('portal.errors.pin_locked', { count: Math.max(1, Math.ceil((Number(data.retry_after) || 3600) / 60)) })
    default:
      return KNOWN_CODES.includes(error?.code) ? t(`portal.errors.${error.code}`) : describeError(error, fallback)
  }
}

// The portal of one QR token: the key of this tab, the data it opens, unlock, logout, the
// receipt and the refresh every 60 s while the partita waits or mills. `notice`: why the PIN is
// asked again ('session_ended' after a 401: the key expired, or a reprint issued a new PIN).
export default function usePortal(token) {
  const { t, i18n } = useTranslation()
  const [key, setKey] = useState(() => readPortalKey(token))
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(Boolean(key))
  const [refusal, setRefusal] = useState(null) // { token, error: { message, code } }
  // a refusal speaks of its link: another link does not show it
  const error = refusal?.token === token ? refusal.error : null
  const setError = useCallback((value) => setRefusal(value ? { token, error: value } : null), [token])
  // the read's error and an action's apart: the refresh must not clear why the receipt failed
  const [readError, setReadError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [unlocking, setUnlocking] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const keyRef = useRef(key)
  keyRef.current = key

  // an action's refusal ends with the session: the read's error says why (the link gone)
  const endSession = useCallback((reason) => {
    clearPortalKey(token)
    keyRef.current = null
    setKey(null)
    setData(null)
    setLoading(false)
    setRefusal(null)
    setNotice(reason)
  }, [token])

  const load = useCallback(async (signal) => {
    const current = keyRef.current
    if (!token || !current) return
    try {
      const portal = await fetchPortal(token, current, { signal })
      if (keyRef.current !== current) return // logged out (or unlocked again) meanwhile
      setData(portal)
      setReadError(null)
    } catch (loadError) {
      if (loadError?.name === 'AbortError' || keyRef.current !== current) return
      if (isPinRequired(loadError)) {
        endSession('session_ended')
      } else if (isLinkGone(loadError)) {
        // revoked or expired: nothing of the partita stays on screen, nor its key in the tab
        endSession(null)
        setReadError({ message: t('portal.errors.link_gone'), code: loadError?.code ?? 'link_gone' })
      } else {
        setReadError({ message: describeError(loadError, t('portal.load_failed')), code: loadError?.code ?? null })
      }
    } finally {
      if (keyRef.current === current) setLoading(false)
    }
  }, [token, t, endSession])

  // first load with the key of the tab, and again after every unlock
  useEffect(() => {
    if (!key) return undefined
    const controller = new AbortController()
    setLoading(true)
    load(controller.signal)
    return () => controller.abort()
  }, [key, load])

  const live = isLive(data)
  useEffect(() => {
    if (!key || !live) return undefined
    const timer = setInterval(() => load(), PORTAL_REFRESH_MS)
    return () => clearInterval(timer)
  }, [key, live, load])

  const unlock = useCallback(async (pin) => {
    setUnlocking(true)
    setError(null)
    setReadError(null)
    try {
      const { portal_key: portalKey } = await unlockPortal(token, pin)
      writePortalKey(token, portalKey)
      setNotice(null)
      setKey(portalKey)
      return true
    } catch (unlockError) {
      setError({ message: unlockErrorMessage(t, unlockError, t('portal.unlock_failed')), code: unlockError?.code ?? null })
      return false
    } finally {
      setUnlocking(false)
    }
  }, [token, t, setError])

  const logout = useCallback(() => {
    setReadError(null)
    endSession(null)
  }, [endSession])

  const downloadReceipt = useCallback(async () => {
    const current = keyRef.current
    if (!current) return
    setDownloading(true)
    try {
      const { blob, filename } = await fetchPortalReceipt(token, current, { lang: i18n.language?.startsWith('en') ? 'en' : 'it' })
      openPdf(blob, { filename })
      setError(null)
    } catch (downloadError) {
      if (isPinRequired(downloadError)) endSession('session_ended')
      else setError({ message: describeError(downloadError, t('portal.receipt_failed')), code: downloadError?.code ?? null })
    } finally {
      setDownloading(false)
    }
  }, [token, i18n.language, t, endSession, setError])

  return { key, data, loading, error: error ?? readError, notice, unlocking, downloading, unlock, logout, downloadReceipt, reload: load }
}

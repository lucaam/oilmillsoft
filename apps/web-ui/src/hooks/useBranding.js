import { useEffect, useState } from 'react'
import { apiFetch } from '../lib/api'

// The mill's name and logo for the shell's header (/app-settings/), read at start and again on
// `oilmill:refresh-branding` (AdminPage after a save). Only the latest read counts: the read of
// the start, still on its way when an administrator saves a new logo, used to land after the
// read of the save and put the old logo back (admin-page.spec.js, the logo upload).
export const BRANDING_REFRESH_EVENT = 'oilmill:refresh-branding'
export const DEFAULT_BRANDING = Object.freeze({ mill_name: 'OilMill', mill_logo_url: '' })

export default function useBranding() {
  const [branding, setBranding] = useState(DEFAULT_BRANDING)

  useEffect(() => {
    let alive = true
    let latest = 0
    const load = async () => {
      const request = ++latest
      try {
        const data = await apiFetch('/app-settings/')
        if (alive && request === latest) setBranding({ mill_name: data?.mill_name || 'OilMill', mill_logo_url: data?.mill_logo_url || '' })
      } catch (loadError) {
        // the header keeps the name and logo it shows (the default at start)
        if (alive && request === latest) console.error(loadError)
      }
    }
    load()
    window.addEventListener(BRANDING_REFRESH_EVENT, load)
    return () => {
      alive = false
      window.removeEventListener(BRANDING_REFRESH_EVENT, load)
    }
  }, [])

  return branding
}

export async function registerServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return
  }

  // In development, unregister any existing service workers to avoid serving
  // cached optimized dependencies (which can cause 504 Outdated Optimize Dep).
  if (import.meta.env.DEV) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations()
      regs.forEach((r) => r.unregister().catch(() => {}))
      console.log('[serviceWorker] unregistered existing service workers (dev)')
    } catch (err) {
      console.warn('[serviceWorker] failed to unregister (dev):', err)
    }
    return
  }

  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('/service-worker.js')
      console.log('Service worker registered:', registration.scope)
    } catch (error) {
      console.warn('Service worker registration failed:', error)
    }
  })
}

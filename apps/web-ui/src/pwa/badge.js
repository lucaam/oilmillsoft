// The number on the installed app's icon: a count, never data. Only where the Badging API exists.
export function setAppBadge(count) {
  if (!count) {
    clearAppBadge()
    return
  }
  if (typeof navigator.setAppBadge === 'function') {
    navigator.setAppBadge(count).catch((error) => console.debug('[pwa] app badge', error))
  }
}

export function clearAppBadge() {
  if (typeof navigator.clearAppBadge === 'function') {
    navigator.clearAppBadge().catch((error) => console.debug('[pwa] app badge', error))
  }
}

// Installing the app: Chromium's install prompt, kept from before React mounts, or the "Add to
// Home Screen" instructions of Safari on iOS and iPadOS. A small store for the user menu.
let deferredPrompt = null
let installedNow = false
let iosHelpOpen = false
let capturing = false
let snapshot = null
const listeners = new Set()

// iPadOS presents itself as a Mac: a touch screen tells them apart.
export function isIos(nav = navigator) {
  const agent = nav?.userAgent ?? ''
  return /iPad|iPhone|iPod/.test(agent) || (/Macintosh/.test(agent) && nav.maxTouchPoints > 1)
}

export function isStandalone() {
  return Boolean(window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true)
}

// { mode, iosHelpOpen }: mode 'prompt' (the browser's dialog), 'ios' (the instructions) or null
// (installed, or the browser cannot install).
function installMode() {
  if (installedNow || isStandalone()) return null
  if (deferredPrompt) return 'prompt'
  return isIos() ? 'ios' : null
}

function computeState() {
  return Object.freeze({ mode: installMode(), iosHelpOpen })
}

function emit() {
  snapshot = computeState()
  listeners.forEach((listener) => listener())
}

export function getInstallState() {
  if (!snapshot) snapshot = computeState()
  return snapshot
}

export function subscribeInstall(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// Called by main.jsx before React: the event fires once, early, and only for who listens then.
export function captureInstallPrompt() {
  if (capturing || typeof window === 'undefined') return
  capturing = true
  window.addEventListener('beforeinstallprompt', (event) => {
    // no mini-infobar: the action is in the user menu
    event.preventDefault()
    deferredPrompt = event
    emit()
  })
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    installedNow = true
    emit()
  })
}

// The browser's dialog; 'accepted', 'dismissed' or 'unavailable'. The event can be used once.
export async function promptInstall() {
  const event = deferredPrompt
  if (!event) return 'unavailable'
  deferredPrompt = null
  emit()
  await event.prompt()
  const { outcome } = await event.userChoice
  return outcome
}

// The "Add to Home Screen" instructions, outside the user menu that opens them.
export function setIosHelpOpen(open) {
  iosHelpOpen = Boolean(open)
  emit()
}

export function resetInstallForTests() {
  deferredPrompt = null
  installedNow = false
  iosHelpOpen = false
  snapshot = null
  listeners.clear()
}

import { afterEach, describe, expect, it, vi } from 'vitest'
import { captureInstallPrompt, getInstallState, isIos, isStandalone, promptInstall, resetInstallForTests, setIosHelpOpen, subscribeInstall } from '../install'

const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
// iPadOS 13+ asks for the desktop site: the agent of a Mac, with a touch screen
const IPAD_AS_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15'
const FIREFOX = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0'

function device({ userAgent, maxTouchPoints = 0, standalone = false, displayStandalone = false }) {
  vi.stubGlobal('navigator', { userAgent, maxTouchPoints, standalone })
  vi.stubGlobal('matchMedia', (query) => ({ matches: displayStandalone && query === '(display-mode: standalone)', media: query }))
  resetInstallForTests()
}

function installPrompt(outcome = 'accepted') {
  const event = new Event('beforeinstallprompt', { cancelable: true })
  event.prompt = vi.fn(async () => {})
  event.userChoice = Promise.resolve({ outcome })
  return event
}

captureInstallPrompt()
afterEach(() => resetInstallForTests())

describe('install', () => {
  it('Chromium: keeps the prompt from the browser (no mini-infobar) and shows it from the menu once', async () => {
    device({ userAgent: CHROME_ANDROID })
    expect(getInstallState().mode).toBeNull()
    const listener = vi.fn()
    subscribeInstall(listener)
    const event = installPrompt()
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(getInstallState().mode).toBe('prompt')
    expect(listener).toHaveBeenCalled()

    expect(await promptInstall()).toBe('accepted')
    expect(event.prompt).toHaveBeenCalledTimes(1)
    expect(getInstallState().mode).toBeNull()
    expect(await promptInstall()).toBe('unavailable')
  })

  it('hides the action once the app is installed', () => {
    device({ userAgent: CHROME_ANDROID })
    window.dispatchEvent(installPrompt())
    window.dispatchEvent(new Event('appinstalled'))
    expect(getInstallState().mode).toBeNull()
  })

  it('iPhone in Safari: the Home Screen instructions', () => {
    device({ userAgent: IPHONE, maxTouchPoints: 5 })
    expect(isIos()).toBe(true)
    expect(getInstallState().mode).toBe('ios')
    setIosHelpOpen(true)
    expect(getInstallState()).toEqual({ mode: 'ios', iosHelpOpen: true })
  })

  it('iPadOS presenting itself as a Mac, told apart from a Mac by its touch screen', () => {
    device({ userAgent: IPAD_AS_MAC, maxTouchPoints: 5 })
    expect(isIos()).toBe(true)
    expect(getInstallState().mode).toBe('ios')
    device({ userAgent: IPAD_AS_MAC, maxTouchPoints: 0 })
    expect(isIos()).toBe(false)
    expect(getInstallState().mode).toBeNull()
  })

  it('already installed: nothing to offer, on iOS (navigator.standalone) and elsewhere (display-mode)', () => {
    device({ userAgent: IPHONE, maxTouchPoints: 5, standalone: true })
    expect(isStandalone()).toBe(true)
    expect(getInstallState().mode).toBeNull()
    device({ userAgent: CHROME_ANDROID, displayStandalone: true })
    window.dispatchEvent(installPrompt())
    expect(getInstallState().mode).toBeNull()
  })

  it('a browser that cannot install offers nothing', () => {
    device({ userAgent: FIREFOX })
    expect(getInstallState().mode).toBeNull()
  })
})

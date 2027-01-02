import { describe, expect, it } from 'vitest'
import { getNetworkState, reportResponse, resetNetworkForTests } from '../../offline/network'
import { setBrowserOnline } from '../network'

describe('setBrowserOnline', () => {
  it('keeps the browser off line when an answer of the server lands after it went off line', () => {
    setBrowserOnline(false)
    reportResponse({ status: 200 })
    expect(getNetworkState().browserOnline).toBe(false)
    expect(navigator.onLine).toBe(false)
  })

  it('is needed: a state set without navigator.onLine is undone by that late answer', () => {
    resetNetworkForTests({ browserOnline: false })
    reportResponse({ status: 200 })
    expect(getNetworkState().browserOnline).toBe(true)
  })

  it('brings the browser back on line, and keeps the other fields it is given', () => {
    setBrowserOnline(false, { realtime: 'live' })
    expect(getNetworkState()).toMatchObject({ browserOnline: false, realtime: 'live' })
    setBrowserOnline(true)
    reportResponse({ status: 200 })
    expect(getNetworkState().browserOnline).toBe(true)
  })
})

import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { objectStore } from '../../offline/db'
import { loadSessionSnapshot, saveSessionSnapshot } from '../../offline/readCache'
import { offerUpdateFor } from '../../pwa/register'
import useCurrentUser, { markVersionSeen } from '../useCurrentUser'

vi.mock('../../pwa/register', () => ({ offerUpdateFor: vi.fn() }))

const USER = { id: 7, username: 'e2e.tablet', role: 'tablet', first_name: 'Ugo', last_name: 'Neri', email: 'ugo@example.com', is_superuser: false, auto_close_fullscreen_views: true }
const APP = { version: '0.3.1', commit: 'c45d1fd' }
const answer = (data, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => data })

describe('useCurrentUser', () => {
  it('keeps the session snapshot of the signed-in user, without names or e-mail', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer({ authenticated: true, has_users: true, user: USER })))
    const { result } = renderHook(() => useCurrentUser())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.user).toEqual(USER)
    await waitFor(async () => expect((await loadSessionSnapshot())?.data).toEqual({ id: 7, username: 'e2e.tablet', role: 'tablet', is_superuser: false, auto_close_fullscreen_views: true }))
    expect(JSON.stringify(await objectStore('snapshots').getAll())).not.toMatch(/Ugo|Neri|example/)
  })

  it('tells the other tabs at once which user the server has (review BASSO 5)', async () => {
    const heard = []
    const otherTab = new BroadcastChannel('oilmill-outbox')
    otherTab.onmessage = (event) => heard.push(event.data?.type)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer({ authenticated: true, has_users: true, user: USER })))
    const { result } = renderHook(() => useCurrentUser())
    await waitFor(() => expect(result.current.loading).toBe(false))
    await waitFor(() => expect(heard).toContain('user:7'))
    otherTab.close()
  })

  it('starts offline with the last session when the server cannot be reached (session to verify)', async () => {
    await saveSessionSnapshot(USER)
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    const { result } = renderHook(() => useCurrentUser())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.user).toEqual({ id: 7, username: 'e2e.tablet', role: 'tablet', is_superuser: false, auto_close_fullscreen_views: true, session_unverified: true })
    expect(result.current.error).toBeNull()
  })

  it('does the same behind a proxy whose backend is down (502)', async () => {
    await saveSessionSnapshot(USER)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer(null, 502)))
    const { result } = renderHook(() => useCurrentUser())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.user).toMatchObject({ id: 7, session_unverified: true })
  })

  it('shows the login error without a snapshot, and forgets the snapshot when the session is over', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    const offline = renderHook(() => useCurrentUser())
    await waitFor(() => expect(offline.result.current.loading).toBe(false))
    expect(offline.result.current.user).toBeNull()
    expect(offline.result.current.error).toBeTruthy()
    offline.unmount()

    await saveSessionSnapshot(USER)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer({ authenticated: false, has_users: true })))
    const signedOut = renderHook(() => useCurrentUser())
    await waitFor(() => expect(signedOut.result.current.loading).toBe(false))
    expect(signedOut.result.current.user).toBeNull()
    await waitFor(async () => expect(await loadSessionSnapshot()).toBeNull())
  })

  it('keeps a signed-in user through a network blip', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(answer({ authenticated: true, has_users: true, user: USER })).mockRejectedValue(new TypeError('Failed to fetch'))
    vi.stubGlobal('fetch', fetchMock)
    const { result } = renderHook(() => useCurrentUser())
    await waitFor(() => expect(result.current.user?.id).toBe(7))
    // the ConnectivityProvider spends a re-read only on an answer
    expect(await result.current.refreshUser()).toBe(false)
    expect(result.current.user).toEqual(USER)
  })

  it("exposes the server's release, outside the user and the session snapshot", async () => {
    offerUpdateFor.mockClear()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer({ authenticated: true, has_users: true, user: USER, app: APP })))
    const { result } = renderHook(() => useCurrentUser())
    await waitFor(() => expect(result.current.app).toEqual(APP))
    expect(result.current.user).toEqual(USER)
    await waitFor(async () => expect((await loadSessionSnapshot())?.data?.id).toBe(7))
    expect(JSON.stringify(await objectStore('snapshots').getAll())).not.toMatch(/0\.3\.1|c45d1fd/)
    // every read tells the update check what the server runs
    expect(offerUpdateFor).toHaveBeenLastCalledWith(APP)
    expect(await result.current.refreshUser()).toBe(true)
    expect(offerUpdateFor).toHaveBeenCalledTimes(2)
  })

  it('has no release for an offline start, nor when nobody is signed in', async () => {
    await saveSessionSnapshot(USER)
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    const offline = renderHook(() => useCurrentUser())
    await waitFor(() => expect(offline.result.current.user).toMatchObject({ id: 7, session_unverified: true }))
    expect(offline.result.current.app).toBeNull()
    offline.unmount()

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(answer({ authenticated: true, has_users: true, user: USER, app: APP }))
      .mockResolvedValue(answer({ authenticated: false, has_users: true, app: APP }))
    vi.stubGlobal('fetch', fetchMock)
    const online = renderHook(() => useCurrentUser())
    await waitFor(() => expect(online.result.current.app).toEqual(APP))
    await online.result.current.refreshUser()
    await waitFor(() => expect(online.result.current.user).toBeNull())
    expect(online.result.current.app).toBeNull()
  })

  it('takes a version seen in this tab at once, until the server tells its own again', async () => {
    const fetchMock = vi.fn().mockResolvedValue(answer({ authenticated: true, has_users: true, user: USER, app: { ...APP, seen_version: '0.3.0' } }))
    vi.stubGlobal('fetch', fetchMock)
    const { result } = renderHook(() => useCurrentUser())
    await waitFor(() => expect(result.current.app?.seen_version).toBe('0.3.0'))
    act(() => markVersionSeen('0.3.1'))
    expect(result.current.app).toEqual({ ...APP, seen_version: '0.3.1' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await act(() => result.current.refreshUser())
    expect(result.current.app.seen_version).toBe('0.3.0')
  })

  it('has no release to mark without a signed-in user', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer({ authenticated: false, has_users: true })))
    const { result } = renderHook(() => useCurrentUser())
    await waitFor(() => expect(result.current.loading).toBe(false))
    act(() => markVersionSeen('0.3.1'))
    expect(result.current.app).toBeNull()
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n'

// the module reads the build's values once, at import (undefined: no such variable)
async function bundleOf(version, commit) {
  vi.resetModules()
  vi.stubEnv('VITE_APP_VERSION', version)
  vi.stubEnv('VITE_APP_COMMIT', commit)
  return import('../appVersion')
}

afterEach(() => vi.unstubAllEnvs())

describe('the version of the bundle', () => {
  it('is the release the image was built for', async () => {
    const { appVersion } = await bundleOf('0.3.1', 'c45d1fd')
    expect(appVersion).toEqual({ version: '0.3.1', commit: 'c45d1fd' })
  })

  it.each([
    ['no build-args', undefined, undefined],
    ['empty build-args', '', ''],
    ['blank build-args', '  ', '  '],
  ])('is «sviluppo» with %s', async (_case, version, commit) => {
    const { appVersion } = await bundleOf(version, commit)
    expect(appVersion).toEqual({ version: 'sviluppo', commit: '' })
  })

  it('has its label in both languages', async () => {
    const { appVersion } = await bundleOf('0.3.1', 'c45d1fd')
    expect(i18n.t('common.app_version', { lng: 'it', ...appVersion })).toBe('Versione 0.3.1 (c45d1fd)')
    expect(i18n.t('common.app_version', { lng: 'en', ...appVersion })).toBe('Version 0.3.1 (c45d1fd)')
    expect(i18n.t('common.app_version_no_commit', { lng: 'it', version: 'sviluppo' })).toBe('Versione sviluppo')
    expect(i18n.t('common.app_version_no_commit', { lng: 'en', version: 'sviluppo' })).toBe('Version sviluppo')
  })
})

describe('sameVersion', () => {
  it('is true when the server runs the release of the bundle', async () => {
    const { sameVersion } = await bundleOf('0.3.1', 'c45d1fd')
    expect(sameVersion({ version: '0.3.1', commit: 'c45d1fd' })).toBe(true)
    // a server that does not tell its commit
    expect(sameVersion({ version: '0.3.1', commit: '' })).toBe(true)
  })

  it('is false when the server runs another release or another commit', async () => {
    const { sameVersion } = await bundleOf('0.3.1', 'c45d1fd')
    expect(sameVersion({ version: '0.3.2', commit: '9a8b7c6' })).toBe(false)
    expect(sameVersion({ version: '0.3.2', commit: '' })).toBe(false)
    expect(sameVersion({ version: '0.3.1', commit: '9a8b7c6' })).toBe(false)
  })

  it.each([
    ['no answer', undefined],
    ['an anonymous state', null],
    ['an older server', {}],
    ['a version that is not a text', { version: 31, commit: 'c45d1fd' }],
    ['a development server', { version: 'sviluppo', commit: '' }],
  ])('is true, with no update due, for %s', async (_case, server) => {
    const { sameVersion } = await bundleOf('0.3.1', 'c45d1fd')
    expect(sameVersion(server)).toBe(true)
  })

  it('is true for a development bundle, whatever the server runs', async () => {
    const { sameVersion } = await bundleOf(undefined, undefined)
    expect(sameVersion({ version: '0.3.1', commit: 'c45d1fd' })).toBe(true)
  })
})

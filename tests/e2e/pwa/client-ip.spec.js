// @ts-check
/**
 * The client IP the backend's rate limits and login counters see, behind the production chain of
 * the compose install: Caddy (infra/https/Caddyfile, trusted_proxies) -> nginx -> backend
 * (OILMILL_NUM_PROXIES=2). The Playwright container is the client: the backend must see its own
 * address, whatever X-Forwarded-For it sends, never Caddy's or nginx's.
 */
const { test, expect } = require('@playwright/test')
const dns = require('dns').promises
const os = require('os')
const path = require('path')

const AUTH_DIR = path.join(__dirname, '..', '.auth')
const PWA_ORIGIN = 'https://pwa.e2e'
const URL = '/api/v1/debug/client-ip/'

// this container's own IPv4 addresses on the stack's network
function ownAddresses() {
  return Object.values(os.networkInterfaces()).flat()
    .filter((entry) => entry && entry.family === 'IPv4' && !entry.internal)
    .map((entry) => entry.address)
}

test.describe('Client IP behind Caddy and nginx', () => {
  test('the backend sees the real client, never a forged X-Forwarded-For nor a proxy', async ({ playwright }) => {
    const api = await playwright.request.newContext({
      baseURL: PWA_ORIGIN,
      ignoreHTTPSErrors: true,
      storageState: path.join(AUTH_DIR, 'pwa-superuser.json'),
    })
    try {
      const own = ownAddresses()
      const caddy = (await dns.lookup('caddy', { family: 4 })).address
      const nginx = (await dns.lookup('web-ui-prod', { family: 4 })).address

      const plain = await api.get(URL)
      expect(plain.status()).toBe(200)
      const seen = await plain.json()
      expect(own, 'the client is this container').toContain(seen.ip)
      expect([caddy, nginx]).not.toContain(seen.ip)

      for (const forged of ['6.6.6.6', '6.6.6.6, 7.7.7.7', `${own[0]}, 6.6.6.6`]) {
        const answer = await (await api.get(URL, { headers: { 'X-Forwarded-For': forged, 'X-Real-IP': '6.6.6.6' } })).json()
        expect(answer.ip, `forged X-Forwarded-For: ${forged}`).toBe(seen.ip)
        // Caddy replaced the client's header with the peer it saw; nginx appended Caddy
        expect(answer.forwarded_for).not.toContain('6.6.6.6')
        expect(answer.forwarded_for.split(',').map((part) => part.trim())).toEqual([seen.ip, caddy])
      }
    } finally {
      await api.dispose()
    }
  })
})

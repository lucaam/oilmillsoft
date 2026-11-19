// Helpers of the customer portal spec (F5, portal.spec.js; amministrazione-sian-pacchetti.md
// §1.6): the set-up through an administrator's API session (helpers/fase2.js), the PIN form of
// the public page, and the delivery and the deposit of F6+ADM-2 (wave E), which answer null
// while that package's API is missing (the tests that need it are skipped, never faked).
const { expect } = require('@playwright/test')
const { apiAs } = require('../authHelper')
const { api } = require('./fase2')

const PIN_PATH = /\/api\/v1\/public\/links\/[^/]+\/pin\/$/
const REASON = 'Collaudo E2E del portale cliente'

// An administrator's API client for `fn`, disposed afterwards.
async function withAdmin(fn) {
  const admin = await apiAs('admin')
  try {
    return await fn(api(admin.request))
  } finally {
    await admin.dispose()
  }
}

// Another 6-digit PIN than `pin` (the next one, wrapping at 999999).
const wrongPin = (pin) => String((Number(pin) + 1) % 1_000_000).padStart(6, '0')

const portalUrl = (token) => `/public/weighing?t=${token}`

// Types the PIN into the portal form of the public page and submits it: the answer of the PIN
// endpoint.
async function enterPin(page, pin) {
  const field = page.locator('[data-test-subj="portal-pin"]')
  await expect(field).toBeVisible()
  await field.fill(pin)
  const answered = page.waitForResponse((response) => PIN_PATH.test(new URL(response.url()).pathname) && response.request().method() === 'POST')
  await page.locator('[data-test-subj="portal-unlock"]').click()
  return answered
}

// The public page of the QR, unlocked with `pin`: the portal is on screen.
async function openPortal(page, token, pin) {
  await page.goto(portalUrl(token))
  const answer = await enterPin(page, pin)
  expect(answer.status(), 'the right PIN opens the portal').toBe(200)
  await expect(page.locator('[data-test-subj="portal-view"]')).toBeVisible()
  await expect(page.locator('[data-test-subj="portal-steps"]')).toBeVisible()
}

// An answer of Django's URL resolver, i.e. no view at that path: a 404 that is not DRF's JSON
// (a refusal of an existing view, a 404 or 405 of DRF, is JSON and fails the test). Only this
// decides a skip. (OPTIONS cannot tell: the Vite proxy answers it without asking Django.)
function unrouted(response) {
  return response.status() === 404 && !(response.headers()['content-type'] || '').includes('application/json')
}

// A write of F6+ADM-2 that may ask for a confirmation (409 confirmation_required, §1.2): sent
// again with the codes acknowledged. null when the route does not exist yet.
async function postConfirmed(client, path, body) {
  let response = await client.post(path, body)
  if (unrouted(response)) return null
  if (response.status() === 409) {
    const data = await response.json()
    if (data.code !== 'confirmation_required') throw new Error(`${path}: ${JSON.stringify(data)}`)
    response = await client.post(path, { ...body, acknowledge: (data.warnings || []).map((warning) => warning.code), reason: REASON })
  }
  expect(response.ok(), `${path}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
  return response.json()
}

// The delivery of a completed partita (F6): `body` as POST /queue-tickets/{id}/delivery/.
async function deliver(client, ticketId, body) {
  return postConfirmed(client, `/queue-tickets/${ticketId}/delivery/`, body)
}

// The tank with SIAN code `sianCode` of the E2E seed (S1 is "T001").
async function seededTank(client, sianCode = 'S1') {
  const page = await client.getJson('/storage-tanks/?page_size=200')
  const tanks = page.results ?? page
  const tank = tanks.find((item) => item.sian_code === sianCode) ?? tanks.find((item) => item.code === { S1: 'T001', S2: 'T002' }[sianCode])
  expect(tank, `tank ${sianCode}`).toBeTruthy()
  return tank
}

// Moves the oil of a completed partita into deposit (T0B) in the tank (ADM-2: PUT
// /milling-batches/{id}/destination/). null when the endpoint does not exist yet.
async function moveToDeposit(client, ticket, tank) {
  expect(ticket.batch?.id, `batch of partita ${ticket.id}`).toBeTruthy()
  const response = await client.put(`/milling-batches/${ticket.batch.id}/destination/`, { sian_mode: 't0b', tank_id: tank.id })
  if (unrouted(response)) return null
  expect(response.ok(), `destination of batch ${ticket.batch.id}: HTTP ${response.status()} ${await response.text()}`).toBeTruthy()
  return response.json()
}

module.exports = {
  deliver,
  enterPin,
  moveToDeposit,
  openPortal,
  portalUrl,
  seededTank,
  withAdmin,
  wrongPin,
}

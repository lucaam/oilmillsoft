// ADM-1, customer position, self-use threshold and oil correction (docs/specs/amministrazione-
// sian-pacchetti.md §3.6 E2E ADM1-1…ADM1-5): the "Autoconsumo" view, the milling start guard
// (confirm and block), the Conformità tab of the customer, the oil correction with four eyes and
// the CSV export. Customers F2ADM1nn are created here through the API; the policy changed by a
// test is restored in `finally`; every queued partita a test leaves is removed.
const fs = require('fs')
const { test, expect } = require('@playwright/test')
const { login, loginAs } = require('./authHelper')
const { complianceApi, withAdmin, withFreeSlot } = require('./helpers/compliance')
const { openEdit } = require('./helpers/customers')
const { ticketCard } = require('./helpers/queue')

test.describe.configure({ timeout: 120_000 })

const REQUIRED = /Fascicolo richiesto|Fascicolo required/
const PRESENT = /Fascicolo presente|Fascicolo on file/
const PENDING = /In attesa di seconda conferma|Awaiting second approval/
const REASON = 'Fascicolo in consegna dal CAA domani'
// the domain review of wave E (A12): the group's column after the group size
const CSV_HEADER = 'Numero cliente;Cliente;Clienti con lo stesso CUAA;Gruppo CUAA;Destinazione;Fascicolo;Caricato kg;Altrove kg;Previsione kg;Totale kg;Soglia kg;Residuo kg;Stato;Codici'
const isoToday = () => {
  const now = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

async function selfUseRow(page, customer) {
  await page.goto('/self_use')
  await page.locator('[data-test-subj="selfuse-search"]').fill(customer.customer_number)
  const row = page.locator(`[data-test-subj="selfuse-row-${customer.id}"]`)
  await expect(row).toBeVisible()
  return row
}

// the start from the card, refused by the guard: the card, the modal and the body of the 409
async function startFromTheCard(page, ticket) {
  await page.goto('/queue')
  const card = ticketCard(page, ticket)
  await expect(card).toHaveAttribute('data-status', 'queued')
  const answered = page.waitForResponse((response) => response.url().endsWith(`/queue-tickets/${ticket.id}/set-status/`))
  await card.locator('[data-test-subj="queue-action-milling"]').click()
  const refusal = await (await answered).json()
  const modal = page.locator('[data-test-subj="compliance-override-modal"]')
  await expect(modal).toBeVisible()
  return { card, modal, refusal }
}

test.describe('Autoconsumo e fascicolo (ADM-1)', () => {
  test('ADM1-1: l\'ufficio vede in Autoconsumo il cliente oltre la soglia', async ({ page }) => {
    let ticketId = null
    try {
      const { customer, ticket } = await withAdmin((adm1) => adm1.p09Customer())
      ticketId = ticket.id
      await loginAs(page, 'office')
      await page.goto('/self_use')
      const red = page.waitForResponse((response) => response.url().includes('/compliance/self-use/?status=red'))
      await page.locator('[data-test-subj="selfuse-filter-status-red"]').click()
      expect((await red).ok()).toBeTruthy()
      await page.locator('[data-test-subj="selfuse-search"]').fill(customer.customer_number)
      const row = page.locator(`[data-test-subj="selfuse-row-${customer.id}"]`)
      await expect(row).toBeVisible()
      await expect(row).toContainText(customer.customer_number)
      await expect(row).toContainText(/(^|[^\d])300 kg/)
      await expect(row).toContainText(/(^|[^\d])90 kg/)
      await expect(row.locator(`[data-test-subj="selfuse-total-${customer.id}"]`)).toHaveText('390 kg')
      await expect(row.locator(`[data-test-subj="selfuse-status-${customer.id}"]`)).toHaveText(REQUIRED)
      await expect(page.locator('[data-test-subj="selfuse-stats-red"]')).toBeVisible()
    } finally {
      await withAdmin((adm1) => adm1.cleanUp({ ticketId }))
    }
  })

  test('ADM1-2: il tablet avvia la molitura con il motivo; annullare la lascia in coda', async ({ page }) => {
    let ticketId = null
    try {
      const { ticket } = await withAdmin((adm1) => adm1.p09Customer())
      ticketId = ticket.id
      await loginAs(page, 'tablet')
      await withFreeSlot(async () => {
        const { card, modal, refusal } = await startFromTheCard(page, ticket)
        await expect(modal.locator('[data-test-subj="compliance-override-reason"]')).toBeVisible()
        // A7: the guard's yield is never below the history, so its total is 390 kg at least
        expect(Number(refusal.total_kg)).toBeGreaterThanOrEqual(390)
        await expect(modal).toContainText(new RegExp(`${Math.trunc(Number(refusal.total_kg))}([,.]\\d+)? kg`))
        await modal.locator('[data-test-subj="compliance-override-cancel"]').click()
        await expect(modal).toBeHidden()
        await expect(card).toHaveAttribute('data-status', 'queued')
        await withAdmin(async (adm1) => expect((await adm1.client.getJson(`/queue-tickets/${ticket.id}/`)).status).toBe('queued'))

        await card.locator('[data-test-subj="queue-action-milling"]').click()
        await expect(modal).toBeVisible()
        // A8: a structured reason, the fascicolo being set up at the CAA with the day of the request
        await modal.locator('[data-test-subj="compliance-override-reason-code-caa_pending"] input').check()
        await modal.locator('[data-test-subj="compliance-override-reason-date"]').fill(isoToday())
        await modal.locator('[data-test-subj="compliance-override-reason"]').fill(REASON)
        const started = page.waitForResponse((response) => response.url().endsWith(`/queue-tickets/${ticket.id}/set-status/`))
        await modal.locator('[data-test-subj="compliance-override-confirm"]').click()
        expect((await started).request().postDataJSON()).toMatchObject({
          status: 'milling', override_reason_code: 'caa_pending', override_reason_date: isoToday(), override_reason: REASON,
        })
        await expect(modal).toBeHidden()
        await expect(card).toHaveAttribute('data-status', 'milling')
        await withAdmin(async (adm1) => {
          expect((await adm1.client.getJson(`/queue-tickets/${ticket.id}/`)).status).toBe('milling')
          await adm1.cleanUp({ ticketId: ticket.id }) // back to the queue and removed while the slot is free
        })
      })
    } finally {
      await withAdmin((adm1) => adm1.cleanUp({ ticketId }))
    }
  })

  test('ADM1-3: l\'ufficio registra il fascicolo nella scheda Conformità e il cliente torna in regola', async ({ page }) => {
    let ticketId = null
    try {
      const { customer, ticket } = await withAdmin((adm1) => adm1.p09Customer())
      ticketId = ticket.id
      await loginAs(page, 'office')
      await page.goto('/queue')
      const card = ticketCard(page, ticket)
      await expect(card.locator('[data-test-subj="compliance-badge-FASCICOLO_REQUIRED"]')).toBeVisible()

      await page.goto('/customers')
      const form = await openEdit(page, customer.customer_number)
      await expect(form).toBeVisible()
      await page.locator('[data-test-subj="compliance-tab"]').click()
      const panel = page.locator('[data-test-subj="compliance-panel"]')
      await expect(panel.locator('[data-test-subj="compliance-callout-required"]')).toBeVisible()
      await panel.locator('[data-test-subj="compliance-fascicolo"]').selectOption('present')
      await panel.locator('[data-test-subj="compliance-save"]').click()
      await expect(panel.locator('[data-test-subj="compliance-fascicolo-ok"]')).toBeVisible()
      await expect(panel.locator('[data-test-subj="compliance-callout-required"]')).toHaveCount(0)

      const row = await selfUseRow(page, customer) // a fresh load of the view
      await expect(row.locator(`[data-test-subj="selfuse-status-${customer.id}"]`)).toHaveText(PRESENT)

      await page.goto('/queue')
      await expect(ticketCard(page, ticket)).toBeVisible()
      await expect(ticketCard(page, ticket).locator('[data-test-subj="compliance-badge-FASCICOLO_REQUIRED"]')).toHaveCount(0)
    } finally {
      await withAdmin((adm1) => adm1.cleanUp({ ticketId }))
    }
  })

  test('ADM1-4: l\'admin chiede la correzione 41,25 → 39,80 L e il superuser la conferma', async ({ page }) => {
    let batchId = null
    try {
      const { ticket } = await withAdmin((adm1) => adm1.completedPartita('41.25'))
      batchId = ticket.batch.id
      await loginAs(page, 'admin')
      await page.goto('/queue')
      const card = ticketCard(page, ticket)
      await card.locator('[data-test-subj="oilcorr-open"]').click()
      const flyout = page.locator('[data-test-subj="oilcorr-flyout"]')
      await expect(flyout).toBeVisible()
      await flyout.locator('[data-test-subj="oilcorr-unit-l"]').click()
      await flyout.locator('[data-test-subj="oilcorr-value"]').fill('39.80')
      await expect(flyout.locator('[data-test-subj="oilcorr-deviation"]')).toContainText(/3[,.]52/)
      await flyout.locator('[data-test-subj="oilcorr-reason"]').fill('Rilettura del contatore della centrifuga')
      await flyout.locator('[data-test-subj="oilcorr-submit"]').click()
      await expect(flyout.locator('[data-test-subj="oilcorr-pending"]')).toContainText(PENDING)
      await expect(flyout.locator('[data-test-subj="oilcorr-approve"]')).toHaveCount(0) // never the requester
      await page.keyboard.press('Escape')
      await expect(card.locator('[data-test-subj="oilcorr-badge-pending"]')).toBeVisible()
      await expect(card).toContainText(/41[,.]25 L/)

      await login(page) // the seeded superuser
      await page.goto('/queue')
      const again = ticketCard(page, ticket)
      await again.locator('[data-test-subj="oilcorr-badge-pending"]').click()
      const approveFlyout = page.locator('[data-test-subj="oilcorr-flyout"]')
      await approveFlyout.locator('[data-test-subj="oilcorr-approve"]').click()
      await expect(approveFlyout).toBeHidden()
      await expect(again).toContainText(/39[,.]80 L/)
      await expect(again.locator('[data-test-subj="oilcorr-badge-pending"]')).toHaveCount(0)
      batchId = null
    } finally {
      await withAdmin((adm1) => adm1.cleanUp({ batchId }))
    }
  })

  test('ADM1-5: con la politica "blocco" il modale mostra solo il blocco; il CSV ha l\'intestazione attesa', async ({ page }) => {
    let ticketId = null
    await withAdmin(async (adm1) => {
      await adm1.withPolicy({ self_use_policy: 'block' }, async () => {
        try {
          const { ticket } = await adm1.p09Customer()
          ticketId = ticket.id
          await loginAs(page, 'tablet')
          await withFreeSlot(async () => {
            const { card, modal } = await startFromTheCard(page, ticket)
            await expect(modal.locator('[data-test-subj="compliance-blocked-callout"]')).toBeVisible()
            await expect(modal.locator('[data-test-subj="compliance-override-reason"]')).toHaveCount(0)
            await expect(modal.locator('[data-test-subj="compliance-override-confirm"]')).toHaveCount(0)
            await modal.locator('[data-test-subj="compliance-override-cancel"]').click()
            await expect(modal).toBeHidden()
            await expect(card).toHaveAttribute('data-status', 'queued')
          })
        } finally {
          await adm1.cleanUp({ ticketId })
        }
      })
    })

    await loginAs(page, 'office')
    await page.goto('/self_use')
    await expect(page.locator('[data-test-subj="selfuse-table"]')).toBeVisible()
    const download = page.waitForEvent('download')
    await page.locator('[data-test-subj="selfuse-export"]').click()
    const file = await download
    expect(file.suggestedFilename()).toMatch(/^autoconsumo-\d{4}-\d{2}\.csv$/)
    const text = fs.readFileSync(await file.path(), 'utf-8').replace(/^﻿/, '')
    expect(text.split('\r\n')[0]).toBe(CSV_HEADER)
  })
})

// The domain review of wave E (docs/specs/amministrazione-revisione-ondata-e.md A4): by default the
// oil is locked at the completion, so "Modifica litri" of a completed partita opens the formal
// correction with the value typed (applied at once below the four eyes, with its reason).
test.describe('Olio bloccato al completamento (A4)', () => {
  test('ADM1-6: la modifica dei litri di una partita completata passa dalla correzione formale', async ({ page }) => {
    let batchId = null
    try {
      const { ticket } = await withAdmin((adm1) => adm1.completedPartita('41.25'))
      batchId = ticket.batch.id
      expect((await withAdmin((adm1) => adm1.policy())).oil_edit_lock).toBe('completion')
      await loginAs(page, 'admin')
      await page.goto('/queue')
      const card = ticketCard(page, ticket)
      await card.locator('[data-test-subj="queue-card-menu"]').click()
      await page.locator('[data-test-subj="queue-menu-edit-oil"]').click()
      const dialog = page.locator('[data-test-subj="queue-edit-oil-dialog"]')
      await dialog.locator('[data-test-subj="queue-batch-liters"]').fill('40.65')
      const refused = page.waitForResponse((response) => /\/api\/v1\/milling-batches\/\d+\/$/.test(response.url()) && response.request().method() === 'PATCH')
      await dialog.locator('[data-test-subj="queue-batch-save"]').click()
      expect((await refused).status()).toBe(409)
      const flyout = page.locator('[data-test-subj="oilcorr-flyout"]')
      await expect(flyout).toBeVisible()
      await expect(dialog).toHaveCount(0)
      await expect(flyout.locator('[data-test-subj="oilcorr-value"]')).toHaveValue('40.65')
      await flyout.locator('[data-test-subj="oilcorr-reason"]').fill('Rilettura del contatore della centrifuga')
      const corrected = page.waitForResponse((response) => response.url().endsWith(`/milling-batches/${batchId}/oil-corrections/`))
      await flyout.locator('[data-test-subj="oilcorr-submit"]').click()
      const answer = await (await corrected).json()
      expect(answer).toMatchObject({ applied: true, correction: { baseline_kg: '37.79', cumulative_deviation_percent: '1.46' } })
      await page.keyboard.press('Escape')
      await expect(card).toContainText(/40[,.]65 L/)
      batchId = null
    } finally {
      await withAdmin((adm1) => adm1.cleanUp({ batchId }))
    }
  })
})

test.describe('Autoconsumo: permessi', () => {
  test('il tablet non vede la voce Autoconsumo né la conformità', async ({ page }) => {
    await loginAs(page, 'tablet')
    const response = await page.request.get('/api/v1/compliance/self-use/')
    expect(response.status()).toBe(403)
    const adm1 = complianceApi(page.request)
    expect((await adm1.client.get('/admin-policy/compliance/')).status()).toBe(403)
  })
})

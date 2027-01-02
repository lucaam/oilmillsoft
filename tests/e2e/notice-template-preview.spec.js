const { test, expect } = require('@playwright/test')
const { loginAs } = require('./authHelper')
const { api } = require('./helpers/api')

// The preview of a notification template from the list, without the editor, as an admin: an
// email is the HTML the customer gets, in a sandboxed frame; an SMS is a message bubble. Both
// run on the sample values; the seeded "oil ready" templates are only read.

const PREVIEW = /\/notification-templates\/\d+\/preview\/$/

test.describe('Anteprima dei modelli di notifica', () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, 'admin')
  })

  test("ANT-1: l'anteprima di un'email dall'elenco è l'HTML che riceve il cliente, con il frantoio e il pulsante della partita d'esempio", async ({ page }) => {
    const { mill_name: millName } = await api(page).getJson('/app-settings/')
    await page.goto('/notification_templates')
    const answered = page.waitForResponse((response) => response.request().method() === 'POST' && PREVIEW.test(response.url()))
    await page.getByTestId('notice-template-preview-oil_ready-email-it').click()
    const response = await answered
    expect(response.ok()).toBeTruthy()
    // the sample values: the request carries no draft and no partita
    expect(response.request().postData()).toBeNull()

    const drawer = page.getByTestId('notice-template-preview-flyout')
    await expect(drawer.getByTestId('notice-preview')).toHaveAttribute('data-state', 'ok')
    await expect(drawer.getByTestId('notice-preview-subject')).toContainText(millName)
    const frame = drawer.getByTestId('notice-preview-html')
    await expect(frame).toBeVisible()
    await expect(frame).toHaveAttribute('sandbox', '')
    const email = frame.contentFrame()
    // the logo's alternative text is the mill's name, and so is the heading without a logo
    await expect(email.getByRole('heading', { level: 1, name: millName })).toBeVisible()
    // on the sample values the button leads nowhere: shown, never a link, and said to be a sample
    await expect(email.getByText('Vedi la tua partita', { exact: true })).toBeVisible()
    await expect(email.getByRole('link', { name: 'Vedi la tua partita' })).toHaveCount(0)
    await expect(email.getByText(/Con il PIN a 6 cifre della ricevuta vedi anche olio, addebiti e ricevuta/)).toBeVisible()
    await expect(email.getByText(/Esempio: nel messaggio vero il pulsante apre la pagina della partita del cliente/)).toBeVisible()
    await expect(drawer.getByTestId('notice-preview-bubble')).toHaveCount(0)
  })

  test("ANT-2: l'anteprima di un SMS dall'elenco è un fumetto senza riquadro HTML, e «Modifica» apre l'editor", async ({ page }) => {
    const { mill_name: millName } = await api(page).getJson('/app-settings/')
    await page.goto('/notification_templates')
    await page.getByTestId('notice-template-preview-oil_ready-sms-en').click()

    const drawer = page.getByTestId('notice-template-preview-flyout')
    const bubble = drawer.getByTestId('notice-preview-bubble')
    await expect(bubble).toBeVisible()
    await expect(bubble).toContainText(millName)
    // the sample link on a placeholder host, never the server's fallback address
    await expect(bubble).toContainText(/https:\/\/\[(public address|indirizzo pubblico)\]\/public\/weighing\?t=esempio/)
    await expect(drawer.getByTestId('notice-preview-length')).toContainText(/\d+/)
    await expect(drawer.getByTestId('notice-preview-html')).toHaveCount(0)

    await drawer.getByTestId('notice-template-preview-edit').click()
    await expect(page.getByTestId('notice-template-flyout')).toBeVisible()
    await expect(drawer).toHaveCount(0)
  })
})

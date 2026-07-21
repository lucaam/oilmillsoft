const { test, expect } = require('@playwright/test');
const { login } = require('./authHelper');

// Test: clicking a suggestion should enqueue it and remove it from suggestions
test('clic su suggerimento inserisce in coda e rimuove suggerimento', async ({ page }) => {
  await login(page);
  await page.goto('/queue');
  await page.waitForSelector('main h1');
  // wait for suggestions section (if none available, skip test)
  const hasSuggestions = await page.$('section:has-text("Suggerimenti pesate")');
  if (!hasSuggestions) {
    test.skip('Nessuna sezione suggerimenti presente');
    return;
  }

  // count suggestion buttons with text 'Usa'
  const initialCount = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('section button')).filter(b => b.innerText && b.innerText.includes('Usa')).length;
  });

  if (initialCount === 0) {
    test.skip('Nessun suggerimento disponibile');
    return;
  }

  // click first suggestion 'Usa'
  await page.click('section:has-text("Suggerimenti pesate") button:has-text("Usa")');

  // wait for suggestion count to decrease
  await page.waitForFunction((init) => {
    const curr = Array.from(document.querySelectorAll('section button')).filter(b => b.innerText && b.innerText.includes('Usa')).length;
    return curr < init;
  }, initialCount, { timeout: 5000 });

  // optionally verify queue updated: ensure at least one queued ticket exists
  const queuedExists = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('span')).some(s => s.innerText && s.innerText.toLowerCase().includes('queued'))
      || Array.from(document.querySelectorAll('div')).some(d => d.innerText && d.innerText.toLowerCase().includes('in attesa'));
  });

  expect(queuedExists).toBeTruthy();
});

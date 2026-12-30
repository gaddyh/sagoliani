// Studio admin end-to-end test (stock storefront + legacy production flow).
//
// Drives the real storefront and admin against the local Supabase stack:
//   1. Stock storefront: an artist-published, photographed physical unit is
//      reserved by a customer request (exact-unit capture) and disappears
//      from the public shop.
//   2. Artist logs into /admin, sees the request on the dashboard, and the
//      stock order detail shows the reserved unit with its real photograph.
//      Confirmation needs no artwork choice and never re-allocates.
//   3. A legacy made-to-order request (kept for historic orders; the public
//      RPC still delegates to it while the stock flag is off) is captured
//      directly, then goes through artwork confirmation, print lists, the
//      mapping prep queue, the print queue, inventory bulk creation and a
//      kiln batch.
//   4. Cancelling the stock order releases the one-of-a-kind unit and it
//      returns to the public shop.
//
// Requires: `supabase start`, `npm run reset:dev`, `npm run dev`, and `psql`
// on PATH (toggles the stock flag in the non-exposed stock_internal schema).

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright-core'

const baseUrl = process.env.POC_URL || 'http://127.0.0.1:5173'
const apiBase = process.env.SUPABASE_URL || 'http://127.0.0.1:54321'
const dbUrl = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
const adminEmail = process.env.ADMIN_EMAIL || 'irit@sagoliani.art'
const adminPassword = process.env.ADMIN_PASSWORD || 'studio-dev-2026'
const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

// Deterministic artwork used for the mapping leg; its mapping is cleaned up
// before each run so the prep-queue flow is repeatable.
const testArtworkName = 'דק מן הדק' // the vessel's default artwork

function loadEnvLocal() {
  try {
    const raw = readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    for (const line of raw.split('\n')) {
      const match = line.match(/^([A-Z_]+)=(.*)$/)
      if (match && !process.env[match[1]]) process.env[match[1]] = match[2].trim()
    }
  } catch { /* optional */ }
}
loadEnvLocal()

const anonKey = process.env.VITE_SUPABASE_ANON_KEY
const serviceKey = process.env.SUPABASE_SERVICE_KEY
if (!anonKey || !serviceKey) {
  console.error('Missing VITE_SUPABASE_ANON_KEY / SUPABASE_SERVICE_KEY')
  process.exit(1)
}
const serviceHeaders = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' }

async function service(path, method = 'GET', body, extra = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    method,
    headers: { ...serviceHeaders, ...extra },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`)
  return text ? JSON.parse(text) : null
}

// The stock flag lives in stock_internal, which PostgREST does not expose;
// the test machine's psql talks to the local stack directly.
function setStockFlag(enabled) {
  execFileSync('psql', [dbUrl, '-v', 'ON_ERROR_STOP=1', '-c',
    `update stock_internal.stock_storefront_config set enabled = ${enabled}`], { stdio: 'pipe' })
}

// --- Setup: cleanup, legacy fixture, published stock unit, flag on --------
setStockFlag(false)
// Test residue only: imported real inventory (import_ref set) is never
// touched. Failures are loud — a silent miss leaves stale stock that
// breaks the deterministic flow below.
const phones = ['0520000001', '0520000002', '0529990001', '0529990002', '0501234567', '0508675084']
for (const phone of phones) {
  const response = await fetch(`${apiBase}/rest/v1/orders?customer_phone=eq.${phone}`, { method: 'DELETE', headers: serviceHeaders })
  if (response.status >= 400) throw new Error(`cleanup failed (${response.status}): orders ${phone}`)
}
for (const path of [
  '/rest/v1/production_events?kiln_batch_id=not.is.null',
  '/rest/v1/kiln_batches?id=neq.00000000-0000-0000-0000-000000000000',
  '/rest/v1/ceramic_units?import_ref=is.null',
  '/rest/v1/ceramic_units?import_ref=eq.stock-e2e',
  '/rest/v1/artwork_mapping_versions?product_id=eq.yael-bowl&artwork_id=eq.gallery-12',
]) {
  const response = await fetch(`${apiBase}${path}`, { method: 'DELETE', headers: serviceHeaders })
  if (response.status >= 400) throw new Error(`cleanup failed (${response.status}): ${path}`)
}

// Legacy made-to-order request, captured through the still-live public RPC
// while the stock flag is off (the staged-rollout compatibility path).
const legacyCapture = await fetch(`${apiBase}/rest/v1/rpc/submit_order_request`, {
  method: 'POST',
  headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    p_payload: {
      name: 'בדיקה אוטומטית',
      phone: '052-0000001',
      delivery_type: 'binyamina',
      items: [{ variant_id: 'yael-bowl-speckled-lions-maw', size_label: 'קוטר כ-25 ס״מ', quantity: 1 }],
    },
    p_key: crypto.randomUUID(),
  }),
})
const legacyOrder = await legacyCapture.json()
assert.ok(legacyCapture.ok && legacyOrder.number?.startsWith('R-'), `legacy capture worked: ${JSON.stringify(legacyOrder)}`)

// One published stock unit: finished, QC-passed, photographed, unallocated.
const [stockUnit] = await service('/rest/v1/ceramic_units', 'POST', {
  product_id: 'river-stones', size_label: 'בינוני', material: 'smooth',
  stage_id: 8, quality: 'passed', applied_artwork_id: 'gallery-22', import_ref: 'stock-e2e',
}, { Prefer: 'return=representation' })
const photoPath = `${stockUnit.id}/e2e.webp`
const photoUpload = await fetch(`${apiBase}/storage/v1/object/stock-photos/${photoPath}`, {
  method: 'POST',
  headers: { ...serviceHeaders, 'Content-Type': 'image/webp', 'x-upsert': 'true' },
  body: readFileSync(new URL('../public/assets/products/river-stones/smooth/wild-magic-01.webp', import.meta.url)),
})
if (!photoUpload.ok) throw new Error(`stock photo upload failed: ${await photoUpload.text()}`)
await service(`/rest/v1/ceramic_units?id=eq.${stockUnit.id}`, 'PATCH', { stock_photo_path: photoPath })
const emptyView = await fetch(`${apiBase}/rest/v1/storefront_stock?select=id`, { headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` } })
assert.deepEqual(await emptyView.json(), [], 'the public stock view stays empty before the flag is enabled')
setStockFlag(true)
const stockView = await fetch(`${apiBase}/rest/v1/storefront_stock?select=price_ils`, { headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` } })
const stockViewRows = await stockView.json()
assert.equal(stockViewRows.length, 1, 'the published unit is publicly listed')
assert.equal(Number(stockViewRows[0].price_ils), 120, 'the approved medium river price is used')

const browser = await chromium.launch({ executablePath: chrome, headless: true })
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
const page = await context.newPage()
const fail = (message) => { console.error(`✘ ${message}`); process.exitCode = 1 }

try {
  // --- 1. Stock storefront: reserve the exact photographed unit -----------
  await page.goto(baseUrl)
  await page.getByRole('button', { name: 'לצפייה בצלחת הגשה ״אבני נחל״ – בינונית' }).waitFor()
  assert.equal(await page.locator('.product-open').count(), 1, 'only the published group is listed')
  await page.getByRole('button', { name: 'לצפייה בצלחת הגשה ״אבני נחל״ – בינונית' }).click()
  await page.getByRole('button', { name: 'הוספה לעגלה' }).click()
  assert.equal(await page.getByRole('button', { name: 'בעגלה' }).isDisabled(), true, 'a reserved unit cannot be added twice')
  await page.locator('#cart').getByLabel('שם').fill('בדיקת מלאי')
  await page.locator('#cart').getByLabel('טלפון').fill('052-0000002')
  await page.context().route('https://wa.me/**', (route) => route.fulfill({ status: 200, body: 'ok' }))

  const popupPromise = page.waitForEvent('popup', { timeout: 15000 })
  await page.getByRole('button', { name: 'שריון ושליחת בקשה בוואטסאפ' }).click()
  const popup = await popupPromise
  await popup.waitForURL((url) => url.href.startsWith('https://wa.me/'))
  const popupUrl = popup.url()
  assert.ok(popupUrl.includes('R-'), `server-issued order number appears in the message: ${popupUrl}`)
  const messageText = decodeURIComponent(popupUrl.split('text=')[1] ?? '')
  assert.ok(messageText.includes('אבני נחל'), 'the reserved piece appears in the message')
  assert.ok(messageText.includes('120 ₪'), 'the exact stock price appears in the message')
  assert.ok(messageText.includes('איסוף עצמי'), 'pickup-only is stated in the message')
  await popup.close()
  await page.getByText('נקלטה והפריטים שוריינו').waitFor()
  assert.equal(await page.locator('.capture-error').count(), 0, 'no capture error shown')
  await page.getByRole('button', { name: 'לצפייה בצלחת הגשה ״אבני נחל״ – בינונית' }).waitFor({ state: 'detached' })
  console.log('✔ stock storefront reserved the exact photographed unit and removed it from the shop')

  // --- 2. Admin: login ------------------------------------------------------
  await page.goto(`${baseUrl}/admin`)
  await page.getByLabel('דוא״ל').fill(adminEmail)
  await page.getByLabel('סיסמה').fill(adminPassword)
  await page.getByRole('button', { name: 'כניסה' }).click()
  await page.getByRole('heading', { name: 'מה אני צריכה לעשות עכשיו?' }).waitFor()
  console.log('✔ artist logged in, dashboard renders')

  // --- 3. The stock request keeps its exact unit and photograph -----------
  await page.getByRole('link', { name: 'בקשות חדשות לאישור' }).click()
  await page.getByText('בדיקת מלאי').first().waitFor()
  await page.locator('.sa-order-li').filter({ hasText: 'בדיקת מלאי' }).locator('a.sa-order-row').click()
  await page.getByRole('heading', { name: /הזמנה R-/ }).waitFor()
  const stockPhoto = page.locator('.sa-units .sa-unit-thumb').first()
  await stockPhoto.waitFor()
  assert.ok((await stockPhoto.getAttribute('src')).includes('stock-photos'), 'the reserved unit shows its real photograph')
  await page.getByText('אין צורך בהדפסה').first().waitFor()
  assert.equal(await page.getByRole('button', { name: 'הקצאת חלופה' }).count(), 0, 'a one-of-a-kind stock unit cannot be silently replaced')
  await page.getByRole('button', { name: 'אישור הזמנה' }).click()
  assert.equal(await page.getByLabel('בחירת ציור').count(), 0, 'a finished stock item needs no artwork choice')
  await page.getByRole('button', { name: 'אישור סופי' }).click()
  await page.locator('.sa-notice').getByText('ההזמנה אושרה').waitFor()
  console.log('✔ stock request confirmed with its exact unit, photograph and no re-allocation')

  // --- 3b. Legacy request: confirm and allocate production units ---------
  await page.goto(`${baseUrl}/admin/orders`)
  await page.getByText('בדיקה אוטומטית').first().waitFor()
  await page.locator('.sa-order-li').filter({ hasText: 'בדיקה אוטומטית' }).locator('a.sa-order-row').click()
  await page.getByRole('heading', { name: /הזמנה R-/ }).waitFor()
  await page.getByRole('button', { name: 'אישור הזמנה' }).click()
  await page.getByRole('button', { name: 'אישור סופי' }).click()
  await page.locator('.sa-notice').getByText('ההזמנה אושרה').waitFor()
  await page.locator('.sa-units li').first().waitFor({ timeout: 15000 })
  console.log('✔ legacy request confirmed and physical units allocated')

  // --- 3c. Print list for the order (aggregated by artwork and size) ------
  await page.getByRole('button', { name: 'רשימת הדפסות להזמנה' }).click()
  const printList = page.locator('.sa-print-list textarea')
  await printList.waitFor()
  const printListText = await printList.inputValue()
  assert.ok(printListText.includes(`רשימת הדפסות · R-`), 'the print list is titled with the order number')
  assert.ok(printListText.includes(`${testArtworkName}: צריכה מהציור הזה 1 יחי'. גובה 15 ורוחב 12 ס"מ.`), `aggregated print line per artwork and size: ${printListText}`)
  await page.getByRole('button', { name: 'העתקה ללוח' }).click()
  await page.getByText('✔ הועתק ללוח').waitFor()
  console.log('✔ order print list aggregates artwork and print size with copy-to-clipboard')

  // --- 3d. Multi-order aggregated print list (orders page) -----------------
  await page.goto(`${baseUrl}/admin/orders`)
  await page.locator('.sa-order-li').filter({ hasText: 'בדיקה אוטומטית' }).locator('.sa-order-check').check()
  await page.getByRole('button', { name: 'רשימת הדפסות מצטברת' }).click()
  const aggregateBox = page.locator('.sa-print-list textarea')
  await aggregateBox.waitFor()
  const aggregateText = await aggregateBox.inputValue()
  assert.ok(aggregateText.includes('רשימת הדפסות מצטברת · 1 הזמנות · R-'), 'aggregate header lists the selected orders')
  assert.ok(aggregateText.includes(`${testArtworkName}: צריכה מהציור הזה 1 יחי'. גובה 15 ורוחב 12 ס"מ.`), 'aggregated line matches the order print list')
  await page.getByRole('button', { name: 'העתקה ללוח' }).click()
  await page.getByText('✔ הועתק ללוח').waitFor()
  console.log('✔ orders page multi-select aggregated print list works')

  // --- 4. Mapping prep queue -> print queue (M2) ----------------------------
  await page.goto(`${baseUrl}/admin/mappings`)
  await page.getByRole('heading', { name: 'שילובי הכנה' }).waitFor()
  await page.locator('.sa-item-row').filter({ hasText: testArtworkName }).getByRole('button', { name: 'הכנה' }).click()
  const widthInput = page.locator('.sa-form-grid input[type="number"]').first()
  await widthInput.waitFor()
  assert.equal(await widthInput.inputValue(), '12', 'print width prefilled from the vessel decoration area')
  await page.getByRole('button', { name: 'שמירת ההכנה' }).click()
  await page.locator('.sa-notice').getByText('ההכנה נשמרה').waitFor()
  console.log('✔ mapping saved with prefilled decoration-area dimensions')

  await page.goto(`${baseUrl}/admin/print`)
  await page.getByRole('heading', { name: 'תור הדפסות' }).waitFor()
  await page.locator('.sa-print-groups > li').filter({ hasText: testArtworkName }).waitFor()
  await page.getByRole('button', { name: 'סימון כל ההדפסות כבוצעו' }).click()
  await page.locator('.sa-notice').getByText('סומנו כבוצעו').waitFor()
  assert.equal(await page.locator('.sa-print-groups > li').count(), 0, 'print queue empties after marking printed')
  console.log('✔ print queue marked printed and emptied')

  // --- 5. Inventory: stage filters + bulk creation (M2) ---------------------
  await page.goto(`${baseUrl}/admin/inventory`)
  await page.getByRole('heading', { name: 'מלאי קרמיקה' }).waitFor()
  await page.locator('.sa-unit-list li').first().waitFor({ timeout: 15000 })
  const before = await page.locator('.sa-unit-list li').count()
  await page.getByRole('button', { name: '+ הוספת יחידות' }).click()
  await page.getByLabel('כמות').fill('2')
  await page.getByLabel("שלב התחלתי").selectOption('שריפה ראשונה')
  await page.getByRole('button', { name: 'הוספת 2 יחידות' }).click()
  await page.locator('.sa-notice').getByText('2 יחידות נוספו').waitFor()
  await page.locator('.sa-unit-list li').first().waitFor()
  assert.equal(await page.locator('.sa-unit-list li').count(), before + 2, 'bulk creation adds the units')
  await page.getByRole('button', { name: /שריפה ראשונה/ }).click()
  await page.locator('.sa-unit-list li').first().waitFor()
  console.log('✔ inventory list, bulk creation and stage filter work')

  // --- 5b. Kiln batch flow (M3) ----------------------------------------------
  await page.goto(`${baseUrl}/admin/kiln`)
  await page.getByRole('heading', { name: 'תנורים' }).waitFor()
  // Deselect everything first — the real imported inventory must never
  // enter a test batch — then select only the two test units.
  const checkedBoxes = page.locator('input.sa-order-check:checked')
  while (await checkedBoxes.count()) await checkedBoxes.first().uncheck()
  const testUnitRows = page.locator('.sa-unit-row').filter({ hasText: 'תבנית לעוגה' }).locator('input')
  for (let i = 0; i < await testUnitRows.count(); i += 1) await testUnitRows.nth(i).check()
  await page.getByRole('button', { name: 'יצירת אצווה (2 כלים)' }).click()
  await page.locator('.sa-notice').getByText('נפתחה אצווה עם 2 כלים').waitFor()
  await page.getByRole('button', { name: 'התחלת שריפה' }).click()
  await page.locator('.sa-notice').getByText('השריפה החלה').waitFor()
  await page.getByRole('button', { name: 'השלמת השריפה' }).click()
  await page.locator('.sa-batch-results .sa-unit-row').nth(1).getByLabel('פסול').check()
  await page.getByRole('button', { name: 'אישור תוצאות השריפה' }).click()
  await page.locator('.sa-notice').getByText('האצווה הושלמה').waitFor()
  await page.getByText('תקינים: 1').waitFor()
  await page.getByText('פסול: 1').waitFor()
  console.log('✔ kiln batch created, fired and completed with per-unit results')

  // --- 6. Cancelling the stock order releases the one-of-a-kind unit -------
  await page.goto(`${baseUrl}/admin/orders`)
  await page.locator('.sa-order-li').filter({ hasText: 'בדיקת מלאי' }).locator('a.sa-order-row').click()
  await page.getByRole('button', { name: 'ביטול ההזמנה' }).click()
  await page.getByLabel('סיבת הביטול').fill('בדיקה')
  await page.getByRole('button', { name: 'אישור ביטול' }).click()
  await page.locator('.sa-notice').getByText('ההזמנה בוטלה והמלאי שוחרר').waitFor()
  await page.goto(baseUrl)
  await page.getByRole('button', { name: 'לצפייה בצלחת הגשה ״אבני נחל״ – בינונית' }).waitFor()
  console.log('✔ cancelling the stock order released the unit back to the public shop')

  await browser.close()
  console.log('\nStudio admin e2e: all steps passed.')
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
  await page.screenshot({ path: 'validation/studio-admin-failure.png', fullPage: true }).catch(() => {})
  await browser.close()
} finally {
  try { setStockFlag(false) } catch { /* best effort: next run resets it first */ }
}

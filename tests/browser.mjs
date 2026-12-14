import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
const { chromium } = createRequire(new URL('../web/package.json', import.meta.url))('playwright-core')
const base = process.env.PUBLIC_URL || 'http://localhost:8787'
const dir = 'test-results'
mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || 'chrome',
  headless: true,
  args: [
    '--disable-gpu',
    '--disable-extensions',
    '--renderer-process-limit=2',
    '--disk-cache-size=10485760',
  ],
})
const page = await browser.newPage({ viewport: { width: 1360, height: 840 }, locale: 'id-ID' })
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
page.setDefaultTimeout(15000)
const shot = async (name) => {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: dir + '/' + name + '.png', fullPage: true })
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    name + ' horizontal overflow',
  )
}
const button = (name) => page.getByRole('button', { name, exact: true })
const text = (s) => page.getByText(s, { exact: true }).first().waitFor()
const nav = (title) => page.getByRole('link', { name: title, exact: true }).first().click()
const email = randomUUID().slice(0, 8) + '@example.org',
  pw = randomUUID()
const credentials = async () => {
  await page.locator('[name=email]').fill(email)
  await page.locator('[name=password]').fill(pw)
}
const mobile = () => page.setViewportSize({ width: 390, height: 844 })
const desktop = () => page.setViewportSize({ width: 1360, height: 840 })
try {
  await page.goto(base)
  await page.getByRole('button', { name: 'ID · Bahasa Indonesia' }).click()
  await nav('Buat akun')
  await button('Daftar').waitFor()
  assert.equal(await page.locator('video, a[href="#demo"]').count(), 0)
  await shot('01-register')
  await credentials()
  await button('Daftar').click()
  await text('Saldo tersedia')
  assert.equal(await page.locator('video, a[href="#demo"]').count(), 0)
  await shot('02-saldo')
  await button('Buat top-up').click()
  await text('Menunggu')
  await shot('03-pending')
  await button('Simulasikan pembayaran').click()
  await text('Pembayaran terverifikasi. Saldo sudah masuk.')
  await nav('Kembali ke saldo')
  await text('+Rp50.000')
  console.log('PASS browser register + QRIS')
  await nav('Deployments')
  await button('Buat deployment').click()
  await text('Berjalan')
  await shot('04-deployment')
  const popup = page.waitForEvent('popup')
  await page.locator('.site').click()
  const web = await popup
  await web.getByText('Container kamu aktif.').waitFor()
  await web.screenshot({ path: dir + '/05-site.png' })
  await web.close()
  await button('Hentikan').click()
  await text('Dihentikan')
  console.log('PASS browser deploy, site, stop')
  await nav('AI Playground')
  await button('Kelola API key').click()
  await button('Buat API key').click()
  await text('Sudah disimpan')
  const secret = await page.locator('.notice code').innerText()
  assert(secret.startsWith('ut_'))
  await button('Sudah disimpan').click()
  assert(
    !(await page
      .locator('body')
      .innerText()
      .then((x) => x.includes(secret))),
  )
  await button('Tutup API key').click()
  const run = async (scenario) => {
    await page.locator('select').selectOption(scenario)
    const before = page.url()
    await button('Kirim · Rp500').click()
    await page.waitForURL((u) => u.href !== before)
  }
  await run('normal')
  await text('Aruna · Simulasi')
  await run('fallback')
  await text('Banyu · Simulasi')
  await text('Banyu · Cadangan')
  await shot('06-failover')
  await mobile()
  await shot('07-mobile-ai')
  await run('fail')
  await button('Jalankan ulang · Rp500').click()
  await text('Aruna · Simulasi')
  await text('Lihat job sebelumnya')
  await nav('Saldo')
  await text('Rp48.500')
  assert.equal(await page.locator('a.item').count(), 4)
  await shot('08-mobile-saldo')
  await desktop()
  await shot('09-ledger')
  await page.locator('button[title="Keluar"]').click()
  await nav('Masuk')
  await credentials()
  await button('Masuk').click()
  await text('Rp48.500')
  assert.deepEqual(errors, [])
  console.log(
    'PASS browser key, AI success, failover, both failed + retry, ledger, mobile, logout/login',
  )
} catch (e) {
  await page.screenshot({ path: dir + '/failure.png', fullPage: true })
  console.error(errors)
  throw e
} finally {
  await browser.close()
}

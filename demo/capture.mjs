import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
const { chromium } = createRequire(new URL('../web/package.json', import.meta.url))('playwright-core')
process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const base = process.env.PUBLIC_URL || 'http://localhost:8787'
const cfg = await (await fetch(base + '/api/config')).json()
assert.equal(cfg.ai, 'coding')
assert.equal(cfg.payment, 'demo')
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: [
    '--disable-gpu',
    '--disable-extensions',
    '--renderer-process-limit=2',
    '--disk-cache-size=10485760',
  ],
})
const page = await browser.newPage({
  viewport: { width: 1360, height: 840 },
  locale: 'id-ID',
  deviceScaleFactor: 1.25,
  reducedMotion: 'reduce',
})
const errors = [],
  points = { host: new URL(base).host }
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(55000)
const button = (name) => page.getByRole('button', { name, exact: true })
const nav = (name) => page.getByRole('link', { name, exact: true }).first()
const text = (s) => page.getByText(s, { exact: true }).first().waitFor()
const read = async () => (await page.request.get(base + '/api/state')).json()
mkdirSync('shots', { recursive: true })
async function shot(name, target, p = page) {
  await p.evaluate(() => document.fonts.ready)
  await p.mouse.move(1, 1)
  const rect = await target.boundingBox()
  assert(rect, 'target ' + name)
  points[name] = [Math.round(rect.x + rect.width * 0.57), Math.round(rect.y + rect.height * 0.51)]
  const emphasize = {
    wallet: '.balance form',
    credit: '.wallet',
    templates: '.choice.palette',
    deployed: 'article .url',
    key: '.keys .notice',
    route: '.panel label:has(select:last-child) >> nth=1',
    audit: '.response .attempt',
    ledger: 'a.item[href^="#ai/"]',
  }
  if (emphasize[name]) {
    const bounds = await p.locator(emphasize[name]).evaluateAll((items) =>
      items.map((x) => {
        const r = x.getBoundingClientRect()
        return [r.left, r.top, r.right, r.bottom]
      }),
    )
    assert(bounds.length > 0)
    const [l, t, r, b] = bounds[0],
      bottom = bounds.at(-1)[3]
    points[name + 'Box'] = [l - 5, t - 5, r - l + 10, bottom - t + 10].map(Math.round)
  }
  await p.screenshot({
    path: 'shots/' + name + '.png',
    animations: 'disabled',
    caret: 'hide',
    mask: [p.locator('.notice code')],
    maskColor: '#133938',
  })
  writeFileSync('shots/points.json', JSON.stringify(points))
  console.log(name, points[name])
}
let keyID
try {
  await page.goto(base)
  await page.getByRole('button', { name: 'ID · Bahasa Indonesia' }).click()
  await nav('Buat akun').click()
  await button('Daftar').waitFor()
  await shot('register', button('Daftar'))
  await page.locator('[name=email]').fill('demo.' + randomUUID().slice(0, 4) + '@example.org')
  await page.locator('[name=password]').fill(randomUUID())
  await shot('signup', button('Daftar'))
  await button('Daftar').click()
  await text('Saldo tersedia')
  await shot('wallet', button('Buat top-up'))
  await button('Buat top-up').click()
  await text('Menunggu')
  await shot('pending', button('Simulasikan pembayaran'))
  await button('Simulasikan pembayaran').click()
  await text('Pembayaran terverifikasi. Saldo sudah masuk.')
  await shot('paid', nav('Kembali ke saldo'))
  await nav('Kembali ke saldo').click()
  await text('+Rp50.000')
  await shot('credit', nav('Deployments'))
  await nav('Deployments').click()
  await text('Deployment baru')
  await shot('templates', page.locator('.choice.palette'))
  await page.locator('.choice.palette').click()
  await shot('selected', button('Buat deployment'))
  await button('Buat deployment').click()
  await text('Berjalan')
  await shot('deployed', page.locator('.site'))
  const pop = page.waitForEvent('popup')
  await page.locator('.site').click()
  const site = await pop
  await site.locator('h1').waitFor()
  assert.equal(await site.locator('h1').textContent(), 'Studio palet')
  await shot('studio', site.locator('button'), site)
  await site.locator('input').fill('E75B28')
  await site.locator('button').click()
  await site.getByText('#E75B28').waitFor({ timeout: 6000 })
  await shot('orange', site.getByText('Lihat JSON', { exact: false }), site)
  await site.getByText('Lihat JSON', { exact: false }).click()
  await site.waitForTimeout(400)
  assert((await site.locator('body').innerText()).includes('#E75B28'))
  await site.close()
  await button('Hentikan').click()
  await text('Dihentikan')
  await nav('AI Playground').click()
  await text('Asisten coding')
  await shot('ai', button('Kelola API key'))
  await button('Kelola API key').click()
  await button('Buat API key').click()
  await text('Sudah disimpan')
  keyID = (await read()).keys[0].id
  await shot('key', button('Sudah disimpan'))
  await button('Sudah disimpan').click()
  await button('Tutup API key').click()
  await page.getByLabel('Model AI').selectOption('glm-5.3-flash')
  await page.evaluate(() => window.scrollTo(0, 0))
  await shot('ask', button('Kirim · Rp500'))
  await button('Kirim · Rp500').click()
  await page.locator('.response .answer').waitFor()
  await page.evaluate(() => window.scrollTo(0, 0))
  await shot('answer', page.locator('.ideas button').nth(1))
  await page.locator('.ideas button').nth(1).click()
  await page.getByLabel('Jalur permintaan').selectOption('fallback')
  await page.evaluate(() => window.scrollTo(0, 0))
  await shot('route', button('Kirim · Rp500'))
  await button('Kirim · Rp500').click()
  await text('MiMo V2.6 Flash · Cadangan')
  await page.locator('.response .answer').waitFor()
  await page.evaluate(() => window.scrollTo(0, 0))
  await shot('fallback', nav('Saldo'))
  const state = await read()
  assert.equal(state.balance, 49000)
  assert.equal(state.reserved, 0)
  assert.equal(state.jobs[0].provider, 'MiMo V2.6 Flash')
  assert.equal(state.jobs[1].provider, 'GLM 5.3 Flash')
  assert.deepEqual(
    state.jobs[0].attempts.map((x) => x.status),
    ['failed', 'succeeded'],
  )
  assert.equal(state.entries.filter((e) => e.job_id === state.jobs[0].id).length, 1)
  console.log(
    'live jobs',
    state.jobs[1].id,
    state.jobs[0].id,
    'two attempts, one debit of Rp500, balance',
    state.balance,
  )
  await nav('Saldo').click()
  await text('Rp49.000')
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await shot('ledger', page.locator('a.item').first())
  await page.locator('a.item').first().click()
  await text('MiMo V2.6 Flash · Cadangan')
  await page
    .locator('.response .attempt')
    .last()
    .evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await shot('audit', page.locator('.response .attempt').last())
  await page.setViewportSize({ width: 390, height: 844 })
  for (const name of ['ai', 'deployments', 'saldo']) {
    await page.evaluate((n) => (location.hash = n), name)
    await page.waitForTimeout(400)
    await page.screenshot({ path: 'shots/mobile-' + name + '.png', fullPage: true })
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      name + ' horizontal overflow',
    )
  }
  assert.deepEqual(errors, [])
} catch (e) {
  console.log(errors)
  await page.screenshot({
    path: '../test-results/live-failure.png',
    mask: [page.locator('.notice code')],
  })
  throw e
} finally {
  if (keyID) await page.request.delete(base + '/api/keys/' + keyID, { headers: { 'X-Uptrail': '1' } })
  await browser.close()
}

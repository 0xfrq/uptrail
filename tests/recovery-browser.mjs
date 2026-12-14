import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(new URL('../web/package.json', import.meta.url))
const { chromium } = require('playwright-core')
const base = process.env.PUBLIC_URL || 'http://localhost:8787'
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || 'chrome',
  args: ['--disable-gpu', '--renderer-process-limit=1', '--disk-cache-size=4194304'],
})
const p = await browser.newPage({
  locale: 'id-ID',
  reducedMotion: 'reduce',
  viewport: { width: 1360, height: 840 },
})
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text())
})
p.setDefaultTimeout(20000)
mkdirSync('test-results', { recursive: true })
const button = (name) => p.getByRole('button', { name, exact: true })
const link = (name) => p.getByRole('link', { name, exact: true }).click()
const see = (name) => p.getByText(name, { exact: true }).first().waitFor()
const snap = (name) => p.screenshot({ path: 'test-results/recovery-' + name + '.png', fullPage: true })
async function audit(name) {
  await p.evaluate(() => document.fonts.ready)
  if (!(await p.evaluate(() => !!window.axe)))
    await p.addScriptTag({ path: require.resolve('axe-core/axe.min.js') })
  for (const theme of ['light', 'dark']) {
    for (const width of [320, 375, 390, 420, 421, 540, 541, 768, 781, 980, 981, 1024, 1360]) {
      await p.setViewportSize({ width, height: 840 })
      const bad = await p.evaluate(() => {
        const bad = []
        if (document.documentElement.scrollWidth > innerWidth) bad.push('overflow')
        for (const e of document.querySelectorAll('a,button,.brief,.sheet,.item,li,code,h2,p,.grow')) {
          if (e.matches('.skip')) continue
          const r = e.getBoundingClientRect()
          if (
            r.width &&
            (r.left < -0.1 ||
              r.right > innerWidth + 0.1 ||
              e.scrollWidth > e.clientWidth + 1 ||
              (e.matches('a,button') &&
                (r.width < 43.9 || r.height < 43.9 || getComputedStyle(e).cursor !== 'pointer')))
          )
            bad.push([e.outerHTML.slice(0, 90), r.width, r.height, e.scrollWidth])
        }
        return bad
      })
      if ([320, 390, 1360].includes(width)) await snap(name + '-' + theme + '-' + width)
      if (bad.length) errors.push({ name, theme, width, bad })
      if ([390, 1360].includes(width)) {
        const violations = await p.evaluate(async () =>
          (
            await window.axe.run(document, {
              runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
            })
          ).violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
        )
        if (violations.length) errors.push({ name, theme, width, violations })
      }
    }
    await button('Gunakan tema ' + (theme === 'light' ? 'gelap' : 'terang')).click()
  }
  console.log('checked', name, '26 layouts, 4 axe scans, cumulative issues', errors.length)
}
try {
  const cfg = await (await p.request.get(base + '/api/config')).json()
  assert.equal(cfg.payment, 'demo')
  assert.equal(cfg.ai, 'demo')
  await p.goto(base)
  await p.getByRole('button', { name: 'ID · Bahasa Indonesia' }).click()
  await link('Buat akun')
  await p.locator('#email').fill(randomUUID().slice(0, 8) + '@example.org')
  await p.locator('#pw').fill(randomUUID())
  await p.locator('#pw').press('Enter')
  const selected = p.locator('nav a[aria-current="page"]')
  for (const width of [1360, 320]) {
    await p.setViewportSize({ width, height: 840 })
    await link('Pemulihan AI')
    await p.locator('.recovery').waitFor()
    assert.equal(new URL(p.url()).hash, '#ai/pemulihan')
    assert.equal(await selected.innerText(), 'Pemulihan AI')
    if (width === 1360) await link('Saldo')
  }
  await link('Isi saldo untuk uji · Rp500')
  await p.locator('#value').fill('1500')
  await button('Buat top-up').click()
  await button('Simulasikan pembayaran').click()
  await link('Uji pemulihan hasil AI')
  await see('Pilih gangguan')
  await audit('start')
  await p.getByRole('button', { name: /Konfirmasi terputus/ }).click()
  await p.getByRole('button', { name: /Penerima offline/ }).click()
  await p.keyboard.press('Tab')
  await p.keyboard.press('Tab')
  assert(
    await button('Jalankan uji · Rp500').evaluate(
      (e) => e === document.activeElement && e.matches(':focus-visible'),
    ),
  )
  await p.keyboard.press('Enter')
  await see('Hasil aman, pengiriman tertunda')
  await see('Banyu · Cadangan')
  await audit('blocked')
  await link('Saldo')
  await link('Periksa 1 pengiriman AI yang tertunda')
  await button('Perlu tindakan (1)').click()
  await button('Semua').click()
  await p.locator('.recovery a.item').first().click()
  await p.reload()
  await p.locator('.recovery').waitFor()
  assert.equal(await selected.innerText(), 'Pemulihan AI')
  await button('Kirim ulang hasil · Rp0').click()
  await see('Pengiriman terkonfirmasi')
  await button('Bandingkan isi kiriman').click()
  await see('Isi identik dengan hasil AI.')
  await button('Tutup perbandingan').click()
  await link('Uji skenario lain')
  await p.getByRole('button', { name: /Konfirmasi terputus/ }).click()
  await button('Jalankan uji · Rp500').click()
  await see('Hasil masuk, konfirmasi terputus')
  const job = p.url().split('/').at(-1)
  const proof = await p.locator('.proof code').last().innerText()
  await link('Buka job AI')
  await link('Periksa pengiriman')
  await link('Semua pengiriman')
  await audit('queue')
  await link('Kembali ke AI Playground')
  await link('Periksa pengiriman (1)')
  await p.locator('.recovery a.item').first().click()
  await p.setViewportSize({ width: 320, height: 800 })
  await button('Kirim ulang hasil · Rp0').press('Enter')
  await see('Pengiriman terkonfirmasi')
  await see(proof)
  await button('Bandingkan isi kiriman').click()
  await see('Isi identik dengan hasil AI.')
  await audit('confirmed')
  const task = p.waitForEvent('download')
  await button('Unduh bukti JSON').click()
  const receipt = JSON.parse(readFileSync(await (await task).path(), 'utf8'))
  assert.equal(receipt.job_id, job)
  assert.equal(receipt.delivery.receipt, proof)
  assert.equal(receipt.delivery.attempts.at(-1).http_status, 200)
  assert.equal(receipt.delivery.debit.amount, -500)
  assert(!receipt.messages && !receipt.result && !receipt.delivery.secret)
  await link('Lihat debit')
  await see('−Rp500')
  assert.equal(await p.locator('a.item').count(), 1)
  await link('AI Playground')
  await link('Uji pemulihan hasil AI')
  await button('Perlu tindakan (0)').click()
  await see('Semua pengiriman sudah ditangani.')
  await link('Kembali ke AI Playground')
  await p.getByRole('checkbox').check()
  await button('Kirim · Rp500').click()
  await p.waitForURL(/#ai\/job_/)
  await see('Aruna · Simulasi')
  const normal = p.url().split('/').at(-1)
  await link('Periksa pengiriman')
  await see('Pengiriman terkonfirmasi')
  assert(p.url().endsWith('/pemulihan/' + normal))
  await see('Rp0')
  await p.route('**/api/jobs/*/receipt', (route) => route.fulfill({ status: 200, json: {} }))
  await button('Bandingkan isi kiriman').click()
  await see('Isi kiriman berbeda. Minta operator memeriksa ID job ini.')
  await p.unroute('**/api/jobs/*/receipt')
  await button('Bandingkan isi kiriman').click()
  await see('Isi identik dengan hasil AI.')
  assert.deepEqual(errors, [])
  console.log(
    'PASS recovery UI, two failures, refresh, receipt comparison + mismatch, JSON, ledger deep link, real inbox, mobile keyboard',
  )
} catch (e) {
  await snap('failure')
  console.log(JSON.stringify(errors).slice(0, 2000))
  throw e
} finally {
  await browser.close()
}

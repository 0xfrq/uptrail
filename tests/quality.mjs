import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
const require = createRequire(new URL('../web/package.json', import.meta.url))
const { chromium } = require('playwright-core')
const base = process.env.PUBLIC_URL || 'http://localhost:8787'
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || 'chrome',
  args: ['--disable-gpu', '--renderer-process-limit=2', '--disk-cache-size=10485760'],
})
const context = await browser.newContext({
  reducedMotion: 'reduce',
  locale: 'id-ID',
  permissions: ['clipboard-write', 'clipboard-read'],
})
const p = await context.newPage()
mkdirSync('test-results', { recursive: true })
const errors = [],
  issues = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('console', (e) => {
  if (e.type() === 'error') errors.push(e.text())
})
p.setDefaultTimeout(18000)
const btn = (name) => p.getByRole('button', { name, exact: true })
const click = (name) => btn(name).first().click()
const nav = (name) => p.getByRole('link', { name, exact: true }).first().click()
const visible = (text) => p.getByText(text, { exact: true }).first().waitFor()
const viewport = (width) => p.setViewportSize({ width, height: 844 })
const post = async (path, data) => {
  const r = await p.request.post(base + '/api/' + path, { data, headers: { 'X-Uptrail': '1' } })
  assert(r.ok(), String(r.status()))
  return r.json()
}
const copy = async (name) => {
  await click(name)
  await btn('Tersalin').first().waitFor()
  assert(await p.evaluate(async () => !!(await navigator.clipboard.readText()).length))
}
async function audit(screen) {
  await p.evaluate(() => document.fonts.ready)
  for (const width of [320, 375, 390, 540, 768, 781, 980, 981, 1024, 1440]) {
    await viewport(width)
    const bad = await p.evaluate(() => {
      const res = []
      if (document.documentElement.scrollWidth > innerWidth) res.push('overflow')
      for (const e of document.querySelectorAll(
        'button,a,label,input,select,textarea,video,img,.sheet,.attempt,.item,.row,.walletfoot',
      )) {
        const r = e.getBoundingClientRect()
        if (!r.width || e.matches('.skip')) continue
        if (r.left < -0.1 || r.right > innerWidth + 0.1) res.push(e.outerHTML.split('>')[0].slice(0, 65))
        if (
          e.matches('button,a,input:not([type=checkbox]),select,textarea') &&
          (r.height < 43.9 || r.width < 43.9)
        )
          res.push('target ' + e.className + ' ' + r.width + 'x' + r.height)
        if (e.matches('button:enabled,a,select') && getComputedStyle(e).cursor !== 'pointer')
          res.push('cursor ' + e.className)
      }
      return res
    })
    if (bad.length) issues.push({ screen, width, bad })
    if (width === 320 || width === 390 || width === 1440) {
      await p.screenshot({ path: 'test-results/' + screen + '-' + width + '.png', fullPage: true })
    }
    if (width === 390 || width === 1440) {
      if (!(await p.evaluate(() => !!window.axe)))
        await p.addScriptTag({ path: require.resolve('axe-core/axe.min.js') })
      const findings = await p.evaluate(async () => {
        const result = await window.axe.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
        })
        return result.violations.map((x) => [x.id, x.nodes.map((n) => [n.target, n.failureSummary])])
      })
      if (findings.length) issues.push({ screen, width, findings })
    }
  }
  console.log('checked', screen, '10 widths, 2 axe scans, cumulative findings', issues.length)
}
async function themes(screen) {
  await audit(screen + '-light')
  await click('Gunakan tema gelap')
  await audit(screen + '-dark')
  await click('Gunakan tema terang')
}
try {
  const cfg = await (await p.request.get(base + '/api/config')).json()
  assert.equal(cfg.payment, 'demo')
  await p.goto(base)
  await p.getByRole('button', { name: 'ID · Bahasa Indonesia' }).click()
  await nav('Buat akun')
  await btn('Daftar').waitFor()
  assert.equal(await p.locator('video, a[href="#demo"]').count(), 0)
  if (cfg.ai === 'demo') {
    await themes('auth')
    await viewport(390)
    await p.evaluate(() => document.activeElement.blur())
    await p.locator('#email').focus()
    await p.keyboard.press('Shift+Tab')
    await p.keyboard.press('Shift+Tab')
    assert(await btn('Gunakan tema gelap').evaluate((e) => e === document.activeElement))
    assert(await p.evaluate(() => document.activeElement.matches(':focus-visible')))
    await p.keyboard.press('Enter')
    await btn('Gunakan tema terang').waitFor()
    await click('Gunakan tema terang')
    await click('Daftar')
    assert(await p.locator('#email').evaluate((e) => !e.validity.valid))
    await click('Masuk')
    await p.getByRole('heading', { name: 'Masuk ke Uptrail' }).waitFor()
    await click('Daftar')
    await click('Tampilkan kata sandi')
    assert.equal(await p.locator('#pw').getAttribute('type'), 'text')
    await click('Sembunyikan kata sandi')
  }
  await p.locator('#email').fill(randomUUID() + '@example.org')
  await p.locator('#pw').fill(randomUUID())
  await p.locator('#pw').press('Enter')
  await visible('Saldo tersedia')
  if (cfg.ai === 'demo') {
    await viewport(320)
    await nav('AI Playground')
    await nav('Isi saldo untuk mengirim · Rp500')
    await p.locator('#value').fill('1')
    await click('Buat top-up')
    assert(await p.locator('#value').evaluate((e) => e.validity.rangeUnderflow))
    for (const value of ['Rp10.000', 'Rp100.000', 'Rp250.000', 'Rp50.000']) await click(value)
  }
  await click('Buat top-up')
  await visible('Menunggu')
  if (cfg.ai === 'demo') {
    await themes('pending')
    await copy('Salin order')
    await copy('Salin tautan pembayaran')
    const tab = context.waitForEvent('page')
    await p.locator('.url a').click()
    const popup = await tab
    await popup.getByText('Menunggu', { exact: true }).waitFor()
    await popup.close()
  }
  await click('Simulasikan pembayaran')
  await visible('Pembayaran terverifikasi. Saldo sudah masuk.')
  await nav('Kembali ke saldo')
  await visible('+Rp50.000')
  if (cfg.ai === 'demo') {
    await themes('saldo')
    await viewport(390)
    await p.locator('.skip').focus()
    await p.keyboard.press('Enter')
    assert(await p.locator('h1').evaluate((e) => document.activeElement === e))
    await p.route(
      '**/api/payments',
      (route) => route.fulfill({ status: 200, contentType: 'application/json', body: 'null' }),
      { times: 1 },
    )
    await click('Buat top-up')
    await click('Tutup pesan')
    await click('Top-up')
    await p.locator('input[type=search]').fill('none-match')
    await click('Hapus pencarian')
    await p.locator('.item').first().click()
    await nav('Kembali ke saldo')
    await p.locator('.last').click()
    await nav('Kembali ke saldo')
    await click('Transaksi')
    await p.locator('.item').first().click()
    await nav('Kembali ke saldo')
    const external = await post('payments', { amount: 2000 })
    await visible('Rp2.000')
    await post('payments/' + external.id + '/simulate', {})
    await visible('+Rp2.000')
    console.log('PASS SSE updates from outside React with no reload')
    await nav('Deployments')
    for (const name of ['clock', 'web', 'palette']) await p.locator('.choice.' + name).click()
    await p.getByLabel('Nama deployment').fill('studio-1234')
    await p.getByRole('checkbox').check()
    await click('Buat deployment')
    await visible('Gagal')
    await click('Mulai ulang')
    await visible('Berjalan')
    await copy('Salin URL')
    await themes('docker')
    await viewport(390)
    await click('Hentikan')
    await visible('Dihentikan')
    await click('Jalankan')
    await visible('Berjalan')
    await click('Hentikan')
    await visible('Dihentikan')
  }
  await nav('AI Playground')
  await p.locator('textarea').waitFor()
  if (cfg.ai === 'demo') {
    await click('Kelola API key')
    await click('Buat API key')
    await copy('Salin API key')
    await click('Sudah disimpan')
    p.once('dialog', (dialog) => dialog.accept())
    await click('Cabut')
    await p.getByText(/^Dicabut/).waitFor()
    await btn('Tutup API key').press('Escape')
    await btn('Kelola API key').waitFor()
    await p.locator('textarea').fill('  ')
    await click('Kirim · Rp500')
    await visible('Tulis pesan antara 1 dan 4.000 byte.')
    await p
      .locator('textarea')
      .fill(
        'Salin contoh kode ini. ' +
          String.fromCharCode(96).repeat(3) +
          'go\nfmt.Println("OK")\n' +
          String.fromCharCode(96).repeat(3),
      )
    await p.getByLabel('Jalur permintaan').selectOption('fallback')
    await click('Kirim · Rp500')
    await visible('Banyu · Cadangan')
    await copy('Salin jawaban')
    await copy('Salin kode')
    await copy('Salin ID job')
    await themes('ai')
    await viewport(390)
    await p.getByLabel('Jalur permintaan').selectOption('fail')
    await click('Kirim · Rp500')
    await click('Jalankan ulang · Rp500')
    await visible('Lihat job sebelumnya')
    await nav('Lihat job sebelumnya')
    await nav('Lihat job pengganti')
    await p.locator('.item').last().click()
    await visible('Banyu · Cadangan')
    await p.getByLabel('Jalur permintaan').selectOption('timeout')
    await click('Kirim · Rp500')
    await visible('Perlu diperiksa')
    const timeoutId = p.url().split('/').at(-1)
    const { execFileSync } = await import('node:child_process')
    const args = ['compose', 'exec', '-T', 'worker', '/app', 'confirm-failed', timeoutId]
    if (process.env.COMPOSE_PROJECT_NAME) args.splice(1, 0, '-p', process.env.COMPOSE_PROJECT_NAME)
    if (process.platform === 'win32')
      execFileSync('wsl.exe', ['-d', 'Uptrail', '--', 'docker', ...args], { stdio: 'pipe' })
    else execFileSync('docker', args, { stdio: 'pipe' })
    await btn('Jalankan ulang · Rp500').waitFor()
    await nav('Saldo')
    await p.locator('a.item[href^="#ai/"]').first().click()
    await visible('Aruna · Simulasi')
    await nav('Saldo')
    await p.locator('.last').waitFor()
  } else {
    assert.equal(cfg.ai, 'coding')
    for (const model of cfg.models) await p.getByLabel('Model AI').selectOption(model.id)
    for (const name of ['Go', 'Docker', 'SQL']) await click(name)
    await p.getByLabel('Jalur permintaan').selectOption('fallback')
    await themes('coding')
    console.log('PASS coding model selectors and sample prompts without sending')
  }
  assert.equal(await p.locator('video, a[href="#demo"]').count(), 0)
  assert.deepEqual(errors, [])
  if (cfg.ai === 'demo') {
    await p.route('**/api/state', (r) => r.abort())
    await post('payments', { amount: 7000 })
    await btn('Muat ulang').waitFor()
    await p.unroute('**/api/state')
    await click('Muat ulang')
    await visible('Rp7.000')
    await p.route('**/api/bootstrap', (r) => r.abort())
    await p.reload()
    await btn('Coba sambungkan lagi').waitFor()
    await p.unroute('**/api/bootstrap')
    await click('Coba sambungkan lagi')
    await visible('Saldo tersedia')
    console.log('PASS offline snapshot + bootstrap recovery, expected network errors only')
    await p.route('**/api/events', (route) => route.abort(), { times: 1 })
    await p.reload()
    await visible('Saldo tersedia')
    await p.waitForTimeout(700)
    const newEvent = p.waitForResponse((r) => r.url().endsWith('/api/events') && r.status() === 200)
    await post('payments', { amount: 8000 })
    await visible('Rp8.000')
    await newEvent
    await post('payments', { amount: 9000 })
    await visible('Rp9.000')
    console.log('PASS fallback polling and SSE reconnect')
  }
  console.log(JSON.stringify(issues, null, 1).slice(0, 4500))
  assert.equal(issues.length, 0)
  console.log('PASS browser navigation, dimensions, keyboard, theme and axe checks')
} finally {
  await browser.close()
}

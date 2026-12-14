import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(new URL('../web/package.json', import.meta.url))
const { chromium } = require('playwright-core')
const base = process.env.PUBLIC_URL || 'http://localhost:8787'
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--disable-gpu', '--renderer-process-limit=1', '--disk-cache-size=4194304'],
})
const page = await browser.newPage({ locale: 'id-ID', reducedMotion: 'reduce' })
page.setDefaultTimeout(15000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('401')) errors.push(m.text())
})
const button = (name) => page.getByRole('button', { name, exact: true })
const link = (name) => page.getByRole('link', { name, exact: true })
const see = (text) => page.getByText(text, { exact: true }).first().waitFor()
const choose = async (lang) => {
  await page.locator('.languages [lang=' + lang + ']').click()
  await page
    .locator('html[lang=' + lang + '] button[lang=' + lang + '][aria-pressed=true]')
    .waitFor()
}
const viewport = (width) => page.setViewportSize({ width, height: 840 })
mkdirSync('test-results', { recursive: true })
let checks = 0,
  scans = 0
async function audit(name) {
  await page.evaluate(() => document.fonts.ready)
  if (!(await page.evaluate(() => !!window.axe)))
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') })
  for (const dark of [false, true]) {
    for (const width of [320, 360, 390, 421, 540, 768, 781, 980, 981, 1360]) {
      await viewport(width)
      const bad = await page.evaluate(() => {
        const issues = []
        if (document.documentElement.scrollWidth > innerWidth) issues.push('page width')
        for (const item of document.querySelectorAll('button,a,h1,h2,p,.brand,select,li')) {
          if (item.matches('.skip')) continue
          const r = item.getBoundingClientRect()
          if (!r.width) continue
          if (
            r.left < -0.1 ||
            r.right > innerWidth + 0.1 ||
            item.scrollWidth > item.clientWidth + 1 ||
            (item.matches('button,a,select') &&
              (r.width < 43.9 ||
                r.height < 43.9 ||
                (!item.disabled && getComputedStyle(item).cursor !== 'pointer')))
          )
            issues.push([item.tagName, item.className, r.width, r.height, item.scrollWidth])
        }
        return issues
      })
      if (bad.length) errors.push({ name, dark, width, bad })
      checks++
      if (width === 320 || width === 1360) {
        const findings = await page.evaluate(async () =>
          (
            await window.axe.run(document, {
              runOnly: {
                type: 'tag',
                values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
              },
            })
          ).violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
        )
        scans++
        if (findings.length) errors.push({ name, dark, width, findings })
        if (['home-en', 'home-id', 'balance', 'recovery'].includes(name))
          await page.screenshot({
            path: 'test-results/lang-' + name + '-' + dark + '-' + width + '.png',
            fullPage: true,
          })
      }
    }
    await page.getByRole('button', { name: /theme|tema/ }).click()
    assert.equal(await page.locator('html').getAttribute('data-theme'), dark ? 'light' : 'dark')
  }
  console.log(name, checks, 'layouts,', scans, 'axe scans,', errors.length, 'issues')
}

try {
  await page.goto(base)
  assert.equal(
    (await page.context().cookies(base)).some((c) => c.name === 'uptrail_lang'),
    false,
  )
  await link('Create account').waitFor()
  assert.equal(await page.locator('html').getAttribute('lang'), 'en')
  assert.deepEqual(await page.locator('.home-features strong').allTextContents(), [
    'Sign up and sign in',
    'Top up in rupiah',
    'Deploy a Docker container',
    'Use paid AI',
  ])
  assert.equal(
    await link('Local demo guide').getAttribute('href'),
    'https://github.com/0xfrq/uptrail#jalankan-secara-lokal',
  )
  assert.equal(
    await link('View transaction evidence').getAttribute('href'),
    'https://github.com/0xfrq/uptrail/blob/main/demo/recovery/evidence.json',
  )
  await audit('home-en')
  await viewport(320)
  await button('Try the simulation').press('Enter')
  assert(await page.locator('#example-title').evaluate((e) => document.activeElement === e))
  await button('Resend result · Rp0').click()
  await see('Delivery confirmed')
  await button('Reset simulation').click()
  await see('Confirmation lost')
  assert.equal(await link('GitHub').getAttribute('href'), 'https://github.com/0xfrq/uptrail')
  await link('Test in the console').click()
  await button('Sign up').waitFor()
  assert.equal(new URL(page.url()).hash, '#ai/pemulihan')
  await link('Uptrail home').click()
  await page.context().addCookies([{ name: 'locale', value: 'id-ID', url: base }])
  await page.reload()
  await link('Buat akun').waitFor()
  assert.equal(await page.locator('.home-features li').count(), 4)
  await see('Top-up saldo rupiah')
  await audit('home-id')
  await button('Coba simulasi').click()
  await button('Kirim ulang hasil · Rp0').click()
  await see('Penerimaan dikonfirmasi')
  await button('Ulangi simulasi').click()
  await see('Konfirmasi terputus')
  await link('Uji di konsol').click()
  await button('Daftar').waitFor()
  await link('Beranda Uptrail').click()
  await choose('en')
  await page.reload()
  await link('Create account').click()
  await button('Sign up').click()
  assert(await page.locator('#email').evaluate((e) => e.validity.valueMissing))
  await audit('signup')
  const email = randomUUID().slice(0, 10) + '@example.org',
    password = randomUUID()
  await page.locator('#email').fill(email)
  await page.locator('#pw').fill(password)
  await choose('id')
  assert.equal(await page.locator('#email').inputValue(), email)
  assert.equal(await page.locator('#pw').inputValue(), password)
  await choose('en')
  await button('Sign up').click()
  await see('Available balance')
  await page.goto(base)
  await see('Available balance')
  await audit('balance')
  const cfg = await (await page.request.get(base + '/api/config')).json()
  if (cfg.payment === 'demo' && cfg.ai === 'demo') {
    await page.locator('#value').fill('2500')
    await choose('id')
    assert.equal(await page.locator('#value').inputValue(), '2500')
    await button('Buat top-up').click()
    await see('Menunggu')
    const orderURL = page.url()
    await choose('en')
    await see('Pending')
    assert.equal(page.url(), orderURL)
    await see('Rp2,500')
    await button('Simulate payment').click()
    await see('Payment verified. Your balance has been credited.')
    await link('Back to balance').click()
    await see('+Rp2,500')
    await link('Deployments').click()
    await page.locator('.choice.palette').click()
    await audit('deploy')
    await link('AI Playground').click()
    await button('Manage API keys').click()
    await button('Create API key').click()
    await button('I saved it').waitFor()
    await choose('id')
    await button('Sudah disimpan').click()
    await choose('en')
    page.once('dialog', (d) => d.accept())
    await button('Revoke').click()
    await button('Revoke').waitFor({ state: 'hidden' })
    await button('Close API keys').click()
    const draft = 'What is a cloud container?'
    await page.locator('textarea').fill(draft)
    await choose('id')
    await choose('en')
    assert.equal(await page.locator('textarea').inputValue(), draft)
    await button('Send · Rp500').click()
    await page.locator('.answer').waitFor()
    assert.match(await page.locator('.answer').innerText(), /Cloud computing/)
    await page.getByLabel('Request route').selectOption('fail')
    await button('Send · Rp500').click()
    await button('Retry · Rp500').waitFor()
    await see('Both providers are unavailable. Funds released. Retry when ready.')
    await audit('ai')
    await link('AI Recovery').click()
    await page.getByRole('button', { name: /Lost confirmation/ }).click()
    await button('Run test · Rp500').click()
    await see('Result received, confirmation lost')
    await button('Resend result · Rp0').click()
    await see('Delivery confirmed')
    await button('Compare delivery contents').click()
    await see('The contents match the AI result.')
    await audit('recovery')
    const result = await page.locator('.payload').innerText()
    assert.match(result, /The server uses UTC/)
    await choose('id')
    await see('Pengiriman terkonfirmasi')
    assert.equal(await page.locator('.payload').innerText(), result)
    await choose('en')
    await link('View charge').click()
    await see('−Rp500')
    assert.equal(await page.locator('a.item').count(), 1)
  }
  await button('Sign out').click()
  await link('Sign in').click()
  await page.locator('#email').fill(email)
  await page.locator('#pw').fill('wrong-password')
  await button('Sign in').click()
  await see('Incorrect email or password.')
  await choose('id')
  await see('Email atau kata sandi salah.')
  await choose('en')
  await page.locator('#pw').fill(password)
  await button('Sign in').click()
  await see('Available balance')
  const cookies = await page.context().cookies(base)
  assert.equal(cookies.find((c) => c.name === 'locale')?.value, 'id-ID')
  assert.equal(cookies.find((c) => c.name === 'uptrail_lang')?.value, 'en')
  assert(cookies.find((c) => c.name === 'uptrail')?.httpOnly)
  assert.deepEqual(errors, [])
  console.log(
    'PASS language defaults, persistence, session routing, forms, navigation and accessibility',
  )
} catch (error) {
  console.log('Page', page.url(), JSON.stringify(errors.slice(0, 3)))
  throw error
} finally {
  await browser.close()
}

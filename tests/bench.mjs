import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
const { chromium } = createRequire(new URL('../web/package.json', import.meta.url))('playwright-core')
const b = await chromium.launch({
  channel: 'chrome',
  args: ['--disable-gpu', '--renderer-process-limit=2', '--disk-cache-size=10485760'],
})
const base = 'http://localhost:8787'
const samples = []
try {
  for (let i = 0; i < 5; i++) {
    const p = await b.newPage({ viewport: { width: 390, height: 844 }, locale: 'id-ID' })
    const dev = await p.context().newCDPSession(p)
    await dev.send('Network.enable')
    await dev.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 60,
      downloadThroughput: 500000,
      uploadThroughput: 150000,
    })
    await p.addInitScript(() => {
      const obs = new MutationObserver(() => {
        if (
          document.querySelector('[name=email]') &&
          document.querySelector('[name=password]') &&
          document.querySelector('form button')
        ) {
          performance.mark('auth-mounted')
          obs.disconnect()
        }
      })
      obs.observe(document, { childList: true, subtree: true })
    })
    await p.goto(base + '/#daftar')
    await p.locator('[name=email]').waitFor()
    await p.evaluate(() => document.fonts.ready)
    await p.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0)
    await p.waitForTimeout(400)
    const metrics = await p.evaluate(() => {
      const resources = [
        ...performance.getEntriesByType('resource'),
        ...performance.getEntriesByType('navigation'),
      ]
      return {
        firstContentfulPaintMs: Math.round(
          performance.getEntriesByName('first-contentful-paint')[0]?.startTime || 0,
        ),
        authMs: Math.round(performance.getEntriesByName('auth-mounted')[0]?.startTime || 0),
        js: resources.filter((x) => /\.js$/.test(x.name)).reduce((v, x) => v + x.encodedBodySize, 0),
        bytes: resources.reduce((v, x) => v + x.encodedBodySize, 0),
        requests: resources.length,
      }
    })
    samples.push(metrics)
    await p.close()
  }
  const p = await b.newPage()
  const auth = await p.request.post(base + '/api/register', {
    data: { email: randomUUID() + '@example.org', password: randomUUID() },
    headers: { 'X-Uptrail': '1' },
  })
  if (!auth.ok()) throw Error('register ' + auth.status())
  await p.goto(base)
  await p.locator('a[href="#deployments"]').first().waitFor()
  let count = 0,
    bytes = 0
  p.on('response', async (r) => {
    if (r.url().includes('/api/') && !r.url().endsWith('/events')) {
      count++
      bytes += (await r.body()).length
    }
  })
  await p.waitForTimeout(18000)
  const result = {
    browser: b.version(),
    samples,
    medianFCP: samples.map((s) => s.firstContentfulPaintMs).sort((a, b) => a - b)[2],
    idle18s: { count, bytes },
  }
  console.log(result)
  mkdirSync('test-results', { recursive: true })
  writeFileSync(
    'test-results/' + (process.argv[2] || 'v2') + '-bench.json',
    JSON.stringify(result, null, 2),
  )
} finally {
  await b.close()
}

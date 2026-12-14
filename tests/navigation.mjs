import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { writeFileSync, mkdirSync } from 'node:fs'

const { chromium } = createRequire(new URL('../web/package.json', import.meta.url))('playwright-core')
const base = process.env.PUBLIC_URL || 'http://localhost:8787'
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--disable-gpu', '--renderer-process-limit=2'],
})
const measurements = []
try {
  for (const width of [390, 1440]) {
    const p = await browser.newPage({ viewport: { width, height: 844 } })
    const response = await p.request.post(base + '/api/register', {
      data: { email: randomUUID() + '@example.org', password: randomUUID() },
      headers: { 'X-Uptrail': '1' },
    })
    assert(response.ok())
    await p.goto(base)
    await p.locator('.wallet').waitFor()
    await p.evaluate(() => document.fonts.ready)
    // Let the initial wallet paint before timing a user's first possible click.
    const paintWaitMs = await p.evaluate(async () => {
      const start = performance.now()
      await new Promise(requestAnimationFrame)
      await new Promise(requestAnimationFrame)
      return Math.round(performance.now() - start)
    })
    console.log({ width, paintWaitMs })
    for (let round = 0; round < 6; round++) {
      for (const [slug, selector] of [
        ['deployments', '.templates'],
        ['ai', 'textarea'],
        ['ai/pemulihan', '.recovery'],
        ['saldo', '.wallet'],
      ]) {
        const ms = await p.evaluate(
          async ([slug, selector]) => {
            const link = document.querySelector('nav a[href="#' + slug + '"]')
            const start = performance.now()
            link.click()
            while (!document.querySelector(selector)) {
              if (performance.now() - start > 5000) throw Error('navigation timeout')
              await new Promise(requestAnimationFrame)
            }
            await new Promise(requestAnimationFrame)
            return Math.round(performance.now() - start)
          },
          [slug, selector],
        )
        measurements.push({ width, round, slug, ms, paintWaitMs })
      }
    }
    await p.close()
  }
  for (const width of [390, 1440]) {
    const values = measurements
      .filter((x) => x.width === width && x.round > 0)
      .map((x) => x.ms)
      .sort((a, b) => a - b)
    const mid = values.length / 2
    console.log({ width, warm: values.length, median: (values[mid - 1] + values[mid]) / 2, max: values.at(-1) })
  }
  mkdirSync('test-results', { recursive: true })
  writeFileSync('test-results/navigation.json', JSON.stringify(measurements, null, 2))
} finally {
  await browser.close()
}

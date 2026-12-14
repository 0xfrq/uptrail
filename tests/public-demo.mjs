import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { setTimeout as wait } from 'node:timers/promises'

const base = process.env.PUBLIC_URL || 'http://localhost:18794'
const project = process.env.COMPOSE_PROJECT_NAME
const code = process.env.AI_DEMO_CODE
assert.equal(project, 'utguard', 'Use the disposable quota test project.')
assert(code, 'Set the disposable demo code.')
const require = createRequire(new URL('../web/package.json', import.meta.url))
const { chromium } = require('playwright-core')
const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu', '--renderer-process-limit=1'] })
const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
const btn = (name) => page.getByRole('button', { name, exact: true })
const see = (text) => page.getByText(text, { exact: true }).first().waitFor()
const active = page.request
const a = await browser.newContext()
const b = await browser.newContext()
async function call(client, path, data, status = 200, headers = {}) {
  const options = { method: data === undefined ? 'GET' : 'POST', headers: { 'X-Uptrail': '1', ...headers }, data }
  const res = await client.fetch(base + path, options)
  const json = await res.json()
  assert.equal(res.status(), status, path + ' ' + (json.error?.code || ''))
  return json
}
async function addAccount(client) {
  const email = randomUUID() + '@example.org'
  await call(client, '/api/register', { email, password: randomUUID() })
  return email
}
async function fund(client) {
  const p = await call(client, '/api/payments', { amount: 5000 })
  await call(client, '/api/payments/' + p.id + '/simulate', {})
}
const jobInput = (scenario = 'normal') => ({
  scenario, model: 'trail-text', messages: [{ role: 'user', content: 'What is a container?' }],
})
const submit = (client, scenario, key = randomUUID(), status = 200) =>
  call(client, '/api/jobs', jobInput(scenario), status, { 'Idempotency-Key': key })
async function finish(client, id) {
  for (let i = 0; i < 90; i++) {
    const job = await call(client, '/api/jobs/' + id)
    if (!['queued', 'processing'].includes(job.status)) return job
    await wait(200)
  }
  throw Error('Job timed out')
}
function grant(email) {
  const cmd = ['compose', '-p', project, 'exec', '-T', 'api', '/app', 'grant-operator', email]
  if (process.platform === 'win32')
    execFileSync('wsl.exe', ['-d', 'Uptrail', '-u', 'root', '--', 'docker', ...cmd], { stdio: 'pipe' })
  else execFileSync('docker', cmd, { stdio: 'pipe' })
}

try {
  const email = await addAccount(active)
  await addAccount(a.request)
  await addAccount(b.request)
  await fund(a.request)
  await fund(b.request)
  assert.equal((await submit(a.request, 'normal', randomUUID(), 403)).error.code, 'ai_demo_locked')
  const key = await call(a.request, '/api/keys', {}, 201)
  const blocked = await call(a.request, '/v1/chat/completions', jobInput(), 403, { Authorization: 'Bearer ' + key.key })
  assert.equal(blocked.error.code, 'ai_demo_locked')
  assert.equal((await a.request.delete(base + '/api/keys/' + key.id, { headers: { 'X-Uptrail': '1' } })).status(), 200)
  assert.equal((await call(a.request, '/api/ai-access', { code: 'invalid' }, 403)).error.code, 'ai_demo_code')
  await call(a.request, '/api/ai-access', { code })
  await call(b.request, '/api/ai-access', { code })
  const first = await finish(a.request, (await submit(a.request, 'timeout')).id)
  assert.equal(first.status, 'review')
  assert.equal((await call(a.request, '/api/state')).reserved, 500)
  await call(active, '/api/operator/reviews', undefined, 404)
  await call(a.request, '/api/operator/reviews/' + first.id, { action: 'confirm_failed', note: 'not authorized' }, 404)
  grant(email)
  await page.goto(base + '/#ai/pemulihan')
  await page.getByRole('link', { name: 'Operator queue', exact: true }).click()
  await see(first.id)
  assert.equal(await page.locator('nav a[aria-current="location"]').getAttribute('href'), '#ai/pemulihan')

  mkdirSync('test-results', { recursive: true })
  for (const dark of [false, true]) {
    for (const width of [320, 390, 768, 1024, 1360]) {
      await page.setViewportSize({ width, height: 844 })
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      if (width !== 320 && width !== 1360) continue
      if (!(await page.evaluate(() => !!window.axe)))
        await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') })
      const issues = await page.evaluate(async () =>
        (await window.axe.run({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } }))
          .violations.map(({ id }) => id))
      assert.deepEqual(issues, [], 'operator accessibility at ' + width)
      await page.screenshot({ path: 'test-results/operator-' + (dark ? 'dark-' : 'light-') + width + '.png', fullPage: true })
    }
    await btn(dark ? 'Use light theme' : 'Use dark theme').click()
  }
  await page.locator('.languages [lang=id]').click()
  await see('Antrean operator')
  await page.locator('.languages [lang=en]').click()
  await btn('Confirm failure').click()
  await btn('Cancel').click()
  await btn('Confirm failure').click()
  await btn('Save decision').click()
  assert(await page.getByLabel('Review note').evaluate(field => field.validity.valueMissing))
  await page.getByLabel('Review note').fill('Provider confirms no completion.')
  await btn('Save decision').click()
  await see('Failure confirmed. Reserved balance released.')
  assert.equal((await call(a.request, '/api/state')).reserved, 0)
  await call(active, '/api/operator/reviews/' + first.id, { action: 'confirm_failed', note: 'duplicate' }, 409)

  const second = await finish(a.request, (await submit(a.request, 'timeout')).id)
  await btn('Refresh queue').click()
  await see(second.id)
  await btn('Create replacement job').click()
  await page.getByLabel('Review note').fill('Operator approved the replacement.')
  await btn('Save decision').click()
  await see('Replacement queued. The reserved balance moved to the new job.')
  const reviewed = await call(a.request, '/api/jobs/' + second.id)
  assert.equal(reviewed.status, 'replaced')
  assert.equal((await finish(a.request, reviewed.next_id)).cost, 500)
  const audit = await call(active, '/api/operator/reviews')
  assert.equal(audit.recent.length, 2)
  await page.getByRole('link', { name: 'Back to AI Recovery', exact: true }).click()
  await page.getByRole('heading', { name: 'Recovery center' }).waitFor()
  await page.getByRole('link', { name: 'Operator queue', exact: true }).click()
  await see('Operator approved the replacement.')

  const raceKeys = [randomUUID(), randomUUID()]
  const rs = await Promise.all(raceKeys.map(key => a.request.post(base + '/api/jobs', {
    headers: { 'X-Uptrail': '1', 'Idempotency-Key': key },
    data: jobInput(),
  })))
  assert.deepEqual(rs.map(r => r.status()).sort(), [200, 429])
  const winner = rs.findIndex(r => r.ok())
  assert.equal((await submit(a.request, 'normal', raceKeys[winner])).id, (await rs[winner].json()).id)
  await call(active, '/api/ai-access', { code })
  await fund(active)
  const globalRace = await Promise.all([b.request, active].map(client => client.post(base + '/api/jobs', {
    headers: { 'X-Uptrail': '1', 'Idempotency-Key': randomUUID() }, data: jobInput(),
  })))
  assert.deepEqual(globalRace.map(r => r.status()).sort(), [200, 429])
  for (const [i, res] of globalRace.entries()) if (res.ok()) await finish([b.request, active][i], (await res.json()).id)
  assert.equal((await call(a.request, '/api/state')).ai_access.remaining, 0)
  assert.deepEqual(errors, [])
  console.log('PASS public quota and concurrent limits, API parity, idempotency, operator auth, bilingual review UI and audit')
} finally {
  await browser.close()
}

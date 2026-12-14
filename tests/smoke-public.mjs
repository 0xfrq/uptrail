import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { setTimeout as wait } from 'node:timers/promises'

const base = new URL(process.env.PUBLIC_URL || 'https://localhost').origin
assert.equal(new URL(base).protocol, 'https:')
assert(process.env.PUBLIC_URL && process.env.AI_DEMO_CODE, 'Set the public HTTPS origin and private demo code.')
const require = createRequire(new URL('../web/package.json', import.meta.url))
const { request } = require('playwright-core')
const client = await request.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base, 'X-Uptrail': '1' } })
const call = async (path, data, status = 200, headers = {}) => {
  const res = await client.fetch(path, { method: data === undefined ? 'GET' : 'POST', data, headers })
  assert.equal(res.status(), status, path)
  return res.json()
}
async function poll(check) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = await check()
    if (result) return result
    await wait(500)
  }
  throw Error('Public smoke check timed out')
}

let site
let keyID
try {
  const home = await client.get('/')
  assert(home.ok())
  assert.match(await home.text(), /<html lang="en">/)
  const cfg = await call('/api/config')
  assert.equal(cfg.payment, 'demo')
  assert.equal(cfg.ai, 'coding')
  await call('/api/register', { email: randomUUID() + '@example.org', password: randomUUID() })
  assert((await client.storageState()).cookies.find(c => c.name === 'uptrail')?.secure)
  const payment = await call('/api/payments', { amount: 1000 })
  assert.equal(payment.status, 'pending')
  await call('/api/payments/' + payment.id + '/simulate', {})
  await call('/api/payments/' + payment.id + '/simulate', {})
  const paid = await call('/api/state')
  assert.equal(paid.available, 1000)
  assert.equal(paid.entries.filter(e => e.payment_id === payment.id).length, 1)
  console.log('PASS public HTTPS, session and idempotent simulated QRIS')

  const data = { model: cfg.model, messages: [{ role: 'user', content: 'Write a one-line Go function named Double returning its int argument times two.' }] }
  const refused = await call('/api/jobs', data, 403, { 'Idempotency-Key': randomUUID() })
  assert.equal(refused.error.code, 'ai_demo_locked')
  await call('/api/ai-access', { code: process.env.AI_DEMO_CODE })
  const deployment = await call('/api/deployments', { name: 'demo-' + randomUUID().slice(0, 8), template: 'palette' }, 202)
  site = deployment.id
  await poll(async () => {
    const d = (await call('/api/state')).deployments.find(d => d.id === site)
    assert.notEqual(d.status, 'failed', 'Template failed its health check')
    return d.status === 'running' && d
  })
  assert.equal(await (await client.get('/sites/' + site + '/health')).text(), 'ok')
  const colors = await call('/sites/' + site + '/api/palette?color=DE4477')
  assert.equal(colors[2], '#DE4477')
  console.log('PASS public container URL, health and JSON')

  const key = await call('/api/keys', {}, 201)
  keyID = key.id
  const result = await call('/v1/chat/completions', data, 200, {
    Authorization: 'Bearer ' + key.key, 'Idempotency-Key': randomUUID(),
  })
  assert.equal(result.cost_idr, 500)
  assert.match(result.choices[0].message.content, /Double/)
  const job = await call('/api/jobs', { ...data, scenario: 'fallback', delivery: 'lost_ack' }, 200, {
    'Idempotency-Key': randomUUID(),
  })
  const pending = await poll(async () => {
    const value = await call('/api/jobs/' + job.id)
    assert(!['failed', 'review'].includes(value.status), value.category)
    return value.delivery?.status === 'unconfirmed' && value
  })
  assert.deepEqual(pending.attempts.map(a => a.status), ['failed', 'succeeded'])
  await call('/api/jobs/' + job.id + '/redeliver', { attempt: pending.delivery.attempt })
  const sent = await poll(async () => {
    const value = await call('/api/jobs/' + job.id)
    return value.delivery?.status === 'delivered' && value
  })
  assert.equal(sent.delivery.receipt, pending.delivery.receipt)
  const state = await call('/api/state')
  assert.equal(state.available, 0)
  assert.equal(state.entries.filter(e => e.job_id === job.id && e.amount === -500).length, 1)
  assert(state.ai_access.remaining <= paid.ai_access.remaining - 2)
  console.log('PASS public demo gate, live AI, failover, one debit and same resend receipt')
} finally {
  if (keyID) await client.delete('/api/keys/' + keyID)
  if (site) {
    await call('/api/deployments/' + site + '/stop', {}, 202)
    await poll(async () => (await call('/api/state')).deployments.find(d => d.id === site)?.status === 'stopped')
  }
  await client.dispose()
}

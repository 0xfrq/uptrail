import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
const base = process.env.PUBLIC_URL || 'http://localhost:8787'
const ctl = (...args) => {
  const wsl = process.platform === 'win32'
  return execFileSync(
    wsl ? 'wsl.exe' : 'docker',
    wsl ? ['-d', 'Uptrail', '--', 'docker', ...args] : args,
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim()
}
const project = process.env.COMPOSE_PROJECT_NAME
const compose = (...args) => ctl('compose', ...(project ? ['-p', project] : []), ...args)
function client() {
  let cookie = ''
  return async (path, body, status = 200, headers = {}, method = body ? 'POST' : 'GET') => {
    const r = await fetch(base + path, {
      method,
      body: body ? JSON.stringify(body) : undefined,
      headers: { 'Content-Type': 'application/json', 'X-Uptrail': '1', cookie, ...headers },
    })
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]
    const result = await r.text()
    assert.equal(r.status, status, method + ' ' + path + ' ' + result.slice(0, 300))
    return JSON.parse(result)
  }
}
const a = client(),
  b = client(),
  anon = client()
const pw = randomUUID(),
  email = randomUUID() + '@example.org'
const state = () => a('/api/state')
async function until(fn, check, max = 18000) {
  const now = Date.now()
  let value
  do {
    value = await fn()
    if (check(value)) return value
    await wait(200)
  } while (Date.now() - now < max)
  throw Error('timeout ' + JSON.stringify(value).slice(0, 600))
}
const job = (id) => a('/api/jobs/' + id)
const finish = (id) =>
  until(
    () => job(id),
    (x) => !['queued', 'processing'].includes(x.status),
  )
const body = (scenario = 'normal') => ({
  model: 'trail-text',
  messages: [{ role: 'user', content: 'Apa itu cloud?' }],
  scenario,
})
const create = (scenario, key = randomUUID(), status = 200) =>
  a('/api/jobs', body(scenario), status, { 'Idempotency-Key': key })
const deployStatus = (id, status) =>
  until(
    async () => (await state()).deployments.find((x) => x.id === id),
    (x) => x?.status === status,
  )
const ok = (msg) => console.log('PASS', msg)
const cfg = await a('/api/config')
assert.equal(cfg.payment, 'demo')
assert.equal(cfg.ai, 'demo')
assert.equal(cfg.price, 500)
await anon('/api/state', null, 401)
await a('/api/register', { email, password: pw })
await a('/api/logout', {})
await a('/api/state', null, 401)
await a('/api/login', { email, password: pw })
await b('/api/register', { email: randomUUID() + '@example.org', password: pw })
ok('register, logout, login, protected session')
const p = await a('/api/payments', { amount: 1000 })
assert.equal(p.status, 'pending')
assert.equal((await state()).balance, 0)
const sim = '/api/payments/' + p.id + '/simulate'
await b(sim, {}, 404)
await b('/api/payments/' + p.id, null, 404)
const wh = '/webhooks/sumopod',
  event = {
    event: 'payment.completed',
    data: {
      order_id: p.id,
      payment_id: p.reference,
      amount: p.amount,
      status: 'completed',
      currency: 'IDR',
    },
  }
await anon(wh, event, 401)
const secret = process.env.DEMO_WEBHOOK_TOKEN
if (secret) {
  const header = { 'X-Webhook-Token': secret }
  for (const delta of [
    { amount: 999 },
    { payment_id: 'wrong' },
    { currency: 'USD' },
    { status: 'failed' },
  ]) {
    await anon(wh, { ...event, data: { ...event.data, ...delta } }, 400, header)
  }
  assert.equal((await state()).balance, 0)
  await Promise.all([anon(wh, event, 200, header), anon(wh, event, 200, header)])
  await anon(wh, { event: 'payment.expired', data: { ...event.data, status: 'expired' } }, 200, header)
  ok('authenticated duplicate webhook, reject wrong amount/ref/currency/status, late expired ignored')
}
await Promise.all([a(sim, {}), a(sim, {}), a(sim, {})])
let s = await state()
assert.equal(s.balance, 1000)
assert.equal(s.entries.length, 1)
assert.equal(s.payments[0].status, 'completed')
ok('pending -> 3 concurrent simulation callbacks -> 1 credit, Rp1000')
const key = await a('/api/keys', {}, 201),
  auth = { Authorization: 'Bearer ' + key.key }
assert.equal((await anon('/v1/models', null, 200, auth)).data[0].id, 'trail-text')
assert(!JSON.stringify(await state()).includes(key.key))
await b('/api/keys/' + key.id, null, 404, {}, 'DELETE')
await anon('/v1/chat/completions', body(), 401)
await anon('/v1/chat/completions', { ...body(), stream: true }, 400, auth)
assert.equal((await state()).jobs.length, 0)
const sync = await anon('/v1/chat/completions', body(), 200, auth)
assert.equal(sync.provider, 'Aruna')
assert.equal(sync.cost_idr, 500)
assert(sync.choices[0].message.content.length > 0)
assert.equal((await anon('/api/jobs/' + sync.id, null, 200, auth)).status, 'succeeded')
const bearerResponse = await fetch(base + '/api/jobs', {
  method: 'POST',
  headers: { ...auth, 'Idempotency-Key': randomUUID(), 'Content-Type': 'application/json' },
  body: JSON.stringify(body('timeout')),
})
assert.equal(bearerResponse.status, 200)
const toConfirm = await finish((await bearerResponse.json()).id)
assert.equal(toConfirm.status, 'review')
compose('exec', '-T', 'worker', '/app', 'confirm-failed', toConfirm.id)
assert.equal((await job(toConfirm.id)).status, 'failed')
assert.equal((await state()).available, 500)
ok('Bearer asynchronous job, operator-confirmed failure releases funds')
await a('/api/keys/' + key.id, null, 200, {}, 'DELETE')
await anon('/v1/models', null, 401, auth)
ok('key once, revoke, invalid auth/input, /v1/models + /v1/chat/completions Rp500')
const raceKey = randomUUID()
const same = await Promise.all([create('fallback', raceKey), create('fallback', raceKey)])
assert.equal(same[0].id, same[1].id)
await create('fail', raceKey, 409)
s = await state()
assert.equal(s.available, 0)
assert.equal(s.reserved, 500)
await b('/api/jobs/' + same[0].id, null, 404)
await b('/api/jobs/' + same[0].id + '/retry', {}, 404)
let j = await finish(same[0].id)
assert.deepEqual(
  j.attempts.map((x) => x.status),
  ['failed', 'succeeded'],
)
assert.equal(j.provider, 'Banyu')
assert.equal(j.cost, 500)
assert.equal((await state()).entries.filter((x) => x.job_id === j.id).length, 1)
assert.equal((await create('fallback', raceKey)).id, j.id)
await create('normal', randomUUID(), 402)
ok('idempotency race, 409 on change, fallback Aruna -> Banyu, one debit, low balance')
const top = async (amount) => {
  const p = await a('/api/payments', { amount })
  await a('/api/payments/' + p.id + '/simulate', {})
}
await top(2500)
const failed = await finish((await create('fail')).id)
assert.equal(failed.status, 'failed')
assert.equal(failed.attempts.length, 2)
assert.equal((await state()).available, 2500)
const next = await a('/api/jobs/' + failed.id + '/retry', {})
assert.equal((await finish(next.id)).status, 'succeeded')
assert.equal((await job(failed.id)).next_id, next.id)
ok('both failed -> released -> explicit retry linked')
const timeout = await finish((await create('timeout')).id)
assert.equal(timeout.status, 'review')
assert.equal(timeout.attempts.length, 1)
assert.equal((await state()).reserved, 500)
await a('/api/jobs/' + timeout.id + '/retry', {}, 409)
const replacement = compose('exec', '-T', 'worker', '/app', 'retry', timeout.id)
assert.equal((await finish(replacement)).status, 'succeeded')
assert.equal((await job(timeout.id)).status, 'replaced')
assert.equal((await state()).reserved, 0)
ok('ambiguous result, hold, operator-only rerun')
async function stopAndQueue() {
  compose('stop', 'worker')
  try {
    const q = await create('normal')
    assert.equal(q.status, 'queued')
    return q.id
  } finally {
    compose('start', 'worker')
  }
}
const queued = await stopAndQueue()
assert.equal((await finish(queued)).status, 'succeeded')
// Resolve Compose before starting the 1.9 s demo request, especially on WSL.
const worker = compose('ps', '-q', 'worker')
assert.match(worker, /^[a-f0-9]{12,64}$/)
const interrupted = await create('fallback')
await until(
  () => job(interrupted.id),
  (x) => x.status === 'processing',
)
try {
  ctl('kill', '-s', 'SIGKILL', worker)
} finally {
  compose('start', 'worker')
}
const reviewed = await finish(interrupted.id)
assert.equal(reviewed.status, 'review')
assert.equal(
  (await finish(compose('exec', '-T', 'worker', '/app', 'retry', interrupted.id))).status,
  'succeeded',
)
ok('worker restart with queued job + kill during processing -> review -> replacement')
s = await state()
assert.equal(s.available, 500)
const caller = async () => {
  try {
    const x = await create('normal')
    return x.id
  } catch (e) {
    if (e.actual === 402) return '402'
    throw e
  }
}
const results = await Promise.all([caller(), caller()])
assert.equal(results.filter((x) => x === '402').length, 1)
await finish(results.find((x) => x !== '402'))
s = await state()
assert.equal(s.balance, 0)
assert.equal(s.reserved, 0)
assert.equal(
  s.entries.reduce((a, x) => a + x.amount, 0),
  0,
)
assert.equal(new Set(s.entries.map((x) => x.job_id || x.payment_id)).size, s.entries.length)
ok('two different concurrent requests racing for last Rp500, one 402, journal balanced')
await a('/api/deployments', { name: 'test', image: 'other' }, 400)
const dep = await a('/api/deployments', { name: 'test' }, 202)
const url = '/api/deployments/' + dep.id
const stages = new Set()
await b(url + '/stop', {}, 404)
const ready = await until(
  async () => {
    const x = (await state()).deployments.find((x) => x.id === dep.id)
    stages.add(x.status)
    return x
  },
  (x) => x.status === 'running',
)
console.log('Observed deployment', [...stages].join(' -> '))
assert.match(ready.health, /200/)
const site = base + '/sites/' + dep.id + '/'
assert.match(await (await fetch(site)).text(), /Your container is running/)
assert.equal(await (await fetch(site + 'health')).text(), 'ok')
const inspected = JSON.parse(ctl('inspect', 'ut-site-' + dep.id))[0]
assert.equal(inspected.HostConfig.Privileged, false)
assert.equal(inspected.HostConfig.Memory, 33554432)
assert.equal(inspected.Mounts.length, 0)
assert.equal(inspected.HostConfig.ReadonlyRootfs, true)
await a(url + '/restart', {}, 202)
await deployStatus(dep.id, 'running')
assert.notEqual(JSON.parse(ctl('inspect', 'ut-site-' + dep.id))[0].Id, inspected.Id)
await a(url + '/stop', {}, 202)
await deployStatus(dep.id, 'stopped')
assert.equal((await fetch(site)).status, 404)
const broken = await a('/api/deployments', { name: 'broken', fail: true }, 202)
assert.match((await deployStatus(broken.id, 'failed')).health, /503/)
assert.equal((await b('/api/state')).entries.length, 0)
ok('Docker real health/URL, limits, restart, stop, 503 failure, cross-account isolation')
console.log('PASS all API scenarios · ' + s.entries.length + ' journal rows · final Rp0')

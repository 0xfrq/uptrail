import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const base = process.env.PUBLIC_URL || 'http://localhost:8787'
const cfg = await (await fetch(base + '/api/config')).json()
assert.equal(cfg.ai, 'demo')
assert.equal(cfg.payment, 'demo')
async function client() {
  let cookie
  const req = async (path, body, expect = [200], headers = {}) => {
    const res = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Uptrail': '1', cookie: cookie || '', ...headers },
      body: body && JSON.stringify(body),
    })
    if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0]
    const data = await res.json()
    assert(expect.includes(res.status), path + ' HTTP ' + res.status + ' ' + (data.error?.message || ''))
    return data
  }
  await req('/api/register', { email: randomUUID() + '@example.org', password: randomUUID() })
  return req
}
const user = await client(),
  other = await client()
const top = await user('/api/payments', { amount: 2000 })
await user('/api/payments/' + top.id + '/simulate', {})
const auth = { Authorization: 'Bearer ' + (await user('/api/keys', {}, [201])).key }
const key = () => ({ ...auth, 'Idempotency-Key': randomUUID() })
const input = (delivery, scenario = 'fallback') => ({
  model: 'trail-text',
  messages: [{ role: 'user', content: 'Tulis cron untuk 09.00 WIB di server UTC.' }],
  scenario,
  delivery,
})
const state = () => user('/api/state')
const waitFor = async (path, expected) => {
  for (let n = 0; n < 140; n++) {
    const data = await user(path, undefined, [200], auth)
    if ((data.delivery?.status || data.status) === expected) return data
    await delay(160)
  }
  throw Error(path + ' timeout ' + expected)
}
await user('/api/jobs', input('https://example.org'), [400], key())
await user('/v1/chat/completions', input('inbox'), [400], key())
for (const mode of ['offline_once', 'lost_ack']) {
  const headers = key()
  const create = () => user('/api/jobs', input(mode), [200], headers)
  const { id } = await create()
  const path = '/api/jobs/' + id
  assert.equal((await create()).id, id)
  await user('/api/jobs', input('inbox'), [409], headers)
  const before = await waitFor(path, mode === 'offline_once' ? 'blocked' : 'unconfirmed')
  assert.equal(before.status, 'succeeded')
  assert.equal(before.delivery.attempt, 1)
  assert.equal(before.delivery.attempts[0].http_status, mode === 'offline_once' ? 503 : null)
  assert.equal(before.attempts.length, 2)
  assert.equal(before.delivery.debit.amount, -500)
  assert.equal(before.provider, 'Banyu')
  const s = await state()
  assert.equal(s.recovery.attention, 1)
  assert(!JSON.stringify(s).includes('"secret"'))
  assert.equal((await other('/api/state')).recovery.total, 0)
  await other(path + '/receipt', undefined, [404])
  await other(path + '/redeliver', { attempt: 1 }, [404])
  await user(path + '/redeliver', { attempt: 2 }, [409])
  if (mode === 'offline_once') {
    assert.equal(before.delivery.receipt, null)
    await user(path + '/receipt', undefined, [404])
  } else {
    assert.equal(before.delivery.matches, true)
    assert.equal((await user(path + '/receipt')).id, before.delivery.receipt)
  }
  const results = await Promise.all(
    Array.from({ length: 8 }, () => user(path + '/redeliver', { attempt: 1 }, [200, 409], auth)),
  )
  assert.equal(results.filter((x) => x.id).length, 1)
  const after = await waitFor(path, 'delivered')
  const receipt = await user(path + '/receipt', undefined, [200], auth)
  assert.equal(after.delivery.attempts.length, 2)
  assert.equal(after.delivery.attempts[1].http_status, mode === 'offline_once' ? 201 : 200)
  assert.equal(after.delivery.receipt, receipt.id)
  assert.equal(after.delivery.matches, true)
  if (mode === 'lost_ack') assert.equal(receipt.id, before.delivery.receipt)
  assert.equal(receipt.result, before.result)
  assert.equal(receipt.sha256, createHash('sha256').update(before.result).digest('hex'))
  assert.equal(receipt.sha256, after.delivery.result_sha256)
  assert.deepEqual(before.attempts, after.attempts)
  assert.deepEqual(before.delivery.debit, after.delivery.debit)
  const final = await state()
  assert.equal(final.recovery.attention, 0)
  assert.equal(final.balance, s.balance)
  assert.equal(final.entries.filter((x) => x.job_id === id).length, 1)
  await user(path + '/redeliver', { attempt: 2 }, [409])
  console.log(
    'PASS',
    mode,
    id,
    '8 concurrent resends, one accepted, one receipt, identical SHA-256, 1 debit Rp500',
  )
}
const broken = await user('/api/jobs', input('inbox', 'fail'), [200], key())
assert.equal((await waitFor('/api/jobs/' + broken.id, 'failed')).delivery, null)
assert.equal((await state()).reserved, 0)
const rerun = await user('/api/jobs/' + broken.id + '/retry', {})
assert.equal((await waitFor('/api/jobs/' + rerun.id, 'delivered')).delivery.attempt, 1)
assert.equal((await state()).recovery.cost, 1500)
console.log(
  'PASS ownership, API key, invalid destination, idempotency, failure releases funds, retry preserves inbox',
)

// Opt in only on the disposable Compose stack. Never stop a live service from the smoke test.
if (process.env.COMPOSE_PROJECT_NAME === 'utrecovery' && base === 'http://localhost:18794') {
  const compose = (...args) => {
    const cmd = ['compose', '-p', 'utrecovery', ...args]
    const win = process.platform === 'win32'
    return execFileSync(
      win ? 'wsl.exe' : 'docker',
      win ? ['-d', 'Uptrail', '--', 'docker', ...cmd] : cmd,
      { stdio: 'pipe' },
    )
  }
  let path
  try {
    compose('stop', 'inbox')
    path = '/api/jobs/' + (await user('/api/jobs', input('inbox', 'normal'), [200], key())).id
    await waitFor(path, 'unconfirmed')
    assert.equal((await state()).available, 0)
    compose('stop', 'worker')
    assert.equal((await user(path + '/redeliver', { attempt: 1 })).delivery.status, 'queued')
  } finally {
    compose('start', 'inbox')
    compose('start', 'worker')
  }
  const job = await waitFor(path, 'delivered')
  assert.equal(job.delivery.attempt, 2)
  assert.equal(job.attempts.length, 1)
  assert.equal((await state()).recovery.received, 4)
  assert.equal((await state()).balance, 0)
  console.log('PASS real inbox stopped, resend at Rp0 survives worker restart, 4 receipts for 4 debits')
  const extra = await user('/api/payments', { amount: 1000 })
  await user('/api/payments/' + extra.id + '/simulate', {})
  let sending
  try {
    compose('pause', 'inbox')
    path = '/api/jobs/' + (await user('/api/jobs', input('inbox', 'normal'), [200], key())).id
    sending = await waitFor(path, 'sending')
    compose('kill', '-s', 'SIGKILL', 'worker')
  } finally {
    compose('unpause', 'inbox')
    compose('start', 'worker')
  }
  const interrupted = await waitFor(path, 'unconfirmed')
  assert.match(interrupted.delivery.attempts[0].reason, /Worker berhenti/)
  assert.equal(interrupted.status, 'succeeded')
  await user(path + '/redeliver', { attempt: 1 })
  const restored = await waitFor(path, 'delivered')
  assert.deepEqual(restored.attempts, sending.attempts)
  assert.equal(restored.delivery.debit.id, sending.delivery.debit.id)
  assert.equal((await state()).balance, 500)
  console.log('PASS SIGKILL during HTTP delivery, AI stays succeeded, manual resend restores confirmation')
}

// Explicit opt-in. Consumes external model quota.
import { strict as assert } from 'node:assert'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
const base = 'http://localhost:8787'
let cookie = ''
async function call(path, body, headers = {}, method = body ? 'POST' : 'GET') {
  const r = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Uptrail': '1', cookie, ...headers },
    body: body && JSON.stringify(body),
  })
  if (r.headers.has('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]
  const data = await r.json()
  if (!r.ok) throw Error(path + ' ' + r.status + ' ' + data.error?.message)
  return data
}
const cfg = await call('/api/config')
assert.equal(cfg.ai, 'coding')
assert.equal(cfg.payment, 'demo')
await call('/api/register', { email: randomUUID() + '@example.org', password: randomUUID() })
const p = await call('/api/payments', { amount: 10000 })
await call('/api/payments/' + p.id + '/simulate', {})
const key = await call('/api/keys', {})
const headers = { Authorization: 'Bearer ' + key.key }
const { data } = await call('/v1/models', null, headers)
const sync = process.argv.includes('--sync')
const models = process.argv.slice(2).filter((a) => a !== '--sync')
assert(models.length > 0, 'Specify model IDs to test')
try {
  for (const model of models) {
    const found = data.find((m) => m.id === model)
    assert(found)
    assert.equal(found.mode, cfg.ai)
    const messages = [
      {
        role: 'user',
        content: 'Tulis satu baris fungsi Go bernama Tambah yang menjumlahkan dua int. Hanya kodenya.',
      },
    ]
    const idem = { ...headers, 'Idempotency-Key': randomUUID() }
    const input = { model, messages }
    const t = Date.now()
    const result = sync ? await call('/v1/chat/completions', input, idem) : null
    let j = result
      ? await call('/api/jobs/' + result.id, null, headers)
      : await call('/api/jobs', input, idem)
    while (['queued', 'processing'].includes(j.status) && Date.now() - t < 52000) {
      await delay(500)
      j = await call('/api/jobs/' + j.id, null, headers)
    }
    console.log(
      j.id,
      model,
      j.provider,
      j.status,
      j.category,
      j.cost,
      Date.now() - t + 'ms',
      j.result.slice(0, 120),
    )
    if (j.status !== 'succeeded') {
      process.exitCode = 1
      continue
    }
    if (model !== 'trail-text') assert.equal(j.provider, found.name)
    assert.equal(j.mode, cfg.ai)
    if (result) assert.equal(result.choices[0].message.content, j.result)
    const same = await call('/v1/chat/completions', input, idem)
    assert.equal(same.id, j.id)
    assert.equal(same.mode, cfg.ai)
    assert.equal(same.choices[0].message.content, j.result)
    const d = await call('/api/state')
    assert.equal(d.entries.filter((e) => e.job_id === j.id && e.amount === -500).length, 1)
  }
} finally {
  await call('/api/keys/' + key.id, null, {}, 'DELETE')
}

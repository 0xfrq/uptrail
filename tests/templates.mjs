import { strict as assert } from 'node:assert'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
const origin = process.env.PUBLIC_URL || 'http://localhost:8787'
let cookie = ''
async function call(path, body, status = 200) {
  const res = await fetch(origin + '/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { cookie, 'X-Uptrail': '1', 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  })
  if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0]
  assert.equal(res.status, status, path)
  return res.json()
}
await call('register', { email: randomUUID() + '@example.org', password: randomUUID() })
await call('deployments', { name: 'invalid', template: 'arbitrary' }, 400)
async function until(id, status) {
  for (let i = 0; i < 75; i++) {
    const d = (await call('state')).deployments.find((x) => x.id === id)
    if (d.status === status) return d
    if (d.status === 'failed') throw Error(d.reason)
    await wait(250)
  }
  throw Error('timeout')
}
for (const template of ['clock', 'palette', 'web']) {
  const { id } = await call('deployments', { name: 'demo-' + template, template }, 202)
  const url = origin + '/sites/' + id + '/'
  const ready = await until(id, 'running')
  assert.equal(ready.template, template)
  try {
    assert.equal(await (await fetch(url + 'health')).text(), 'ok')
    assert.equal((await fetch(url + 'api/unknown')).status, 404)
    if (template === 'clock') {
      const t = await (await fetch(url + 'api/time')).json()
      assert.equal(new Date(t.WIT).getTime(), new Date(t.UTC).getTime())
      assert.match(t.WIB, /\+07:00$/)
      assert.match(t.WITA, /\+08:00$/)
      assert.match(t.WIT, /\+09:00$/)
      console.log('PASS clock', t.WIB, t.WITA, t.WIT)
    }
    if (template === 'palette') {
      const colors = await (await fetch(url + 'api/palette?color=%23DE4477')).json()
      assert.equal(colors[2], '#DE4477')
      assert.equal((await fetch(url + 'api/palette?color=invalid')).status, 400)
      console.log('PASS palette', colors)
    }
    if (template === 'web') assert.match(await (await fetch(url)).text(), /Container kamu aktif/)
    await call('deployments/' + id + '/restart', {}, 202)
    await until(id, 'running')
    assert.equal((await fetch(url)).status, 200)
  } finally {
    await call('deployments/' + id + '/stop', {}, 202)
    await until(id, 'stopped')
  }
  console.log('PASS', template, 'health, restart and stop')
}

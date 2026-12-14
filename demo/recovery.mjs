import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync, readFileSync, unlinkSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas'
import { music } from './music.mjs'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const folder = 'recovery/'
mkdirSync(folder, { recursive: true })
mkdirSync('work', { recursive: true })
const base = process.env.PUBLIC_URL || 'http://localhost:8787'
async function capture() {
  const { chromium } = createRequire(new URL('../web/package.json', import.meta.url))('playwright-core')
  const cfg = await (await fetch(base + '/api/config')).json()
  assert.equal(cfg.payment, 'demo')
  assert(['coding', 'demo'].includes(cfg.ai))
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--disable-gpu', '--renderer-process-limit=1', '--disk-cache-size=4194304'],
  })
  const p = await browser.newPage({
    viewport: { width: 1360, height: 1120 },
    locale: 'id-ID',
    reducedMotion: 'reduce',
  })
  const read = async () => (await p.request.get(base + '/api/state')).json()
  const hit = (name) => p.getByRole('button', { name, exact: true }).click()
  const areas = {}
  const record = async (name, targets) => {
    await p.mouse.move(3, 3)
    await p.evaluate(() => document.fonts.ready)
    const main = await p.locator('#content').boundingBox()
    const top = Math.floor(main.y)
    const bottom = Math.ceil(
      (await p.locator('main > :last-child').boundingBox()).height +
        (await p.locator('main > :last-child').boundingBox()).y,
    )
    const clip = {
      x: Math.floor(main.x) - 22,
      y: top,
      width: Math.ceil(main.width) + 44,
      height: Math.min(1120 - top, bottom - top + 16),
    }
    await p.screenshot({ path: folder + name + '.png', clip })
    for (const [label, selector] of Object.entries(targets)) {
      const rect = await p.locator(selector).boundingBox()
      areas[label] = [rect.x - clip.x, rect.y - clip.y, rect.width, rect.height]
    }
  }
  try {
    p.setDefaultTimeout(56000)
    await p.goto(base)
    await p.getByRole('button', { name: 'ID · Bahasa Indonesia' }).click()
    await p.getByRole('link', { name: 'Buat akun', exact: true }).click()
    await p.locator('#email').fill(randomUUID().slice(0, 8) + '@example.org')
    await p.locator('#pw').fill(randomUUID())
    await p.locator('#pw').press('Enter')
    await p.getByRole('link', { name: 'Pemulihan AI', exact: true }).click()
    await p.getByRole('link', { name: /Isi saldo untuk uji/ }).click()
    await p.locator('#value').fill('1000')
    await hit('Buat top-up')
    await hit('Simulasikan pembayaran')
    await p.getByRole('link', { name: 'Uji pemulihan hasil AI' }).click()
    await p.getByRole('button', { name: /Konfirmasi terputus/ }).click()
    await record('start', { choose: '.choice[aria-pressed="true"]' })
    await hit('Jalankan uji · Rp500')
    await p.getByText('Hasil masuk, konfirmasi terputus', { exact: true }).waitFor()
    const before = (await read()).jobs[0]
    assert.equal(before.delivery.status, 'unconfirmed')
    assert(before.delivery.receipt)
    await record('lost', {
      failover: '.route li:nth-child(2)',
      lost: '.resolution',
      resend: '.resolution button',
    })
    await p.reload()
    await hit('Kirim ulang hasil · Rp0')
    await p.getByText('Pengiriman terkonfirmasi', { exact: true }).waitFor()
    await record('sent', { send: '.route li:last-child' })
    await hit('Bandingkan isi kiriman')
    await p.getByText('Isi identik dengan hasil AI.', { exact: true }).waitFor()
    await record('match', { proof: '.proof .notice' })
    const download = p.waitForEvent('download')
    await hit('Unduh bukti JSON')
    const report = JSON.parse(readFileSync(await (await download).path(), 'utf8'))
    assert.equal(report.mode, cfg.ai)
    const final = await read()
    assert.deepEqual(report.attempts, before.attempts)
    assert.equal(report.delivery.receipt, before.delivery.receipt)
    assert.deepEqual(report.delivery.debit, before.delivery.debit)
    assert.equal(report.delivery.attempts[1].http_status, 200)
    assert.equal(final.entries.filter((x) => x.job_id === before.id).length, 1)
    assert.equal(final.balance, 500)
    await p.getByRole('link', { name: 'Lihat debit' }).click()
    await p.getByText('−Rp500', { exact: true }).waitFor()
    await record('ledger', { bill: 'a.item' })
    writeFileSync(folder + 'areas.json', JSON.stringify(areas, null, 2))
    writeFileSync(folder + 'evidence.json', JSON.stringify(report, null, 2))
    console.log(
      'PASS',
      cfg.ai,
      before.id,
      before.provider,
      'one debit 500, receipt unchanged, signed-in UI',
    )
  } finally {
    await browser.close()
  }
}
if (process.argv.includes('--capture')) await capture()
if (!process.argv.includes('--render')) process.exit(0)

const report = JSON.parse(readFileSync(folder + 'evidence.json', 'utf8'))
const areas = JSON.parse(readFileSync(folder + 'areas.json', 'utf8'))
const screen = {}
for (const file of ['start', 'lost', 'sent', 'match', 'ledger'])
  screen[file] = await loadImage(folder + file + '.png')
const provider = report.provider
const frames = [
  [
    'start',
    'choose',
    'Satu tugas.\nDua gangguan.',
    'Buat jadwal pukul 09.00 WIB. Apa yang terjadi jika jalur AI dan konfirmasi pengiriman terputus?',
  ],
  [
    'lost',
    'failover',
    'Model utama\ngagal.',
    'Simulasi 503 terjadi sebelum pemrosesan. ' + provider + ' menyelesaikan tugas yang sama.',
  ],
  [
    'lost',
    'resend',
    'Konfirmasi\nterputus.',
    'Hasil sudah tersimpan di kotak masuk. Setelah memuat ulang halaman, kami kirim lagi dengan ID yang sama.',
  ],
  [
    'sent',
    'send',
    'Satu hasil\ndi kotak masuk.',
    'Penerima mengenali ID job. Ia mengembalikan tanda terima semula tanpa membuat salinan kedua.',
  ],
  [
    'match',
    'proof',
    'Isinya sama.',
    'Uptrail membaca salinan di kotak masuk lalu mencocokkan teks dan SHA-256 dengan hasil AI.',
  ],
  [
    'ledger',
    'bill',
    'Satu debit.\nRp500.',
    'Dua percobaan AI dan dua pengiriman. Jurnal mencatat satu debit untuk jawaban yang berhasil.',
  ],
]
for (const [name, weight] of [
  ['Strong', 800],
  ['Body', 500],
])
  GlobalFonts.registerFromPath(
    'node_modules/@fontsource/manrope/files/manrope-latin-' + weight + '-normal.woff2',
    name,
  )
const w = 1600,
  h = 900,
  fps = 20,
  seconds = 5
const canvas = createCanvas(w, h),
  c = canvas.getContext('2d')
const mint = '#8dedc4',
  paper = '#f5f6f1'
function label(text, x, y, size, color = paper, font = 'Strong') {
  c.fillStyle = color
  c.font = size + 'px ' + font
  c.fillText(text, x, y)
}
function paint(i, t) {
  const [file, key, headline, caption] = frames[i]
  c.fillStyle = '#0a302f'
  c.fillRect(0, 0, w, h)
  label('Uptrail', 54, 85, 36, mint)
  label('Pemulihan hasil AI', 54, 126, 22, '#c0d8d3', 'Body')
  const lines = headline.split('\n')
  lines.forEach((line, n) => label(line, 54, 315 + 57 * n, 47))
  c.font = '25px Body'
  let row = 0,
    part = ''
  for (const word of caption.split(' ')) {
    if (c.measureText(part + ' ' + word).width > 372) {
      label(part, 54, 445 + row++ * 37, 25, '#e0f2ed', 'Body')
      part = ''
    }
    part = part ? part + ' ' + word : word
  }
  label(part, 54, 445 + row * 37, 25, '#e0f2ed', 'Body')
  label(report.mode === 'demo' ? 'AI simulasi' : 'AI eksternal', 54, 766, 22, mint)
  label('Saldo uji  /  ' + (i + 1) + ' dari ' + frames.length, 54, 800, 21, '#c0d8d3', 'Body')
  const image = screen[file],
    zoom = Math.min(1060 / image.width, 796 / image.height)
  const X = 1010 - (image.width * zoom) / 2,
    Y = 450 - (image.height * zoom) / 2
  c.save()
  c.translate(X, Y)
  c.scale(zoom, zoom)
  c.beginPath()
  c.roundRect(0, 0, image.width, image.height, 18)
  c.clip()
  c.drawImage(image, 0, 0)
  const [x, y, a, b] = areas[key]
  const alpha = Math.min(1, t * 3, (seconds - t) * 4)
  c.globalAlpha = alpha
  c.strokeStyle = '#af5a09'
  c.lineWidth = 3
  c.beginPath()
  const inset = key === 'failover' || key === 'send' ? 20 : 0
  c.roundRect(x - 7, y - 7, a + 14, b + 14 - inset, 12)
  c.stroke()
  c.restore()
  c.fillStyle = mint
  c.fillRect(0, h - 6, (w * (i + t / seconds)) / frames.length, 6)
}
const soundtrack = 'work/recovery.pcm'
music(soundtrack, [4.95, 14.95, 19.95, 24.95])
const ff = spawn(
  'ffmpeg',
  [
    '-loglevel',
    'error',
    '-y',
    '-f',
    'rawvideo',
    '-pixel_format',
    'rgba',
    '-video_size',
    w + 'x' + h,
    '-framerate',
    String(fps),
    '-i',
    'pipe:0',
    '-f',
    's16le',
    '-ar',
    '44100',
    '-ac',
    '1',
    '-i',
    soundtrack,
    '-filter_threads',
    '1',
    '-pix_fmt',
    'yuv420p',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-threads',
    '2',
    '-crf',
    '18',
    '-c:a',
    'aac',
    '-af',
    'afade=t=out:st=28:d=2',
    '-t',
    '30',
    '-movflags',
    '+faststart',
    '-metadata',
    'title=Uptrail | Pemulihan hasil AI',
    'recovery.mp4',
  ],
  { windowsHide: true, stdio: ['pipe', 'ignore', 'inherit'] },
)
const closed = once(ff, 'close')
for (let i = 0; i < frames.length; i++) {
  for (let n = 0; n < seconds * fps; n++) {
    paint(i, n / fps)
    if (!ff.stdin.write(canvas.data())) await once(ff.stdin, 'drain')
  }
}
ff.stdin.end()
assert.equal((await closed)[0], 0)
unlinkSync(soundtrack)
console.log('Rendered recovery.mp4')

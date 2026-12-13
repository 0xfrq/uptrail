import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { music } from './music.mjs'
import { stack } from './stack.mjs'
process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const preview = process.argv.includes('--preview')
const W = 1920,
  H = 1080,
  fps = 24
const canvas = createCanvas(W, H),
  c = canvas.getContext('2d')
for (const [name, n] of [
  ['Strong', 800],
  ['Body', 500],
  ['Bold', 700],
])
  GlobalFonts.registerFromPath(
    'node_modules/@fontsource/manrope/files/manrope-latin-' + n + '-normal.woff2',
    name,
  )
const points = JSON.parse(readFileSync('shots/points.json', 'utf8'))
const mint = '#86f3c5',
  paper = '#f4fcfa',
  muted = '#b0c9c8',
  ink = '#082129',
  yellow = '#ffd18b'
const clamp = (x) => Math.max(0, Math.min(1, x)),
  smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x)),
  ease = (x) => 1 - (1 - clamp(x)) ** 4
function rect(x, y, w, h, r, col) {
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fillStyle = col
  c.fill()
}
function circle(x, y, r, col) {
  c.fillStyle = col
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  c.fill()
}
function stroke(col, w = 1) {
  c.strokeStyle = col
  c.lineWidth = w
  c.stroke()
}
function txt(s, x, y, size, col = paper, font = 'Body', max = 1800) {
  c.font = size + 'px ' + font
  c.fillStyle = col
  c.textAlign = 'left'
  c.textBaseline = 'alphabetic'
  const wd = c.measureText(s).width
  if (wd > max) c.font = (size * max) / wd + 'px ' + font
  c.fillText(s, x, y)
}
function logo(x, y, s) {
  c.save()
  c.translate(x, y)
  c.scale(s, s)
  for (const [col, coords] of [
    [
      mint,
      [
        [0, 30],
        [17, 0],
        [25, 12],
        [20, 21],
        [17, 16],
        [9, 30],
      ],
    ],
    [
      paper,
      [
        [14, 30],
        [26, 10],
        [36, 30],
        [28, 30],
        [26, 25],
        [23, 30],
      ],
    ],
  ]) {
    c.fillStyle = col
    c.beginPath()
    for (const p of coords) c.lineTo(...p)
    c.closePath()
    c.fill()
  }
  c.restore()
}
function backdrop(t) {
  const g = c.createRadialGradient(1420, 410, 20, 1250, 490, 1450)
  g.addColorStop(0, '#174d50')
  g.addColorStop(0.63, '#0b2d34')
  g.addColorStop(1, '#071e26')
  c.fillStyle = g
  c.fillRect(0, 0, W, H)
  for (let i = 0; i < 17; i++) {
    c.beginPath()
    for (let x = -20; x < 1980; x += 32)
      c.lineTo(
        x,
        880 + i * 23 + 79 * Math.sin(x / 233 + t * 0.42 + i * 0.09) + 137 * Math.cos(x / 534 - t * 0.18),
      )
    stroke('#6edfc01a', 1.7)
  }
  for (let i = 0; i < 38; i++) {
    let x = (317 * i + 104) % 1940,
      y = ((503 * i + 83) % 1050) + 10 * Math.sin(i + t)
    circle(x, y, 1.9 + Math.sin(i + t), i % 9 === 0 ? '#ffdf97aa' : '#8af0c14d')
  }
}
function shell(t, name, n) {
  logo(87, 59, 1.15)
  txt('Uptrail', 143, 94, 42, paper, 'Strong')
  txt('/   ' + name, 348, 92, 28, muted, 'Bold')
  txt(String(n).padStart(2, '0') + '   /   07', 1685, 92, 26, mint, 'Bold')
  rect(86, 1011, 1748, 5, 2, '#ffffff22')
  rect(86, 1011, Math.max(4, (1748 * t) / 90), 5, 2, mint)
  circle(86 + (1748 * t) / 90, 1013, 6, mint)
}
function label(s, x, y, accent = mint) {
  c.font = '23px Bold'
  rect(x, y, c.measureText(s).width + 58, 50, 25, accent + '1c')
  circle(x + 23, y + 25, 5, accent)
  txt(s, x + 40, y + 33, 23, accent, 'Bold')
}
const scenes = [
  // time, shot, crop [centre x,y,width], title, summary, eyebrow, target, cursor
  [0, 'intro'],
  [
    6,
    'register',
    [680, 420, 1340],
    'Buat akun',
    'Satu sesi untuk saldo,\ncontainer, dan AI.',
    'KONSOL LOKAL',
    null,
    false,
  ],
  [
    8,
    'signup',
    [299, 412, 680],
    'Masuk ke\nkonsol',
    'Email dan kata sandi\nmembuka ruang kerja.',
    'AKUN',
    null,
    true,
  ],
  [
    10.5,
    'wallet',
    [1053, 275, 620],
    'Isi saldo\nRp50.000',
    'Pilih nominal dan buat\norder QRIS simulasi.',
    'TOP-UP',
    points.walletBox,
    true,
  ],
  [
    14,
    'pending',
    [805, 437, 1020],
    'Menunggu\npembayaran',
    'Setiap order punya ID.\nSaldo belum bertambah.',
    'QRIS SIMULASI',
    null,
    true,
  ],
  [
    17.5,
    'paid',
    [805, 385, 832],
    'Pembayaran\nterverifikasi',
    'Webhook yang valid\nmencatat satu kredit.',
    'TRANSAKSI ATOMIK',
    null,
    true,
  ],
  [
    20,
    'credit',
    [558, 274, 687],
    'Rp50.000',
    'Saldo siap digunakan.\nCadangan masih nol.',
    'SALDO TERSEDIA',
    points.creditBox,
    false,
  ],
  [
    23,
    'templates',
    [507, 315, 496],
    'Pilih satu\ntemplate',
    'Web mini, generator warna,\natau API waktu Indonesia.',
    'DOCKER',
    points.templatesBox,
    true,
  ],
  [
    26.5,
    'selected',
    [507, 559, 568],
    'Studio Palet',
    'Satu container dibatasi\n0,2 CPU dan 32 MiB RAM.',
    'DEPLOYMENT',
    null,
    true,
  ],
  [
    29.5,
    'deployed',
    [1030, 296, 762],
    'Sudah\nberjalan',
    'URL dibuka setelah\n/health menjawab HTTP 200.',
    'HEALTH CHECK',
    points.deployedBox,
    true,
  ],
  [
    33,
    'studio',
    [680, 422, 1130],
    'Aplikasi\naktif',
    'Ubah satu kode warna\nuntuk membuat palet.',
    'CONTAINER GO',
    null,
    true,
  ],
  [
    36.5,
    'orange',
    [680, 422, 1115],
    'Lima warna\nbaru',
    'Hasil juga tersedia di\nendpoint /api/palette.',
    'HEX  /  JSON',
    null,
    false,
  ],
  [
    40,
    'ai',
    [680, 385, 1360],
    'Asisten\ncoding',
    'Pakai sesi di Playground\natau akses lewat API.',
    'OPENCODE GO',
    null,
    true,
  ],
  [
    43,
    'key',
    [803, 398, 928],
    'API key\nsekali lihat',
    'Salin saat dibuat. Nilai key\ndisamarkan di video ini.',
    'KUNCI PENGGUNA',
    points.keyBox,
    false,
  ],
  [
    46.5,
    'ask',
    [510, 545, 913],
    'GLM 5.3\nFlash',
    'Minta handler Go untuk\nendpoint kesehatan.',
    'RESPONS ASLI',
    null,
    true,
  ],
  [
    51,
    'answer',
    [1033, 457, 807],
    'Kode dari\nmodel',
    'GLM menjawab. Biaya\npelanggan Rp500.',
    'PERMINTAAN 01',
    null,
    false,
  ],
  [
    56,
    'route',
    [507, 617, 590],
    'Bagaimana\njika gagal?',
    'Kirim tugas SQL. Simulasikan\n503 sebelum request utama.',
    'UJI FAILOVER',
    points.routeBox,
    true,
  ],
  [61, 'routing'],
  [
    67,
    'fallback',
    [1033, 414, 792],
    'MiMo V2.6\nFlash',
    'Model cadangan menjawab\ndengan query PostgreSQL.',
    'RESPONS ASLI',
    null,
    false,
  ],
  [
    70.5,
    'audit',
    [1033, points.auditBox[1] + 88, 647],
    'Dua upaya,\nsatu debit',
    'GLM tidak dipanggil.\nMiMo berhasil.',
    'JOB YANG SAMA',
    points.auditBox,
    false,
  ],
  [
    74,
    'ledger',
    [806, 524, 1108],
    'Audit biaya',
    'Satu kredit Rp50.000.\nDua respons sukses\nmasing-masing Rp500.',
    'JURNAL SALDO',
    points.ledgerBox,
    true,
  ],
  [78.5, 'total'],
  [83, 'architecture'],
  [90, 'end'],
]
const chapters = [
  [0, 'Produk'],
  [6, 'Akun & saldo'],
  [23, 'Deployments'],
  [40, 'AI Playground'],
  [56, 'Failover'],
  [74, 'Riwayat saldo'],
  [83, 'Arsitektur'],
]
const clicks = scenes.flatMap((s, i) => (s[7] ? [scenes[i + 1][0] - 0.32] : []))
function cursor(x, y, progress) {
  const a = smooth((progress - 0.18) / 0.68)
  const px = x - 155 * (1 - a),
    py = y - 88 * (1 - a) - 27 * Math.sin(a * Math.PI)
  const k = clamp((progress - 0.86) * 7.5)
  if (k > 0) {
    c.save()
    c.globalAlpha *= 1 - k
    c.beginPath()
    c.arc(x, y, 14 + k * 56, 0, 2 * Math.PI)
    stroke('#0a6555', 6)
    c.restore()
  }
  c.save()
  c.translate(px, py)
  c.scale(1 - 0.12 * Math.sin(k * Math.PI), 1 - 0.12 * Math.sin(k * Math.PI))
  c.beginPath()
  for (const v of [
    [0, 0],
    [4, 44],
    [15, 33],
    [27, 54],
    [35, 49],
    [23, 29],
    [41, 27],
  ])
    c.lineTo(...v)
  c.closePath()
  stroke('#fff', 6)
  c.fillStyle = '#123339'
  c.fill()
  c.restore()
}
function panel(t, u, pr, s, img) {
  const [start, name, focus, title, copy, tag, highlight, mouse] = s
  const enter = ease(u / 0.63),
    ox = 86
  c.save()
  c.globalAlpha = enter
  c.translate(0, 32 * (1 - enter))
  const heading = title.split('\n')
  label(tag, ox, 295, start >= 56 && start < 67 ? yellow : mint)
  const number = name === 'credit'
  heading.forEach((v, i) =>
    txt(
      number ? 'Rp' + (Math.round(500 * ease(u / 1.35)) * 100).toLocaleString('id-ID') : v,
      ox,
      463 + i * 99,
      92,
      i === 0 ? paper : mint,
      'Strong',
      555,
    ),
  )
  copy
    .split('\n')
    .forEach((v, i) =>
      txt(v, ox, heading.length === 1 ? 574 + i * 54 : 662 + i * 54, 35, muted, 'Body', 564),
    )
  c.restore()
  const w = 1100,
    h = 778,
    x = 739 + 44 * (1 - enter),
    y = 155
  c.save()
  c.globalAlpha = 0.45 + 0.55 * enter
  rect(x - 2, y - 2, w + 4, h + 4, 30, '#c1fff552')
  rect(x, y, w, h, 28, '#eff4f5')
  const top = 48
  ;['#ed926f', '#eac35a', '#56ba93'].forEach((v, i) => circle(x + 30 + 23 * i, y + 24, 6, v))
  txt(
    ['studio', 'orange'].includes(name)
      ? points.host + ' / Studio Palet'
      : points.host + '   /   Uptrail',
    x + 132,
    y + 32,
    20,
    '#577071',
    'Bold',
  )
  c.beginPath()
  c.roundRect(x, y + top, w, h - top, [0, 0, 28, 28])
  c.clip()
  const scale = (w / focus[2]) * (1 + 0.036 * smooth(pr))
  const ix = Math.min(x, Math.max(x + w - 1360 * scale, x + w / 2 - focus[0] * scale))
  const iy = Math.min(y + top, Math.max(y + h - 840 * scale, y + top + (h - top) / 2 - focus[1] * scale))
  c.drawImage(img, ix, iy, 1360 * scale, 840 * scale)
  if (highlight) {
    let [a, b, d, e] = highlight
    c.save()
    c.globalAlpha *= smooth((u - 0.33) / 0.4) * 0.8
    c.beginPath()
    c.roundRect(ix + a * scale, iy + b * scale, d * scale, e * scale, 15)
    stroke('#10ae85', 4)
    c.restore()
  }
  if (mouse) {
    const [a, b] = points[name]
    cursor(ix + a * scale, iy + b * scale, pr)
  }
  c.restore()
}
function intro(t) {
  const k = ease(t / 1.1)
  for (let j = 0; j < 3; j++) {
    c.beginPath()
    c.ellipse(1410, 558, 344 + j * 83, 174 + j * 51, -0.38, 0, Math.PI * 2)
    stroke('#89efc635', 2)
  }
  for (let j = 0; j < 3; j++) {
    const a = t * 0.74 + j * 2.25,
      dx = (344 + j * 83) * Math.cos(a),
      dy = (174 + j * 51) * Math.sin(a)
    circle(1410 + 0.929 * dx + 0.371 * dy, 558 + 0.929 * dy - 0.371 * dx, 8, j === 1 ? yellow : mint)
  }
  stack(c, t, 1370, 550, 1015, k)
  c.save()
  c.globalAlpha = k
  c.translate(-90 * (1 - k), 0)
  logo(101, 198, 2.4)
  txt('Uptrail', 83, 498, 205, paper, 'Strong', 834)
  txt('Container dan AI', 99, 633, 74, mint, 'Strong')
  txt('dalam satu konsol.', 99, 723, 74, mint, 'Strong')
  c.globalAlpha *= ease((t - 0.7) / 0.8)
  label('DEMO PRODUK    /    90 DETIK', 99, 840)
  c.restore()
}
function routing(t) {
  txt('Satu job tetap berjalan', 90, 277, 86, paper, 'Strong')
  txt('Gangguan disimulasikan sebelum panggilan pertama.', 94, 350, 38, muted)
  const blocks = [
    ['01', 'Reservasi', 'Rp500 ditahan'],
    ['02', 'GLM 5.3 Flash', 'Uji 503  /  Rp0'],
    ['03', 'MiMo V2.6 Flash', 'Respons asli  /  Rp500'],
  ]
  for (let i = 0; i < 3; i++) {
    const x = 90 + i * 602,
      k = ease((t - 0.12 - i * 1.12) / 0.63),
      col = i === 1 ? yellow : mint
    if (i < 2) {
      rect(x + 476, 613, 131, 4, 2, '#408077')
      let f = smooth((t - 0.54 - i * 1.12) / 0.8)
      rect(x + 476, 613, 131 * f, 4, 2, mint)
      if (f > 0 && f < 1) circle(x + 476 + 131 * f, 615, 10, mint)
    }
    c.save()
    c.globalAlpha = k
    c.translate(x, 468 + 40 * (1 - k))
    rect(0, 0, 490, 290, 30, '#163c43')
    c.beginPath()
    c.roundRect(0, 0, 490, 290, 30)
    stroke(col, 2)
    txt(blocks[i][0], 34, 64, 26, col, 'Bold')
    txt(blocks[i][1], 34, 149, 45, paper, 'Strong', 425)
    txt(blocks[i][2], 34, 224, 31, col, 'Bold', 435)
    c.restore()
  }
  c.save()
  c.globalAlpha = ease((t - 3) / 0.6)
  txt('Dua model di OpenCode Go. Satu tagihan pelanggan.', 90, 899, 41, mint, 'Bold')
  c.restore()
}
function total(t) {
  txt('Saldo akhir', 90, 303, 72, muted, 'Bold')
  const val = Math.round(50000 - 1000 * smooth(t / 1.55))
  txt('Rp' + val.toLocaleString('id-ID'), 80, 558, 180, mint, 'Strong')
  txt('Rp50.000  −  Rp500  −  Rp500', 94, 686, 51, paper, 'Bold', 870)
  label('CADANGAN    /    Rp0', 94, 801)
  stack(c, t * 0.6, 1410, 525, 950, ease(t / 0.9))
}
function architecture(t) {
  txt('Di balik Uptrail', 90, 242, 86, paper, 'Strong')
  const steps = [
    ['React + Vite', 'Antarmuka pengguna'],
    ['API Go', 'Sesi Redis'],
    ['PostgreSQL', 'Antrean dan jurnal'],
    ['Worker Go', 'AI dan executor Docker'],
  ]
  for (let i = 0; i < 4; i++) {
    let k = ease((t - 0.18 - i * 0.52) / 0.62)
    const x = 90 + i * 440
    c.save()
    c.globalAlpha = k
    c.translate(x, 360 + (1 - k) * 28)
    rect(0, 0, 393, 226, 24, '#173f45')
    if (i < 3) rect(393, 110, 47, 4, 2, mint)
    txt('0' + (i + 1), 28, 56, 26, mint, 'Bold')
    txt(steps[i][0], 28, 125, 42, paper, 'Strong', 337)
    txt(steps[i][1], 28, 181, 27, muted, 'Body', 337)
    c.restore()
  }
  c.save()
  c.globalAlpha = ease((t - 2.3) / 1.1)
  logo(95, 759, 1.9)
  txt('Uptrail', 191, 821, 78, paper, 'Strong')
  txt('Docker lokal    /    OpenCode Go    /    QRIS simulasi', 95, 907, 39, mint, 'Bold')
  c.restore()
}
let active = '',
  image
async function frame(t) {
  const i = scenes.findLastIndex((s) => s[0] <= t)
  const s = scenes[i],
    u = t - s[0],
    end = scenes[i + 1][0],
    pr = u / (end - s[0])
  const ch = chapters.findLastIndex((s) => s[0] <= t)
  backdrop(t)
  if (i === 0) intro(t)
  else {
    shell(t, chapters[ch][1], ch + 1)
    if (s[1] === 'routing') routing(u)
    else if (s[1] === 'total') total(u)
    else if (s[1] === 'architecture') architecture(u)
    else {
      if (active !== s[1]) {
        active = s[1]
        image = await loadImage('shots/' + active + '.png')
      }
      panel(t, u, pr, s, image)
    }
  }
  for (const b of [6, 23, 40, 56, 61, 67, 74, 83]) {
    const k = (t - b + 0.27) / 0.54
    if (k > 0 && k < 1) {
      c.save()
      c.translate(W * 2.3 * smooth(k) - W * 1.26, 0)
      c.transform(1, 0, -0.18, 1, 0, 0)
      rect(0, 0, W * 1.21, H, 0, '#20937f')
      rect(0, 0, W * 1.16, H, 0, mint)
      c.restore()
    }
  }
  c.globalAlpha = 1 - Math.min(1, t / 0.24, (90 - t) / 0.65)
  rect(0, 0, W, H, 0, ink)
  c.globalAlpha = 1
}
mkdirSync('work', { recursive: true })
if (preview) {
  for (const s of scenes.slice(0, -1)) {
    const t = s[0] + (s[1] === 'architecture' || s[1] === 'routing' ? 4 : 1.6)
    await frame(t)
    canvas.savePng('work/' + s[1] + '.png')
  }
} else {
  await frame(3.1)
  writeFileSync('poster.jpg', canvas.toBuffer('image/jpeg', 94))
  music('work/music.pcm', clicks)
  const enc = process.argv.includes('--nvenc')
    ? ['-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', '23', '-b:v', '0']
    : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-threads', '2']
  const ff = spawn(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'rawvideo',
      '-pixel_format',
      'rgba',
      '-video_size',
      W + 'x' + H,
      '-framerate',
      '' + fps,
      '-i',
      'pipe:0',
      '-f',
      's16le',
      '-ar',
      '44100',
      '-ac',
      '1',
      '-i',
      'work/music.pcm',
      '-filter_threads',
      '2',
      '-pix_fmt',
      'yuv420p',
      ...enc,
      '-g',
      '48',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart',
      '-metadata',
      'title=Uptrail | Tur Produk',
      'demo.mp4',
    ],
    { windowsHide: true, stdio: ['pipe', 'ignore', 'inherit'] },
  )
  const closed = once(ff, 'close')
  const start = Date.now()
  for (let n = 0; n < fps * 90; n++) {
    if (n % (fps * 5) === 0)
      console.log(n / fps + 's', Math.round((Date.now() - start) / 1000) + 's elapsed')
    await frame(n / fps)
    if (!ff.stdin.write(canvas.data())) await once(ff.stdin, 'drain')
  }
  ff.stdin.end()
  const [code] = await closed
  if (code) throw Error('encoder ' + code)
  unlinkSync('work/music.pcm')
  console.log('Rendered 2160 frames')
}

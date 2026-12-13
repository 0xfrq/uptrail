import React, { useRef, useState } from 'react'
import { api, money, when, type Delivery, type Job, type Props } from './api'
import { Badge, useDetail } from './shared'
import './recovery.css'

const root = '#ai/pemulihan'
const prompt =
  'Tulis ekspresi cron untuk mengirim jadwal setiap hari pukul 09.00 WIB di server UTC. Beri satu kalimat penjelasan.'
const modes = [
  ['offline_once', 'Penerima offline', 'Kotak masuk menolak kiriman pertama dengan HTTP 503.'],
  [
    'lost_ack',
    'Konfirmasi terputus',
    'Kotak masuk menyimpan hasil, lalu koneksi putus sebelum ada balasan.',
  ],
]

function Drill({ cfg, busy, d, run }: Props) {
  const [mode, choose] = useState(modes[0][0])
  const last = useRef({ mode: '', key: '' })
  const fallback = cfg.ai !== 'openai'
  function start() {
    run(async () => {
      const source = location.hash
      if (last.current.mode !== mode) last.current = { mode, key: crypto.randomUUID() }
      const job = await api<Job>(
        'jobs',
        {
          model: cfg.model,
          messages: [{ role: 'user', content: prompt }],
          scenario: fallback ? 'fallback' : 'normal',
          delivery: mode,
        },
        'POST',
        { 'Idempotency-Key': last.current.key },
      )
      last.current.mode = ''
      if (location.hash === source) location.hash = root + '/' + job.id
    })
  }
  return (
    <section className="sheet drill">
      <div className="brief">
        <img src="/ridge.svg" alt="" width="800" height="420" />
        <small>Uji pengiriman · Kotak masuk Uptrail</small>
        <h2>AI selesai, tapi kirimannya terputus.</h2>
        <p>
          {fallback
            ? 'Saat jalur utama gagal, model cadangan menulis cron untuk jadwal pukul 09.00 WIB.'
            : 'Model menulis cron untuk jadwal pukul 09.00 WIB.'}{' '}
          Pulihkan kiriman tanpa memanggil AI lagi.
        </p>
      </div>
      <div className="panel">
        <h2>Pilih gangguan</h2>
        <div className="templates">
          {modes.map(([value, title, note]) => (
            <button
              key={value}
              className="choice"
              aria-pressed={mode === value}
              disabled={busy}
              onClick={() => choose(value)}
            >
              <span>
                {title}
                <small>{note}</small>
              </span>
            </button>
          ))}
        </div>
        {d.available < cfg.price ? (
          <a className="primary" href="#saldo">
            Isi saldo untuk uji · {money(cfg.price)}
          </a>
        ) : (
          <button className="primary" disabled={busy} onClick={start}>
            {busy ? 'Menyiapkan job…' : 'Jalankan uji · ' + money(cfg.price)}
          </button>
        )}
        <small className="center">
          {cfg.ai === 'demo' ? 'AI simulasi.' : 'Uji ini memakai kuota model asli.'} Kirim ulang gratis.
        </small>
      </div>
    </section>
  )
}

function History({ d: { recovery: r } }: Props) {
  const [pending, filter] = useState(false)
  const items = r.items.filter((x) => !pending || x.status === 'blocked' || x.status === 'unconfirmed')
  return (
    <section className="history">
      <div className="between">
        <h2>Pengiriman ke kotak masuk</h2>
        {r.total > 0 && (
          <div className="switch">
            <button aria-pressed={!pending} onClick={() => filter(false)}>
              Semua
            </button>
            <button aria-pressed={pending} onClick={() => filter(true)}>
              Perlu tindakan ({r.attention})
            </button>
          </div>
        )}
      </div>
      {r.total > 0 && (
        <p className="totals" role="status">
          {r.received} dari {r.total} hasil sudah masuk. Total biaya AI {money(r.cost)}.
          {r.total > 20 &&
            ' Daftar menampilkan maksimal 20 kiriman, dengan prioritas untuk yang tertunda.'}
        </p>
      )}
      {items.map((x) => (
        <a className="item" key={x.id} href={root + '/' + x.id}>
          <div className="grow">
            <b className="clamp">{x.prompt}</b>
            <small>
              {modes.find(([mode]) => mode === x.mode)?.[1] || 'Kotak masuk'} · {x.provider} ·{' '}
              {when(x.updated_at)}
            </small>
          </div>
          <Badge s={x.status} />
        </a>
      ))}
      {!items.length && (
        <p className="empty">
          {pending
            ? 'Semua pengiriman sudah ditangani.'
            : 'Belum ada pengiriman. Jalankan uji atau pilih kotak masuk saat mengirim pesan dari AI Playground.'}
        </p>
      )}
    </section>
  )
}

type Receipt = { id: string; result: string; sha256: string; job_id: string }
function Proof({ job, delivery: out, d }: { job: Job; delivery: Delivery; d: Props['d'] }) {
  const [copy, setCopy] = useState<Receipt>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  async function inspect() {
    if (copy) {
      setCopy(undefined)
      return
    }
    setError('')
    setLoading(true)
    try {
      const incoming = await api<Receipt>('jobs/' + job.id + '/receipt')
      if (
        incoming.id !== out.receipt ||
        incoming.job_id !== job.id ||
        incoming.result !== job.result ||
        incoming.sha256 !== out.result_sha256
      ) {
        setError('Isi kiriman berbeda. Minta operator memeriksa ID job ini.')
      } else setCopy(incoming)
    } catch {
      setError('Kotak masuk belum bisa dibaca. Coba periksa lagi.')
    } finally {
      setLoading(false)
    }
  }
  function download() {
    const report = {
      job_id: job.id,
      model: job.model,
      mode: job.mode,
      scenario: job.scenario,
      delivery_mode: job.delivery_mode,
      provider: job.provider,
      attempts: job.attempts,
      delivery: out,
      cost_idr: job.cost,
    }
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
    )
    const file = document.createElement('a')
    file.href = url
    file.download = 'uptrail-' + job.id + '.json'
    file.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }
  return (
    <section className="sheet proof panel">
      <div>
        <h2>Bukti transaksi</h2>
        <small>
          Job <code>{job.id}</code>
        </small>
      </div>
      <div className="between bill">
        <div>
          <b>1 debit AI</b>
          <small>
            Jurnal #{out.debit.id} · {when(out.debit.created_at)}
          </small>
        </div>
        <strong>{money(-out.debit.amount)}</strong>
      </div>
      <div>
        <h3>Kotak masuk Uptrail</h3>
        {out.receipt && out.received_at ? (
          <>
            <small>1 hasil masuk · {when(out.received_at)}</small>
            <code>{out.receipt}</code>
            <button className="text" disabled={loading} aria-expanded={!!copy} onClick={inspect}>
              {loading ? 'Membandingkan…' : copy ? 'Tutup perbandingan' : 'Bandingkan isi kiriman'}
            </button>
          </>
        ) : (
          <p>Belum ada tanda terima untuk job ini.</p>
        )}
        {error && (
          <p role="alert" className="warn">
            {error}
          </p>
        )}
        {copy && (
          <div className="notice">
            <b role="status">Isi identik dengan hasil AI.</b>
            <div className="payload">{copy.result}</div>
            SHA-256
            <code>{copy.sha256}</code>
          </div>
        )}
      </div>
      <div className="actions">
        <button className="subtle" onClick={download}>
          Unduh bukti JSON
        </button>
        {d.entries.some((x) => x.job_id === job.id) && (
          <a className="text" href={'#saldo/' + job.id}>
            Lihat debit
          </a>
        )}
      </div>
    </section>
  )
}

function Trace({ job, busy, run, d }: Props & { job: Job }) {
  const out = job.delivery
  const resend = out && (out.status === 'blocked' || out.status === 'unconfirmed')
  const acknowledged = out?.status === 'delivered'
  const waiting = job.status === 'queued' || job.status === 'processing'
  const title = waiting
    ? 'Menunggu hasil AI'
    : !out
      ? 'Belum ada hasil untuk dikirim'
      : acknowledged
        ? 'Pengiriman terkonfirmasi'
        : resend
          ? out.receipt
            ? 'Hasil masuk, konfirmasi terputus'
            : 'Hasil aman, pengiriman tertunda'
          : 'Mengirim hasil tersimpan'
  const note = !out
    ? job.reason || 'Worker akan mengirim hasil setelah AI selesai.'
    : acknowledged
      ? out.attempt > 1
        ? job.attempts.length +
          ' percobaan AI, ' +
          out.attempt +
          ' pengiriman, 1 hasil masuk. Biaya kirim ulang Rp0.'
        : 'Penerima sudah mengonfirmasi isi kiriman.'
      : resend
        ? out.receipt
          ? 'Penerima sudah punya salinannya. Kirim ulang dengan ID yang sama untuk mengambil konfirmasi.'
          : 'Kirim ulang jawaban yang sudah tersimpan. Model tidak perlu dijalankan lagi.'
        : 'Menunggu konfirmasi dari kotak masuk.'
  return (
    <>
      <section className={'resolution sheet' + (resend ? ' attention' : '')}>
        <div role="status">
          <h2>{title}</h2>
          <p>{note}</p>
        </div>
        {resend && (
          <button
            className="primary"
            disabled={busy}
            onClick={() => run(() => api('jobs/' + job.id + '/redeliver', { attempt: out.attempt }))}
          >
            {busy ? 'Mengantrekan…' : 'Kirim ulang hasil · Rp0'}
          </button>
        )}
        {!out && !waiting && (
          <a className="subtle" href={'#ai/' + job.id}>
            Periksa job AI
          </a>
        )}
        {acknowledged && (
          <a className="subtle" href={root}>
            Uji skenario lain
          </a>
        )}
      </section>
      <div className="split evidence">
        <section>
          <div className="between">
            <h2>Jejak permintaan</h2>
            <a className="text" href={'#ai/' + job.id}>
              Buka job AI
            </a>
          </div>
          <p>{job.messages.at(-1)?.content}</p>
          <ol className="route">
            {job.attempts.map((a) => (
              <li key={a.step} className={a.status}>
                <div className="between">
                  <b>
                    {a.provider} · {a.step === 1 ? 'Utama' : 'Cadangan'}
                  </b>
                  <Badge s={a.status} />
                </div>
                {a.reason && <p>{a.reason}</p>}
                <small>
                  {when(a.updated_at)} · {money(a.status === 'succeeded' ? job.cost : 0)}
                </small>
              </li>
            ))}
            {out?.attempts.map((a) => (
              <li key={'send' + a.step} className={a.status}>
                <div className="between">
                  <b>{a.step === 1 ? 'Pengiriman pertama' : 'Kirim ulang #' + (a.step - 1)}</b>
                  <Badge s={a.status} />
                </div>
                {a.reason && <p>{a.reason}</p>}
                <small>
                  {when(a.updated_at)}
                  {a.http_status && ' · HTTP ' + a.http_status} · Rp0
                </small>
              </li>
            ))}
          </ol>
        </section>
        {out && <Proof job={job} delivery={out} d={d} />}
      </div>
    </>
  )
}

export default function Recovery(props: Props) {
  const { d, path } = props
  const id = path[2]
  const [job, error] = useDetail(
    'jobs',
    id,
    d.jobs.find((j) => j.id === id),
    d.recovery,
  )
  return (
    <div className="recovery">
      <div className="between">
        <a className="text" href={id ? root : '#ai'}>
          {id ? 'Semua pengiriman' : 'Kembali ke AI Playground'}
        </a>
        <span>
          Saldo tersedia <b className="green">{money(d.available)}</b>
        </span>
      </div>
      {id ? (
        job ? (
          job.delivery_mode ? (
            <Trace key={job.id} {...props} job={job} />
          ) : (
            <p role="status">
              Job ini tidak memakai kotak masuk.{' '}
              <a className="text" href={'#ai/' + id}>
                Buka job AI
              </a>
            </p>
          )
        ) : (
          <p role="status">{error || 'Memuat pengiriman…'}</p>
        )
      ) : (
        <>
          <Drill {...props} />
          <History {...props} />
        </>
      )}
    </div>
  )
}
